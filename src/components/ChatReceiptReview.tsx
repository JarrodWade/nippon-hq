"use client";

import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { readVault, revision } from "../../public/vault.js";
import type { Bootstrap, ChatMessage } from "@/lib/contract";
import { expenseCurrency } from "@/lib/money";
import { receiptMatches, type ReceiptReview } from "@/lib/photo-comparison";
import { parseAmount, price, type Purchase } from "@/lib/wallet";
import { apiJson, apiResponse } from "./api";
import { submitExpenseDraft } from "./expense-draft";
import { prepareReceiptPhoto } from "./photo";
import { ReceiptEditor } from "./ReceiptEditor";
import { ModalSheet } from "./StationBadge";
import { useTrip } from "./TripProvider";
import { walletClient } from "./wallet-offline";

// One private inventory read per thread, never sent to the model.
export function useChatReceipts(trip: string, data: Bootstrap | null | undefined, latest?: string) {
  const user = data?.me?.id, name = data?.trip.name;
  const client = useMemo(() => user && name ? walletClient(user, trip, name) : null, [trip, user, name]);
  const [rows, setRows] = useState<Purchase[] | null>();
  useEffect(() => {
    if (!client || !latest) return;
    let active = true;
    client.list().then(w => { if (active) setRows(w.receipts); }, () => { if (active) setRows(null); });
    return () => { active = false; };
  }, [client, latest]);
  return { client, rows, setRows };
}

const action = "journey-action min-h-11 text-sm font-bold";
const primary = "min-h-11 rounded-full bg-[var(--tokyo)] px-4 text-sm font-bold text-black disabled:opacity-50";
export function ChatReceiptReview({ trip, review, photo, inventory }: {
  trip: string; review: ReceiptReview; photo: ChatMessage; inventory: ReturnType<typeof useChatReceipts>;
}) {
  const { bootstrap, expenses, upsertExpenseLocal, showToast } = useTrip();
  const { client, rows, setRows } = inventory;
  const [file, setFile] = useState<File>();
  const [mode, setMode] = useState<"private" | "shared">();
  const [personal, setPersonal] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const [draft, setDraft] = useState("");
  if (!client || !photo.imageUrl || photo.author?.id !== bootstrap?.me?.id) return null;
  const currency = expenseCurrency(bootstrap?.trip);
  const unit = review.currency ?? currency ?? "JPY";
  const amount = review.currency && review.total ? parseAmount(review.total, unit) : null;
  const total = amount != null && Number.isFinite(amount) ? price(amount, unit) : "";
  const matches = receiptMatches(review, rows ?? [], expenses);
  const wallet = "/trips/" + encodeURIComponent(trip) + "/wallet?tab=receipts";
  const group = "/trips/" + encodeURIComponent(trip) + "/expenses";
  const fail = (e: unknown) => setError(e instanceof Error ? e.message : "Couldn’t save. Please retry.");
  const close = () => { setMode(undefined); setFile(undefined); setError(""); };

  async function open(target: "private" | "shared") {
    if (busy || !photo.imageUrl || !client) return;
    setError(""); setBusy(true);
    try {
      const response = await apiResponse(photo.imageUrl, { headers: client.headers, cache: "no-store" });
      const image = await response.blob();
      if (!image.type.startsWith("image/")) throw Error("Open the original receipt photo and try again.");
      const device = await readVault().catch(() => null);
      setPersonal(!!device && !device.records.some(r => r.trip === trip && r.mode !== "personal"));
      setFile(new File([image], "receipt.jpg", { type: image.type }));
      setMode(target);
    } catch (err) { fail(err); }
    finally { setBusy(false); }
  }

  async function savePrivate(_method: string, body: BodyInit, files?: Blob[], enable = false) {
    if (busy || !client) return;
    setBusy(true); setError("");
    try {
      const generation = await revision().catch(() => -1);
      const result = await apiJson<{ id: string }>("/api/wallet", { method: "POST", headers: client.headers, body });
      setSaved(true); close();
      // The online save is final, even if the offline refresh fails.
      const fresh = await client.list().catch(() => null);
      if (!fresh) return showToast("Receipt saved. Open Wallet to refresh offline copies.");
      setRows(fresh.receipts);
      const status = await client.sync(fresh, enable, generation, files && { id: result.id, files })
        .catch(() => "Open Wallet to refresh offline copies.");
      showToast("Receipt saved privately. " + status);
    } catch (err) { fail(err); }
    finally { setBusy(false); }
  }

  async function shareDraft() {
    if (!file || !currency || busy) return;
    setBusy(true); setError("");
    try {
      const form = new FormData();
      form.set("image", await prepareReceiptPhoto(file));
      form.set("currency", currency);
      form.set("timeZone", Intl.DateTimeFormat().resolvedOptions().timeZone);
      const result = await submitExpenseDraft(form, "chat-" + photo.id);
      upsertExpenseLocal(result.expense);
      setDraft(result.expense.id); close();
      showToast(result.notice || "Draft ready in Expenses.");
    } catch (err) { fail(err); }
    finally { setBusy(false); }
  }

  const problem = error && <p role="alert" className="text-sm text-[var(--danger)]">{error}</p>;
  return <section className="space-y-2 text-sm">
    <p className="text-base font-bold">{review.shop || "Receipt"}</p>
    <p>{[review.date, total].filter(Boolean).join(" · ") || "Check the receipt details."}</p>
    {rows === null && <p>Couldn’t check your private receipts.</p>}
    {matches.private && !saved && <a href={wallet} className={action}>Similar receipt in Wallet ↗</a>}
    {matches.shared && !draft && <a href={group} className={action}>Similar item in Expenses ↗</a>}
    <div className="flex flex-wrap items-center gap-x-3">
      {saved ? <a className={action} href={wallet}>Saved privately →</a>
        : <button className={primary} disabled={busy || rows === undefined} onClick={() => void open("private")}>
          {matches.private ? "Save another copy" : "Save privately"}</button>}
      {draft ? <a className={action} href={group + "#expense-" + encodeURIComponent(draft)}>Review draft →</a>
        : currency && (!review.currency || currency === review.currency) &&
          <button className={action} disabled={busy} onClick={() => void open("shared")}>Group expense</button>}
    </div>
    {!mode && problem}
    {mode && file && createPortal(<ModalSheet open title={mode === "private" ? "Private receipt" : "Share a receipt?"}
      dismissible={!busy} onClose={close} focusPanel>
      {mode === "private" ? <ReceiptEditor seed={{ file, shop: review.shop || "", date: review.date || "",
        amount: total ? review.total ?? "" : "" }} currency={unit} saving={busy} change={savePrivate}
        first={personal && rows?.length === 0} /> : <>
        <p className="mb-4">Everyone on this trip will see the photo and draft. Review it in Expenses before sending it to the tracker.</p>
        {matches.shared && <p className="mb-4 font-semibold">A similar expense already exists.</p>}
        <button className={primary} disabled={busy} onClick={() => void shareDraft()}>{busy ? "Preparing…" : "Create shared draft"}</button>
      </>}
      {problem}
    </ModalSheet>, document.body)}
  </section>;
}

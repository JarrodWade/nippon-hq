"use client";

import { useParams, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { forgetWallet, readVault, revision } from "../../public/vault.js";
import { destination } from "@/lib/destination";
import { price, runningTotal, type Purchase, type Wallet } from "@/lib/wallet";
import { FormGroup } from "./FormBits";
import { ReceiptEditor } from "./ReceiptEditor";
import { BackButton } from "./BackButton";
import { ModalSheet } from "./StationBadge";
import { PlusIcon, ReceiptIcon, TicketIcon } from "./TripIcons";
import { TicketWallet } from "./TicketWallet";
import { useTrip } from "./TripProvider";
import { apiJson } from "./api";
import { ReceiptThumbnail, WalletGallery } from "./WalletGallery";
import { walletClient } from "./wallet-offline";

const label = (r: Purchase) => r.shop || "Receipt";
const message = (e: unknown) => e instanceof Error ? e.message : "Try again when connected.";
const day = (date: string) => new Date(date + "T12:00:00").toLocaleDateString("en-US", { month: "short", day: "numeric" });
const identity = ({ id, revision }: Purchase) => ({ id, revision });

export function WalletView() {
  const { tripId } = useParams<{ tripId: string }>();
  const { bootstrap, error } = useTrip();
  const search = useSearchParams();
  const [receipts, setReceipts] = useState(search.get("tab") === "receipts");
  return <main className="safe-x flex-1 pt-4 pb-10">
    <BackButton href={`/trips/${tripId}`} label="Trip" />
    <div role="group" aria-label="Wallet" className="mt-4 grid grid-cols-2 gap-1 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-1">
      {[false, true].map(value => <button key={String(value)} aria-pressed={receipts === value}
        className="flex min-h-11 items-center justify-center gap-2 rounded-xl text-sm font-bold text-[var(--ink-muted)] aria-pressed:bg-[var(--ink)] aria-pressed:text-[var(--surface)]"
        onClick={() => setReceipts(value)}>
        {value ? <><ReceiptIcon className="size-5" /> Receipts</> : <><TicketIcon className="size-5" /> Tickets</>}
      </button>)}
    </div>
    {bootstrap?.me ? !receipts ? <TicketWallet key={tripId + bootstrap.me.id} trip={tripId} user={bootstrap.me.id} data={bootstrap} /> :
      <Contents key={tripId + bootstrap.me.id} trip={tripId} user={bootstrap.me.id}
      name={bootstrap.trip.name} currency={destination(bootstrap.trip).currency ?? "USD"} />
      : <p className="mt-4">{error || "Opening wallet…"}</p>}
  </main>;
}

type Mode = "add" | { view: Purchase } | { edit: Purchase };

function Contents({ user, trip, name, currency }: { user: string; trip: string; name: string; currency: Purchase["currency"] }) {
  const client = useMemo(() => walletClient(user, trip, name), [user, trip, name]);
  const [wallet, setWallet] = useState<Wallet>();
  const [mode, setMode] = useState<Mode>();
  const [taxOnly, setTaxOnly] = useState(false);
  const [offline, setOffline] = useState("");
  const [saving, setSaving] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [personal, setPersonal] = useState(false);
  const serial = useRef(0);

  const load = useCallback(async (enable = false, uploaded?: { id: string; files: Blob[] }, deleted = false) => {
    const seq = ++serial.current;
    setError("");
    setSyncing(true);
    setOffline("");
    try {
      const generation = await revision().catch(() => -1);
      const data = await client.list();
      if (seq !== serial.current) return;
      setWallet(data);
      if (!data.receipts.some(r => r.taxFree)) setTaxOnly(false);
      const state = await readVault().catch(() => null);
      if (seq !== serial.current) return;
      setPersonal(!!state && !state.records.some(r => r.trip === trip && r.mode !== "personal"));
      const status = await client.sync(data, enable, generation, uploaded).catch(() => "Device storage unavailable.");
      if (seq === serial.current) setOffline(status);
    } catch (err) {
      // A successful delete followed by a failed list request must not
      // leave the old photo readable on this device.
      if (deleted) await forgetWallet(trip).catch(() => {});
      if (seq === serial.current) {
        setWallet(undefined);
        setError(message(err));
      }
    } finally { if (seq === serial.current) setSyncing(false); }
  }, [client, trip]);

  useEffect(() => {
    void load();
    return () => { serial.current++; };
  }, [load]);

  async function change(method: "POST" | "PATCH" | "DELETE", body: BodyInit, files?: Blob[], enable = false) {
    if (saving) return;
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const result = await apiJson<{ id: string; pending?: boolean; removed?: number }>("/api/wallet", {
        headers: client.headers, method, body,
      });
      setMode(undefined);
      if (result.pending) setNotice("Removed from the wallet. Photo deletion will retry when you reopen it.");
      else if (result.removed) setNotice("Removed " + result.removed + (result.removed === 1 ? " receipt." : " receipts."));
      else setNotice("Receipt saved.");
      await load(enable, files && { id: result.id, files }, method === "DELETE");
    } catch (err) { setError(message(err)); }
    finally { setSaving(false); }
  }

  function remove(rows: Purchase[]) {
    const question = rows.length === 1 ? "Delete this receipt and its photos?" : "Delete all " + rows.length + " of your receipts and photos for this trip?";
    if (window.confirm(question + " This can’t be undone.")) void change("DELETE", JSON.stringify(rows.map(identity)));
  }

  function open(next?: Mode) { setError(""); setNotice(""); setMode(next); }
  const alert = error && <p role="alert" className="my-3 text-sm text-[var(--danger)]">{error}</p>;
  const rows = wallet?.receipts ?? [];
  const shown = taxOnly ? rows.filter(r => r.taxFree) : rows;
  const total = wallet && runningTotal(wallet);
  const available = offline === "Available offline";
  return <>
    <div className="mt-4 flex items-center justify-between gap-2">
      <h1 className="text-2xl font-extrabold tracking-tight">My purchases</h1>
      <button className="flex min-h-11 shrink-0 items-center gap-1 rounded-full bg-[var(--tokyo)] px-3 text-sm font-bold text-black disabled:opacity-50"
        disabled={!wallet || saving || syncing} onClick={() => open("add")}><PlusIcon className="size-4" /> Receipt</button>
    </div>
    <p className="mt-1 text-sm text-[var(--ink-muted)]">Private to you · Separate from group expenses</p>
    {!mode && alert}
    {notice && <p role="status" className="mt-3 text-sm">{notice}</p>}
    {!wallet && (error ? <button className="journey-action" onClick={() => void load()}>Retry</button> : <p className="mt-5">Opening wallet…</p>)}
    {wallet && !rows.length && <div className="mt-6 rounded-3xl border border-[var(--border)] bg-[var(--surface)] px-6 py-9 text-center">
      <div className="mx-auto flex size-14 items-center justify-center rounded-full bg-[var(--tokyo)]/10 text-[var(--tokyo)]"><ReceiptIcon className="size-7" /></div>
      <h2 className="mt-4 text-lg font-bold">Keep your receipts together</h2>
      <p className="mt-1 text-sm leading-relaxed text-[var(--ink-muted)]">Save a photo or QR screenshot. Add a price whenever you like to track your spending.</p>
    </div>}
    {!!rows.length && <>
      <div className="mt-4 rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-4 py-3">
        <div className="text-xs font-semibold uppercase tracking-wider text-[var(--ink-muted)]">My total · {rows.length} receipt{rows.length === 1 ? "" : "s"}</div>
        <p className="mt-1 font-bold tabular-nums">{total}</p>
        <div className="flex flex-wrap items-center justify-between gap-x-2 text-xs">
          <span role="status">{syncing ? "Checking device…" : available ? "✓ Available offline · 7 days" : offline}</span>
          {available ? <a className="journey-action" href={`/offline.html?trip=${encodeURIComponent(trip)}`}>Open offline ↗</a>
            : personal && <button className="journey-action" disabled={syncing} onClick={() => void load(true)}>Save offline</button>}
        </div>
      </div>
      <div className="mt-4 mb-2 flex gap-2">
        {rows.some(r => r.taxFree) && [false, true].map(only => <button key={String(only)} aria-pressed={taxOnly === only}
          className="min-h-11 rounded-full px-4 text-sm font-semibold aria-pressed:bg-[var(--ink)] aria-pressed:text-[var(--surface)]"
          onClick={() => setTaxOnly(only)}>{only ? "Tax-free" : "All"}</button>)}
      </div>
      <FormGroup>{shown.map(r => <button key={r.id} onClick={() => open({ view: r })} className="flex w-full items-center gap-3 px-3 py-3 text-left">
        <ReceiptThumbnail client={client} id={r.id} />
        <span className="min-w-0 flex-1"><span className="block truncate font-bold">{label(r)}</span>
          <span className="block text-xs text-[var(--ink-muted)]">{day(r.purchased)} · {r.photos} photo{r.photos === 1 ? "" : "s"}{r.taxFree && " · Tax-free"}</span>
        </span>
        <span className="text-sm font-semibold tabular-nums">{r.amount !== null && price(r.amount, r.currency)}</span>
        <span aria-hidden="true">›</span>
      </button>)}</FormGroup>
      {!taxOnly && rows.length > 1 && <details className="mt-4 text-sm text-[var(--ink-muted)]">
        <summary className="cursor-pointer py-3">Manage receipts</summary>
        <button disabled={saving || syncing} onClick={() => remove(rows)} className="min-h-11 text-[var(--danger)]">Delete all my receipts for this trip</button>
      </details>}
    </>}
    {mode && mode !== "add" && "view" in mode ?
      <WalletGallery client={client} rows={shown} initial={mode.view} syncing={syncing}
        onClose={() => open()} onEdit={receipt => open({ edit: receipt })} /> :
      mode && <ModalSheet open title={mode === "add" ? "New receipt" : "Edit receipt"}
        dismissible={!saving} onClose={() => open()} focusPanel>
        <ReceiptEditor currency={currency} receipt={mode === "add" ? undefined : mode.edit} saving={saving}
          first={rows.length === 0 && personal} change={change} remove={remove} />
        {alert}
      </ModalSheet>}
  </>;
}

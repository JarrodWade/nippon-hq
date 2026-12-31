"use client";

import { useParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { forgetWallet, readVault, revision } from "../../public/vault.js";
import { calendarDateInZone } from "@/lib/dates";
import { destination } from "@/lib/destination";
import { parseAmount, price, runningTotal, type Purchase, type Wallet } from "@/lib/wallet";
import { BackButton } from "./BackButton";
import { FormActions, FormGroup, FormInput, FormRow, FormSelect } from "./FormBits";
import { ModalSheet } from "./StationBadge";
import { PlusIcon, ReceiptIcon } from "./TripIcons";
import { useTrip } from "./TripProvider";
import { apiJson } from "./api";
import { walletPhotoFile } from "./photo";
import { walletClient } from "./wallet-offline";

type Client = ReturnType<typeof walletClient>;
const label = (r: Purchase) => r.shop || "Receipt";
const message = (e: unknown) => e instanceof Error ? e.message : "Try again when connected.";
const day = (date: string) => new Date(date + "T12:00:00").toLocaleDateString("en-US", { month: "short", day: "numeric" });
const identity = ({ id, revision }: Purchase) => ({ id, revision });

export function WalletView() {
  const { tripId } = useParams<{ tripId: string }>();
  const { bootstrap, error } = useTrip();
  return <main className="safe-x flex-1 pt-4 pb-10">
    <BackButton href={`/trips/${tripId}`} label="Trip" />
    {bootstrap?.me ? <Contents key={tripId + bootstrap.me.id} trip={tripId} user={bootstrap.me.id}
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
      <FormGroup>{shown.map(r => <button key={r.id} onClick={() => open({ view: r })} className="flex w-full items-center gap-3 px-3 py-4 text-left">
        <ReceiptIcon className="size-5 shrink-0 text-[var(--tokyo)]" />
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
    {mode && <ModalSheet open title={mode === "add" ? "New receipt" : "edit" in mode ? "Edit receipt" : label(mode.view)}
      dismissible={!saving} onClose={() => open()} focusPanel>
      {mode !== "add" && "view" in mode ? <>
        <div className="flex items-center justify-between gap-2 text-sm"><span>{mode.view.purchased}{mode.view.amount !== null && " · " + price(mode.view.amount, mode.view.currency)}</span>
          <button className="journey-action" disabled={syncing} onClick={() => open({ edit: mode.view })}>Edit receipt</button>
        </div>
        <Gallery client={client} receipt={mode.view} />
      </> : <Editor currency={currency} receipt={mode === "add" ? undefined : mode.edit} saving={saving}
        first={rows.length === 0 && personal} change={change} remove={remove} />}
      {alert}
    </ModalSheet>}
  </>;
}

function Gallery({ client, receipt }: { client: Client; receipt: Purchase }) {
  const [index, setIndex] = useState(0);
  const [url, setUrl] = useState("");
  const [zoom, setZoom] = useState(false);
  const start = useRef<number | null>(null);
  useEffect(() => {
    let active = true;
    let current = "";
    setZoom(false);
    setUrl("");
    client.photo(receipt.id, index).then(photo => {
      if (active) { current = URL.createObjectURL(photo); setUrl(current); }
    }).catch(() => { if (active) setUrl("failed"); });
    return () => { active = false; if (current) URL.revokeObjectURL(current); };
  }, [client, receipt.id, index]);
  return <>
    {receipt.photos > 1 && <div className="flex items-center justify-between text-sm">
      <button className="journey-action disabled:opacity-40" disabled={!index} onClick={() => setIndex(index - 1)}>Previous</button>
      {index + 1} / {receipt.photos}
      <button className="journey-action disabled:opacity-40" disabled={index === receipt.photos - 1} onClick={() => setIndex(index + 1)}>Next</button>
    </div>}
    {!url ? "Loading photo…" : url === "failed" ? "Couldn’t open this photo. Reopen when connected." :
      <div className="max-h-[65dvh] overflow-auto rounded-xl"
        onTouchStart={e => { start.current = e.touches.length === 1 ? e.touches[0].clientX : null; }}
        onTouchEnd={e => {
          if (zoom || start.current === null) return;
          const dx = e.changedTouches[0].clientX - start.current;
          if (Math.abs(dx) > 65) setIndex(Math.min(receipt.photos - 1, Math.max(0, index - Math.sign(dx))));
        }}>
        <button aria-label={zoom ? "Zoom out" : "Zoom in"} className={zoom ? "block w-[220%]" : "block w-full"} onClick={() => setZoom(!zoom)}>
          <img className="w-full" alt={label(receipt) + " photo " + (index + 1)} src={url} />
        </button>
      </div>}
  </>;
}

type EditProps = {
  receipt?: Purchase; currency: Purchase["currency"]; saving: boolean; first: boolean;
  change: (method: "POST" | "PATCH", body: BodyInit, files?: Blob[], enable?: boolean) => Promise<void>;
  remove: (rows: Purchase[]) => void;
};

function Editor({ receipt, currency, saving, first, change, remove }: EditProps) {
  const [unit, setUnit] = useState(receipt?.currency ?? currency);
  const [files, setFiles] = useState<File[]>([]);
  const [preparing, setPreparing] = useState(false);
  const [problem, setProblem] = useState("");
  const [previews, setPreviews] = useState<string[]>([]);
  useEffect(() => {
    const urls = files.map(file => URL.createObjectURL(file));
    setPreviews(urls);
    return () => urls.forEach(url => URL.revokeObjectURL(url));
  }, [files]);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const amount = parseAmount(String(form.get("amount")), unit);
    if (Number.isNaN(amount)) return setProblem(unit === "JPY" ? "Enter whole yen." : "Check the amount.");
    setProblem("");
    const details = { shop: form.get("shop"), purchased: form.get("date"), amount, currency: unit, taxFree: form.has("taxFree") };
    if (receipt) return change("PATCH", JSON.stringify({ ...identity(receipt), ...details }));
    if (!files.length) return setProblem("Choose a receipt or QR photo first.");
    setPreparing(true);
    try {
      const body = new FormData();
      body.set("details", JSON.stringify(details));
      const photos = [];
      for (const file of files) {
        const photo = await walletPhotoFile(file, files.length);
        body.append("photo", photo, "receipt.jpg");
        photos.push(photo);
      }
      await change("POST", body, photos, form.has("offline"));
    } catch (err) { setProblem(message(err)); }
    finally { setPreparing(false); }
  }

  const today = calendarDateInZone(currency === "JPY" ? "Asia/Tokyo" : Intl.DateTimeFormat().resolvedOptions().timeZone);
  return <form onSubmit={submit}>
    <fieldset className="min-w-0 space-y-4" disabled={saving || preparing}>
      {!receipt && <>
        <div className="flex flex-wrap gap-2">
          {previews.map((url, i) => <button key={url} type="button" aria-label={"Remove photo " + (i + 1)}
            className="relative" onClick={() => setFiles(files.filter((_, j) => i !== j))}>
            <img className="size-16 rounded-xl object-cover" src={url} alt="" />
            <span aria-hidden="true" className="absolute top-0 right-0 size-6 rounded-full bg-black text-white">×</span>
          </button>)}
        </div>
        {files.length < 4 && <label className="relative flex min-h-16 cursor-pointer items-center justify-center gap-2 rounded-2xl border border-dashed border-[var(--border-strong)] bg-[var(--surface)] text-sm font-bold">
          <PlusIcon className="size-4" /> {files.length ? "Add another photo" : "Take or choose photos"}
          <input type="file" accept="image/*" multiple className="absolute inset-0 w-full opacity-0" onChange={e => {
            const next = [...files, ...Array.from(e.target.files ?? [])];
            e.target.value = "";
            if (next.length > 4) return setProblem("Choose up to four photos.");
            setFiles(next); setProblem("");
          }} />
        </label>}
        <p className="text-xs text-[var(--ink-muted)]">Up to 4 photos per purchase. Store and amount are optional.</p>
      </>}
      <FormGroup>
        <FormRow label="Store"><FormInput name="shop" maxLength={100} defaultValue={receipt?.shop} placeholder="Store name" /></FormRow>
        <FormRow label="Date"><FormInput type="date" required name="date" defaultValue={receipt?.purchased ?? today} /></FormRow>
        <FormRow label="Currency"><FormSelect value={unit} onChange={e => setUnit(e.target.value as Purchase["currency"])}>
          <option value="JPY">¥ · JPY</option><option value="USD">$ · USD</option>
        </FormSelect></FormRow>
        <FormRow label="Amount"><FormInput name="amount" inputMode={unit === "JPY" ? "numeric" : "decimal"} placeholder="Optional"
          defaultValue={receipt?.amount == null ? "" : receipt.amount / (receipt.currency === "USD" ? 100 : 1)} /></FormRow>
        <label className="flex min-h-12 items-center justify-between px-3.5 text-[15px]">Tax-free purchase
          <input className="size-5 accent-[var(--tokyo)]" type="checkbox" name="taxFree" defaultChecked={receipt?.taxFree} />
        </label>
      </FormGroup>
      {first && <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" className="size-5 shrink-0 accent-[var(--tokyo)]" name="offline" defaultChecked />
        Keep offline on this personal device for 7 days
      </label>}
      {problem && <p role="alert" className="text-sm text-[var(--danger)]">{problem}</p>}
      <FormActions saving={saving || preparing} saveLabel="Save receipt" onDelete={receipt ? () => remove([receipt]) : undefined} />
    </fieldset>
  </form>;
}

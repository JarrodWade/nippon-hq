"use client";

import { useEffect, useState, type FormEvent } from "react";
import { calendarDateInZone } from "@/lib/dates";
import { parseAmount, type Purchase } from "@/lib/wallet";
import { FormActions, FormGroup, FormInput, FormRow, FormSelect } from "./FormBits";
import { PlusIcon } from "./TripIcons";
import { walletPhotoFile } from "./photo";

type EditProps = {
  seed?: { file: File; shop: string; date: string; amount: string };
  receipt?: Purchase; currency: Purchase["currency"]; saving: boolean; first: boolean;
  change: (method: "POST" | "PATCH", body: BodyInit, files?: Blob[], enable?: boolean) => Promise<void>;
  remove?: (rows: Purchase[]) => void;
};

export function ReceiptEditor({ seed, receipt, currency, saving, first, change, remove }: EditProps) {
  const [unit, setUnit] = useState(receipt?.currency ?? currency);
  const [files, setFiles] = useState<File[]>(seed ? [seed.file] : []);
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
    if (receipt) return change("PATCH", JSON.stringify({ id: receipt.id, revision: receipt.revision, ...details }));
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
    } catch (err) { setProblem(err instanceof Error ? err.message : "Try again when connected."); }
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
        <FormRow label="Store"><FormInput name="shop" maxLength={100} defaultValue={receipt?.shop ?? seed?.shop} placeholder="Store name" /></FormRow>
        <FormRow label="Date"><FormInput type="date" required name="date" defaultValue={receipt?.purchased ?? seed?.date ?? today} /></FormRow>
        <FormRow label="Currency"><FormSelect value={unit} onChange={e => setUnit(e.target.value as Purchase["currency"])}>
          <option value="JPY">¥ · JPY</option><option value="USD">$ · USD</option>
        </FormSelect></FormRow>
        <FormRow label="Amount"><FormInput name="amount" inputMode={unit === "JPY" ? "numeric" : "decimal"} placeholder="Optional"
          defaultValue={seed ? seed.amount : receipt?.amount == null ? "" : receipt.amount / (receipt.currency === "USD" ? 100 : 1)} /></FormRow>
        <label className="flex min-h-12 items-center justify-between px-3.5 text-[15px]">Tax-free purchase
          <input className="size-5 accent-[var(--tokyo)]" type="checkbox" name="taxFree" defaultChecked={receipt?.taxFree} />
        </label>
      </FormGroup>
      {first && <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" className="size-5 shrink-0 accent-[var(--tokyo)]" name="offline" defaultChecked />
        Keep offline on this personal device for 7 days
      </label>}
      {problem && <p role="alert" className="text-sm text-[var(--danger)]">{problem}</p>}
      <FormActions saving={saving || preparing} saveLabel="Save receipt" onDelete={receipt && remove ? () => remove([receipt]) : undefined} />
    </fieldset>
  </form>;
}

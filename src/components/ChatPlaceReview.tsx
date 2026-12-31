"use client";

import { useState } from "react";
import type { ChatMessage, PlaceChoice } from "@/lib/contract";

type Review = NonNullable<ChatMessage["placeReview"]>;
export function ChatPlaceReview({ review, days, confirm }: {
  review: Review;
  days: { date: string; label: string }[];
  confirm: (choice: PlaceChoice) => Promise<string>;
}) {
  const [date, setDate] = useState(review.needsDate ? "choose" : review.date ?? "");
  const [selected, setSelected] = useState(review.selected);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [receipt, setReceipt] = useState("");
  const valid = !date || days.some(d => d.date === date);
  async function submit() {
    if (!selected.length || busy || !valid) return;
    setBusy(true);
    setError("");
    try {
      setReceipt(await confirm({ selected, date: date || null }));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn’t save. Please try again.");
    } finally { setBusy(false); }
  }

  if (receipt) return <p role="status" className="mt-2 text-sm">{receipt}</p>;
  return <fieldset disabled={busy} className="mt-3 w-[17rem] max-w-full min-w-0 rounded-2xl border border-[var(--border)] bg-[var(--bg)] p-3 text-sm">
    <legend className="sr-only">Add places to shared trip</legend>
    <p className="font-semibold text-[var(--ink-muted)]">Add to shared trip</p>
    {review.items.map(item => <label key={item.id} className="flex min-h-11 items-center gap-2.5 py-1">
      <input type="checkbox" className="size-5 shrink-0 accent-[var(--tokyo)]" checked={selected.includes(item.id)}
        onChange={() => setSelected(ids => ids.includes(item.id) ? ids.filter(id => id !== item.id) : [...ids, item.id])} />
      <span className="min-w-0 break-words"><strong>{item.title}</strong>
        <span className="block text-xs text-[var(--ink-muted)]">{[item.category, item.area].filter(Boolean).join(" · ")}</span>
      </span>
    </label>)}
    <div className="relative">
    <select value={date} onChange={e => setDate(e.target.value)} aria-label="Where to add places"
      className="my-2 min-h-[44px] appearance-none w-full min-w-0 max-w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] pl-2 pr-7 text-base">
      {review.needsDate && <option value="choose" disabled>Choose a day or backlog</option>}
      <option value="">Backlog</option>
      {!valid && date !== "choose" && <option value={date} disabled>Choose another day</option>}
      {days.map(d => <option key={d.date} value={d.date}>{d.label}</option>)}
    </select>
    <span aria-hidden className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2">▾</span>
    </div>
    {date && valid && <p className="mb-2 text-xs text-[var(--ink-muted)]">Flexible · no fixed time</p>}
    <button type="button" disabled={!selected.length || !valid} onClick={() => void submit()}
      className="min-h-11 w-full rounded-full bg-[var(--tokyo)] px-3 font-bold text-black disabled:opacity-50">
      {busy ? "Saving…" : selected.length > 1 ? "Confirm " + selected.length + " places" : "Confirm"}
    </button>
    {error && <p role="alert" className="mt-2 text-sm text-[var(--danger)]">{error}</p>}
  </fieldset>;
}

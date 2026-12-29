import { useState } from "react";

export function ImportYear({ count, suggested, applied, onApply, disabled }: {
  count: number;
  suggested?: number;
  applied?: number;
  onApply: (year: number) => boolean;
  disabled: boolean;
}) {
  const [value, setValue] = useState("");
  const [changing, setChanging] = useState(false);
  const [error, setError] = useState(false);
  const year = Number(value || applied || suggested);
  const label = count === 1 ? "1 stay" : count + " stays";
  const valid = year >= 1900 && year <= 2200;
  return (
    <section className="rounded-2xl border border-[var(--rail-teal)]/40 bg-[var(--rail-teal)]/5 px-3 py-2 text-xs">
      {applied && !changing ? (
        <div className="flex items-center justify-between gap-2">
          <p role="status"><strong>{applied}</strong> applied to {label}.</p>
          <button type="button" className="journey-action" disabled={disabled} onClick={() => setChanging(true)}>Change year</button>
        </div>
      ) : (
        <>
          <label htmlFor="stay-year" className="text-sm font-bold">Check the starting year</label>
          <p className="mt-1 leading-relaxed text-[var(--ink-secondary)]">
            {label} · month/day. {suggested && !applied ? suggested + " is a suggestion only." : "Hand-edited dates stay unchanged."}
          </p>
          <div className="mt-2 flex gap-2">
            <input id="stay-year" className="min-h-11 w-24 min-w-0 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 text-base"
              inputMode="numeric" pattern="[0-9]*" autoComplete="off" maxLength={4} disabled={disabled}
              placeholder={String(applied || suggested || "YYYY")} value={value}
              onChange={event => { setValue(event.target.value.replace(/\D/g, "")); setError(false); }} />
            <button type="button" disabled={disabled || !valid}
              className="min-h-11 flex-1 rounded-xl bg-[var(--tokyo)] px-2 text-sm font-bold text-black disabled:opacity-50"
              onClick={() => {
                const ok = onApply(year);
                setError(!ok);
                if (ok) { setChanging(false); setValue(""); }
              }}>
              {valid ? "Apply " + year : "Apply year"}
            </button>
          </div>
          {changing && <button type="button" className="journey-action" onClick={() => {
            setChanging(false); setValue(""); setError(false);
          }}>Keep {applied}</button>}
          {error && <p role="alert" className="mt-2 text-[var(--amber-ink)]">
            Check the dates for this year. Enter both dates manually for any uncertain range.
          </p>}
        </>
      )}
    </section>
  );
}

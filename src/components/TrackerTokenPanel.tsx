"use client";

import { useParams } from "next/navigation";
import { useState, type FormEvent } from "react";
import { JOEL_TRACKER_NAME, trackerTripUrl } from "@/lib/tracker-copy";
import { apiJson } from "./api";
import { useTrip } from "./TripProvider";

export function TrackerTokenPanel() {
  const { bootstrap, requireMember, refresh, refreshExpenses, showToast } = useTrip();
  const { tripId } = useParams<{ tripId: string }>();
  const trackerUrl = trackerTripUrl(tripId);
  const saved = bootstrap?.status.tracker === "live";
  const [open, setOpen] = useState(false);
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const changeConnection = async (remove: boolean, useSaved = false) => {
    if (busy || !requireMember()) return;
    const trimmed = token.trim();
    if (!remove && !useSaved && !trimmed) return;
    setBusy(true);
    setError(null);
    try {
      await apiJson<{ saved: boolean }>("/api/tracker-token",
        remove ? { method: "DELETE" } : { method: "PUT", body: JSON.stringify(useSaved ? { useSaved: true } : { token: trimmed }) },
      );
      setToken("");
      setOpen(false);
      await Promise.all([refresh(), refreshExpenses()]);
      showToast(remove ? "Tracker disconnected for this trip" : "Tracker token saved for this trip");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update the connection.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section id="tracker-connection" className="mt-3 rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2.5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2.5">
          <span
            aria-hidden="true"
            className={`h-2 w-2 shrink-0 rounded-full ${
              saved ? "bg-[var(--success)]" : "bg-[var(--ink-muted)]/40"
            }`}
          />
          <div className="min-w-0 leading-tight">
            <h2 className="truncate text-sm font-semibold text-[var(--ink)]">{JOEL_TRACKER_NAME}</h2>
            <p className={`mt-0.5 text-[11px] font-medium ${saved ? "text-[var(--success)]" : "text-[var(--ink-muted)]"}`}>
              {saved ? "Connected" : "Local only"}
            </p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          {saved && trackerUrl ? (
            <a
              href={trackerUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-[34px] items-center rounded-full px-2.5 text-xs font-semibold text-[var(--osaka)] transition active:scale-95"
            >
              Open ↗
            </a>
          ) : null}
          <button
            type="button"
            aria-expanded={open}
            aria-controls="tracker-settings"
            disabled={!bootstrap || busy}
            onClick={() => { setOpen(!open); setToken(""); setError(null); }}
            className="min-h-[34px] shrink-0 rounded-full border border-[var(--border)] bg-[var(--surface-elevated)] px-3 text-xs font-semibold text-[var(--ink)] transition active:scale-95 disabled:opacity-50"
          >
            {open ? "Close" : saved ? "Manage" : "Connect"}
          </button>
        </div>
      </div>
      <div id="tracker-settings" hidden={!open}>
        <p className="mt-2.5 text-xs leading-relaxed text-[var(--ink-muted)]">
          {saved
            ? "Confirm to log here and send a draft. Review it in Payments → Paste from notes."
            : "Connect to send a draft for review when you confirm an expense."}
        </p>
        {!saved && trackerUrl ? (
          <a href={trackerUrl} target="_blank" rel="noopener noreferrer"
            className="mt-1 inline-flex min-h-11 items-center text-sm font-semibold text-[var(--osaka)]">
            Open payment tracker ↗
          </a>
        ) : null}
        {!saved && bootstrap?.status.legacyTrackerToken ? (
          <div className="space-y-2 py-2">
            <p className="text-sm">You saved a token before trip connections were available. Use it only if you created it for {bootstrap.trip.name}.</p>
            <button type="button" disabled={busy} onClick={() => void changeConnection(false, true)}
              className="min-h-11 w-full rounded-xl bg-[var(--ink)] px-3 text-sm font-semibold text-[var(--bg)]">
              Use saved token
            </button>
          </div>
        ) : null}
        <form onSubmit={(event: FormEvent) => { event.preventDefault(); void changeConnection(false); }}
          className="mt-1 space-y-2 border-t border-[var(--border)] pt-3">
          <p className="text-sm leading-relaxed text-[var(--ink-secondary)]">
            In the tracker, open <strong>Payments → Paste from notes → Let it send drafts here</strong>. Create a token for your own account and the matching trip.
          </p>
          <label htmlFor="tracker-token" className="block text-xs font-semibold">
            {saved ? "Replacement token" : "Your token"} · {bootstrap?.trip.name}
          </label>
          <input
            id="tracker-token"
            type="password"
            autoComplete="off"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            maxLength={200}
            disabled={busy}
            value={token}
            onChange={(event) => setToken(event.target.value)}
            placeholder="Paste your vpt_ token"
            className="min-h-11 w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 text-base text-[var(--ink)]"
          />
          <p className="text-xs leading-relaxed text-[var(--ink-muted)]">
            Keep it out of chat. If it expires, create a new token in the tracker and replace it here.
          </p>
          <div className="flex flex-wrap gap-2">
            <button type="submit" disabled={busy || !token.trim()}
              className="min-h-11 flex-1 rounded-xl bg-[var(--ink)] px-3 text-sm font-semibold text-[var(--bg)] disabled:opacity-50">
              {saved ? "Replace token" : "Save token"}
            </button>
            {saved ? (
              <button type="button" disabled={busy} onClick={() => void changeConnection(true)}
                className="min-h-11 rounded-xl border border-[var(--border)] px-3 text-sm font-semibold text-[var(--danger)] disabled:opacity-50">
                Disconnect
              </button>
            ) : null}
          </div>
        </form>
      </div>
      {error ? <p role="alert" className="mt-2 text-xs font-medium text-[var(--danger)]">{error}</p> : null}
    </section>
  );
}

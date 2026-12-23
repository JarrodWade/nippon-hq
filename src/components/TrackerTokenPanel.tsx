"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { JOEL_TRACKER_NAME, TRACKER_CONFIRM_DISCLOSURE } from "@/lib/tracker-copy";
import { apiJson } from "./api";
import { useTrip } from "./TripProvider";

export function TrackerTokenPanel() {
  const { bootstrap, requireMember, refresh, showToast } = useTrip();
  const [saved, setSaved] = useState(false);
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const memberId = bootstrap?.me?.id ?? null;

  const load = useCallback(async () => {
    if (!memberId) {
      setSaved(false);
      return;
    }
    try {
      const res = await apiJson<{ saved: boolean }>("/api/tracker-token");
      setSaved(res.saved);
    } catch {
      setSaved(false);
    }
  }, [memberId]);

  useEffect(() => {
    void load();
  }, [load]);

  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    if (!requireMember()) return;
    const trimmed = token.trim();
    if (!trimmed) return;
    setBusy(true);
    setError(null);
    try {
      await apiJson<{ saved: boolean }>("/api/tracker-token", {
        method: "PUT",
        body: JSON.stringify({ token: trimmed }),
      });
      setToken("");
      setSaved(true);
      await refresh();
      showToast("Payment tracker token saved for you");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save the token.");
    } finally {
      setBusy(false);
    }
  };

  const clear = async () => {
    if (busy) return;
    if (!requireMember()) return;
    setBusy(true);
    setError(null);
    try {
      await apiJson<{ saved: boolean }>("/api/tracker-token", { method: "DELETE" });
      setSaved(false);
      await refresh();
      showToast("Payment tracker token removed");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not remove the token.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="mt-3 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-3.5">
      <p className="text-[11px] font-bold uppercase tracking-wider text-[var(--ink-muted)]">
        Your token for {JOEL_TRACKER_NAME}
      </p>
      <p className="mt-1 text-xs leading-relaxed text-[var(--ink-muted)]">
        Each person needs their own token from {JOEL_TRACKER_NAME}. In that tracker, open Payments,
        Paste from notes, and let it send drafts here. {TRACKER_CONFIRM_DISCLOSURE} It does not add a
        payment.
      </p>
      {saved ? (
        <div className="mt-2.5 flex flex-wrap items-center gap-2">
          <p className="text-xs font-semibold text-[var(--ink)]">A token is saved for {bootstrap?.me?.name ?? "you"}.</p>
          <button
            type="button"
            disabled={busy}
            onClick={() => void clear()}
            className="min-h-[44px] rounded-xl border border-[var(--border)] px-3 text-xs font-semibold text-[var(--danger)] disabled:opacity-50"
          >
            Remove token
          </button>
        </div>
      ) : (
        <form onSubmit={(event) => void save(event)} className="mt-2.5 flex flex-col gap-2">
          <label className="sr-only" htmlFor="tracker-token">
            Token for {JOEL_TRACKER_NAME}
          </label>
          <input
            id="tracker-token"
            type="password"
            autoComplete="off"
            value={token}
            onChange={(event) => setToken(event.target.value)}
            placeholder="Paste your token"
            className="min-h-[44px] w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 text-base text-[var(--ink)]"
          />
          <button
            type="submit"
            disabled={busy || token.trim() === ""}
            className="min-h-[44px] rounded-xl bg-[var(--ink)] px-3.5 text-sm font-bold text-[var(--bg)] disabled:opacity-50"
          >
            {busy ? "Saving..." : "Save token"}
          </button>
        </form>
      )}
      {error ? (
        <p role="alert" className="mt-2 text-xs font-medium text-[var(--danger)]">
          {error}
        </p>
      ) : null}
    </section>
  );
}

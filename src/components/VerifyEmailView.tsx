"use client";

import { useState } from "react";
import { apiJson } from "./api";
import { NipponLogoBadge } from "./StationBadge";

export function VerifyEmailView({ token }: { token: string }) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);

  const confirm = async () => {
    setBusy(true);
    setError(null);
    try {
      await apiJson("/api/verify-email", { method: "POST", body: JSON.stringify({ token }) });
      setSaved(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not confirm that email.");
      setBusy(false);
    }
  };

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center px-6 pb-10 pt-[max(2.5rem,calc(var(--app-safe-top)+1.5rem))] text-[var(--ink)] safe-bottom">
      <div className="mb-8 flex flex-col items-center text-center">
        <NipponLogoBadge size={64} />
        <h1 className="mt-4 text-2xl font-extrabold">Nippon HQ</h1>
        <p className="mt-1 text-sm text-[var(--ink-muted)]">Confirm forwarding email</p>
      </div>
      {saved ? (
        <div className="space-y-4 text-center">
          <p className="text-sm text-[var(--ink-muted)]">Email confirmed. Forwards from that address wait for your approval.</p>
          <a
            href="/"
            className="flex min-h-[48px] w-full items-center justify-center rounded-xl bg-[var(--tokyo)] px-4 font-bold text-white"
          >
            Open trips
          </a>
        </div>
      ) : (
        <div className="space-y-4">
          {error ? (
            <div role="alert" className="rounded-xl border border-[var(--danger)]/30 bg-[var(--danger-bg)] px-3.5 py-2.5 text-sm text-[var(--danger)]">
              {error}
            </div>
          ) : (
            <p className="text-sm text-[var(--ink-muted)]">Confirm that you can read mail at this address.</p>
          )}
          <button
            type="button"
            disabled={busy}
            onClick={() => void confirm()}
            className="flex min-h-[48px] w-full items-center justify-center rounded-xl bg-[var(--tokyo)] px-4 font-bold text-white disabled:opacity-50"
          >
            {busy ? "Confirming..." : "Confirm email"}
          </button>
        </div>
      )}
    </main>
  );
}

"use client";

import { useEffect, useState, type FormEvent } from "react";
import { apiJson } from "./api";
import { NipponLogoBadge } from "./StationBadge";

export function ResetView({ token }: { token: string }) {
  const [name, setName] = useState<string | null>(null);
  const [canSetPin, setCanSetPin] = useState(true);
  const [pin, setPin] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    void apiJson<{ name: string; canSetPin: boolean }>(`/api/pin-reset?token=${encodeURIComponent(token)}`)
      .then((data) => {
        setName(data.name);
        setCanSetPin(data.canSetPin);
      })
      .catch((err) => setError(err instanceof Error ? err.message : "This reset link is no longer valid"));
  }, [token]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await apiJson("/api/pin-reset", { method: "POST", body: JSON.stringify({ token, pin }) });
      setSaved(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not set a new PIN.");
      setBusy(false);
    }
  };

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center px-6 pb-10 pt-[max(2.5rem,calc(var(--app-safe-top)+1.5rem))] text-[var(--ink)] safe-bottom">
      <div className="mb-8 flex flex-col items-center text-center">
        <NipponLogoBadge size={64} />
        <h1 className="mt-4 text-2xl font-extrabold">Nippon HQ</h1>
        <p className="mt-1 text-sm text-[var(--ink-muted)]">{name ? `New PIN for ${name}` : "Reset PIN"}</p>
      </div>
      {saved ? (
        <div className="space-y-4 text-center">
          <p className="text-sm text-[var(--ink-muted)]">PIN saved. Sign in with your new PIN.</p>
          <a
            href="/unlock"
            className="flex min-h-[48px] w-full items-center justify-center rounded-xl bg-[var(--tokyo)] px-4 font-bold text-white"
          >
            Sign in
          </a>
        </div>
      ) : !canSetPin && name ? (
        <p className="text-center text-sm text-[var(--ink-muted)]">
          Send this link to {name}. Only they can set a new PIN, then sign in as themselves.
        </p>
      ) : (
        <form onSubmit={(e) => void submit(e)} className="space-y-4">
          <input
            value={pin}
            onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 8))}
            inputMode="numeric"
            placeholder="New 8-digit PIN"
            className="min-h-[48px] w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 text-center text-xl tracking-[0.3em]"
          />
          {error ? <p className="text-sm text-[var(--danger)]">{error}</p> : null}
          <button type="submit" disabled={busy || pin.length !== 8} className="min-h-[48px] w-full rounded-xl bg-[var(--tokyo)] px-4 font-bold text-white disabled:opacity-60">
            {busy ? "Saving..." : "Save PIN"}
          </button>
        </form>
      )}
      {error && (!canSetPin || saved) ? <p className="mt-4 text-center text-sm text-[var(--danger)]">{error}</p> : null}
    </main>
  );
}

"use client";

import { useState, type FormEvent } from "react";
import { apiJson } from "./api";
import { NipponLogoBadge } from "./StationBadge";

export function UnlockView({ configured }: { configured: boolean }) {
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!configured) return;
    if (!password) {
      setError("Enter the group password.");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await apiJson<{ ok: boolean }>("/api/unlock", {
        method: "POST",
        body: JSON.stringify({ password }),
      });
      const session = await fetch("/api/bootstrap", { credentials: "same-origin" });
      if (!session.ok) {
        setError("The password was accepted, but this browser did not keep the session. Try again on HTTPS or localhost.");
        setSubmitting(false);
        return;
      }
      window.location.assign("/");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not unlock.");
      setSubmitting(false);
    }
  };

  return (
    <main className="flex min-h-dvh flex-col justify-between bg-[var(--bg)] text-[var(--ink)] safe-top safe-bottom">
      <div className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-6 py-10">
        <div className="mb-8 flex flex-col items-center text-center">
          <NipponLogoBadge size={76} />
          <div className="mt-4 flex items-center gap-2">
            <span className="h-2 w-2 rounded-full bg-[var(--tokyo)]" />
            <span className="h-2 w-2 rounded-full bg-[var(--kyoto)]" />
            <span className="h-2 w-2 rounded-full bg-[var(--osaka)]" />
          </div>
          <h1 className="mt-3 text-2xl font-extrabold tracking-tight text-[var(--ink)]">
            Nippon HQ
          </h1>
          <p className="mt-1 text-sm text-[var(--ink-muted)]">
            Nippon V3 · Tokyo · Kyoto · Osaka
          </p>
        </div>

        <div className="rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-5 shadow-xs">
          {!configured ? (
            <div
              role="alert"
              className="rounded-2xl border border-[var(--amber-border)] bg-[var(--amber-bg)] p-4 text-sm text-[var(--amber-ink)]"
            >
              <p className="font-bold">Setup isn&apos;t finished</p>
              <p className="mt-1 leading-relaxed">
                This app stays locked until the group password (<code className="font-mono text-xs">ADMIN_PASSWORD</code>) is configured on the server.
              </p>
            </div>
          ) : (
            <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
              <div>
                <label
                  htmlFor="group-password"
                  className="block text-xs font-semibold uppercase tracking-wider text-[var(--ink-muted)]"
                >
                  Group password
                </label>
                <div className="relative mt-2">
                  <input
                    id="group-password"
                    type={showPassword ? "text" : "password"}
                    autoComplete="current-password"
                    autoFocus
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter group password"
                    className="min-h-[48px] w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] pr-16 pl-4 text-base text-[var(--ink)] placeholder:text-[var(--ink-muted)] focus:border-[var(--tokyo)] focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? "Hide password" : "Show password"}
                    className="absolute top-1/2 right-1 inline-flex h-11 min-w-[44px] -translate-y-1/2 items-center justify-center rounded-lg px-2 text-xs font-semibold text-[var(--ink-muted)]"
                  >
                    {showPassword ? "Hide" : "Show"}
                  </button>
                </div>
              </div>

              {error ? (
                <div
                  role="alert"
                  className="rounded-xl border border-[var(--danger)]/30 bg-[var(--danger-bg)] px-3.5 py-2.5 text-sm font-medium text-[var(--danger)]"
                >
                  {error}
                </div>
              ) : null}

              <button
                type="submit"
                disabled={submitting}
                className="min-h-[48px] w-full rounded-xl bg-[var(--tokyo)] px-4 text-base font-bold text-white shadow-xs transition active:scale-[0.99] disabled:opacity-60"
              >
                {submitting ? "Unlocking..." : "Unlock"}
              </button>
            </form>
          )}
        </div>

        <p className="mt-6 text-center text-xs leading-relaxed text-[var(--ink-muted)]">
          Using this from your iPhone Home Screen? Installed Home Screen apps don&apos;t share Safari cookies, so you&apos;ll unlock once more after adding it.
        </p>
      </div>
    </main>
  );
}

"use client";

import { useRef, useState, type FormEvent } from "react";
import { apiJson } from "./api";
import { NipponLogoBadge } from "./StationBadge";

const PIN_LENGTH = 8;
const PAD_KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9"];

export function UnlockView({ configured, pin }: { configured: boolean; pin: boolean }) {
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const pinRef = useRef<HTMLInputElement>(null);

  const setPin = (value: string) => {
    if (submitting) return;
    const next = value.replace(/\D/g, "").slice(0, PIN_LENGTH);
    setPassword(next);
    setError(null);
    if (next.length === PIN_LENGTH && next !== password) void unlock(next);
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    if (pin && password.length < PIN_LENGTH) {
      setError(`Enter all ${PIN_LENGTH} digits.`);
      return;
    }
    void unlock(password);
  };

  const unlock = async (password: string) => {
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
      if (pin) {
        setPassword("");
        pinRef.current?.focus();
      }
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
            Nippon V3 · Hokkaido to Tokyo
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
                This app stays locked until the group PIN (<code className="font-mono text-xs">ADMIN_PASSWORD</code>) is configured on the server.
              </p>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              {pin ? (
                <div>
                  <label htmlFor="group-pin" className="block text-center text-sm font-semibold text-[var(--ink-muted)]">
                    Enter the group PIN
                  </label>
                  {/* inputMode none keeps the phone keyboard from covering the pad; hardware keys, paste and autofill still work. */}
                  <input
                    ref={pinRef}
                    id="group-pin"
                    type="password"
                    inputMode="none"
                    autoComplete="current-password"
                    autoFocus
                    maxLength={PIN_LENGTH}
                    readOnly={submitting}
                    value={password}
                    onChange={(e) => setPin(e.target.value)}
                    className="mt-2 min-h-[52px] w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] text-center text-2xl tracking-[0.35em] text-[var(--ink)] focus:border-[var(--tokyo)] focus:outline-none"
                  />
                  <p className="mt-1.5 text-center text-xs tabular-nums text-[var(--ink-muted)]" aria-hidden="true">
                    {password.length} of {PIN_LENGTH}
                  </p>
                  <div role="group" aria-label="Number pad" className="mx-auto mt-3 grid max-w-[18rem] grid-cols-3 gap-2.5">
                    {[...PAD_KEYS, "", "0", "back"].map((key) =>
                      key === "" ? (
                        <span key="gap" />
                      ) : (
                        <button
                          key={key}
                          type="button"
                          disabled={submitting}
                          aria-label={key === "back" ? "Delete last digit" : key}
                          onClick={() => setPin(key === "back" ? password.slice(0, -1) : password + key)}
                          className={`min-h-[56px] rounded-2xl border border-[var(--border)] bg-[var(--bg)] font-bold text-[var(--ink)] transition active:scale-[0.97] active:bg-[var(--surface)] disabled:opacity-60 ${key === "back" ? "text-sm" : "text-xl tabular-nums"}`}
                        >
                          {key === "back" ? "Delete" : key}
                        </button>
                      ),
                    )}
                  </div>
                </div>
              ) : (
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
              )}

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

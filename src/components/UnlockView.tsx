"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { apiJson } from "./api";
import { NipponLogoBadge } from "./StationBadge";

const PIN_LENGTH = 8;
const PAD_KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9"];

type Mode = "signin" | "register" | "claim";

export function UnlockView({
  claimOpen,
  groupPin,
  nextPath = "/",
}: {
  claimOpen: boolean;
  groupPin: boolean;
  nextPath?: string;
}) {
  const [mode, setMode] = useState<Mode>("signin");
  const [name, setName] = useState("");
  const [pin, setPin] = useState("");
  const [groupSecret, setGroupSecret] = useState("");
  const [claimMembers, setClaimMembers] = useState<{ id: string; name: string }[]>([]);
  const [claimUserId, setClaimUserId] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pinRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!claimOpen) return;
    const params = new URLSearchParams(window.location.search);
    if (params.get("claim") === "1") setMode("claim");
  }, [claimOpen]);

  const setPinValue = (value: string) => {
    if (submitting) return;
    const next = value.replace(/\D/g, "").slice(0, PIN_LENGTH);
    setPin(next);
    setError(null);
    if (mode === "signin" && name.trim() && next.length === PIN_LENGTH && next !== pin) {
      void submitSignIn(next);
    }
  };

  const finish = async () => {
    const session = await fetch("/api/session", { credentials: "same-origin" });
    if (!session.ok) {
      setError("Signed in, but this browser did not keep the session. Try again on HTTPS or localhost.");
      setSubmitting(false);
      return;
    }
    window.location.assign(nextPath);
  };

  const submitSignIn = async (pinValue: string) => {
    if (!name.trim()) {
      setError("Enter your name.");
      return;
    }
    if (pinValue.length < PIN_LENGTH) {
      setError(`Enter all ${PIN_LENGTH} digits.`);
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await apiJson("/api/unlock", {
        method: "POST",
        body: JSON.stringify({ name: name.trim(), pin: pinValue }),
      });
      await finish();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not sign in.");
      setSubmitting(false);
      setPin("");
      pinRef.current?.focus();
    }
  };

  const submitRegister = async (e: FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      await apiJson("/api/register", {
        method: "POST",
        body: JSON.stringify({ name: name.trim(), pin }),
      });
      await finish();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create the account.");
      setSubmitting(false);
    }
  };

  const startClaim = async (e: FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await apiJson<{ members: { id: string; name: string }[] }>("/api/claim", {
        method: "POST",
        body: JSON.stringify({ password: groupSecret }),
      });
      setClaimMembers(res.members);
      setClaimUserId(res.members[0]?.id ?? "");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not check the group PIN.");
    } finally {
      setSubmitting(false);
    }
  };

  const finishClaim = async (e: FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      await apiJson("/api/claim", {
        method: "POST",
        body: JSON.stringify({ password: groupSecret, userId: claimUserId, pin }),
      });
      await finish();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not claim that name.");
      setSubmitting(false);
    }
  };

  return (
    <main className="flex min-h-dvh flex-col justify-between bg-[var(--bg)] pt-[max(12px,var(--app-safe-top))] text-[var(--ink)] safe-bottom">
      <div className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-6 py-10">
        <div className="mb-8 flex flex-col items-center text-center">
          <NipponLogoBadge size={76} />
          <div className="mt-4 flex items-center gap-2">
            <span className="h-2 w-2 rounded-full bg-[var(--tokyo)]" />
            <span className="h-2 w-2 rounded-full bg-[var(--kyoto)]" />
            <span className="h-2 w-2 rounded-full bg-[var(--osaka)]" />
          </div>
          <h1 className="mt-3 text-2xl font-extrabold tracking-tight text-[var(--ink)]">Nippon HQ</h1>
          <p className="mt-1 text-sm text-[var(--ink-muted)]">Your trips, one stop at a time</p>
        </div>

        <div className="rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-5 shadow-xs">
          {mode === "signin" ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void submitSignIn(pin);
              }}
              className="space-y-4"
            >
              <div>
                <label htmlFor="signin-name" className="block text-xs font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
                  Your name
                </label>
                <input
                  id="signin-name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  autoComplete="username"
                  className="mt-2 min-h-[48px] w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 text-base text-[var(--ink)] focus:border-[var(--tokyo)] focus:outline-none"
                />
              </div>
              <PinPad pin={pin} pinRef={pinRef} submitting={submitting} onChange={setPinValue} label="Your PIN" />
              {error ? <ErrorBox message={error} /> : null}
              <button
                type="submit"
                disabled={submitting}
                className="min-h-[48px] w-full rounded-xl bg-[var(--tokyo)] px-4 text-base font-bold text-white shadow-xs"
              >
                {submitting ? "Signing in..." : "Sign in"}
              </button>
            </form>
          ) : null}

          {mode === "register" ? (
            <form onSubmit={(e) => void submitRegister(e)} className="space-y-4">
              <div>
                <label htmlFor="register-name" className="block text-xs font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
                  Your name
                </label>
                <input
                  id="register-name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="mt-2 min-h-[48px] w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 text-base text-[var(--ink)] focus:border-[var(--tokyo)] focus:outline-none"
                />
              </div>
              <PinPad pin={pin} pinRef={pinRef} submitting={submitting} onChange={setPinValue} label="Choose an 8-digit PIN" />
              {error ? <ErrorBox message={error} /> : null}
              <button
                type="submit"
                disabled={submitting}
                className="min-h-[48px] w-full rounded-xl bg-[var(--tokyo)] px-4 text-base font-bold text-white shadow-xs"
              >
                {submitting ? "Creating..." : "Create account"}
              </button>
            </form>
          ) : null}

          {mode === "claim" ? (
            claimMembers.length === 0 ? (
              <form onSubmit={(e) => void startClaim(e)} className="space-y-4">
                <p className="text-sm text-[var(--ink-muted)]">
                  Enter the old group {groupPin ? "PIN" : "password"} once, then pick your name and set a personal PIN.
                </p>
                {groupPin ? (
                  <PinPad
                    pin={groupSecret}
                    pinRef={pinRef}
                    submitting={submitting}
                    onChange={(value) => setGroupSecret(value.replace(/\D/g, "").slice(0, PIN_LENGTH))}
                    label="Old group PIN"
                  />
                ) : (
                  <input
                    type="password"
                    value={groupSecret}
                    onChange={(e) => setGroupSecret(e.target.value)}
                    className="min-h-[48px] w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 text-base"
                    placeholder="Old group password"
                  />
                )}
                {error ? <ErrorBox message={error} /> : null}
                <button type="submit" disabled={submitting} className="min-h-[48px] w-full rounded-xl bg-[var(--tokyo)] px-4 text-base font-bold text-white">
                  {submitting ? "Checking..." : "Continue"}
                </button>
              </form>
            ) : (
              <form onSubmit={(e) => void finishClaim(e)} className="space-y-4">
                <label htmlFor="claim-name" className="block text-xs font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
                  Your name
                </label>
                <select
                  id="claim-name"
                  value={claimUserId}
                  onChange={(e) => setClaimUserId(e.target.value)}
                  className="min-h-[48px] w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 text-base"
                >
                  {claimMembers.map((member) => (
                    <option key={member.id} value={member.id}>
                      {member.name}
                    </option>
                  ))}
                </select>
                <PinPad pin={pin} pinRef={pinRef} submitting={submitting} onChange={setPinValue} label="Choose your PIN" />
                {error ? <ErrorBox message={error} /> : null}
                <button type="submit" disabled={submitting} className="min-h-[48px] w-full rounded-xl bg-[var(--tokyo)] px-4 text-base font-bold text-white">
                  {submitting ? "Saving..." : "Claim name"}
                </button>
              </form>
            )
          ) : null}
        </div>

        <div className="mt-5 flex flex-col gap-2 text-center text-sm">
          {mode !== "signin" ? (
            <button type="button" className="min-h-[44px] font-semibold text-[var(--ink)]" onClick={() => { setMode("signin"); setError(null); }}>
              Back to sign in
            </button>
          ) : (
            <>
              <button type="button" className="min-h-[44px] font-semibold text-[var(--ink)]" onClick={() => { setMode("register"); setError(null); setPin(""); }}>
                Create an account
              </button>
              {claimOpen ? (
                <button type="button" className="min-h-[44px] font-semibold text-[var(--ink)]" onClick={() => { setMode("claim"); setError(null); setPin(""); }}>
                  Claim your name with the old group PIN
                </button>
              ) : null}
            </>
          )}
        </div>

        <p className="mt-6 text-center text-xs leading-relaxed text-[var(--ink-muted)]">
          Using this from your iPhone Home Screen? Installed Home Screen apps don&apos;t share Safari cookies, so you&apos;ll sign in once more after adding it.
        </p>
      </div>
    </main>
  );
}

function ErrorBox({ message }: { message: string }) {
  return (
    <div role="alert" className="rounded-xl border border-[var(--danger)]/30 bg-[var(--danger-bg)] px-3.5 py-2.5 text-sm font-medium text-[var(--danger)]">
      {message}
    </div>
  );
}

function PinPad({
  pin,
  pinRef,
  submitting,
  onChange,
  label,
}: {
  pin: string;
  pinRef: React.RefObject<HTMLInputElement | null>;
  submitting: boolean;
  onChange: (value: string) => void;
  label: string;
}) {
  return (
    <div>
      <label htmlFor="pin-pad" className="block text-center text-sm font-semibold text-[var(--ink-muted)]">
        {label}
      </label>
      <input
        ref={pinRef}
        id="pin-pad"
        type="password"
        inputMode="none"
        autoComplete="current-password"
        maxLength={PIN_LENGTH}
        readOnly={submitting}
        value={pin}
        onChange={(e) => onChange(e.target.value)}
        className="mt-2 min-h-[52px] w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] text-center text-2xl tracking-[0.35em] text-[var(--ink)] focus:border-[var(--tokyo)] focus:outline-none"
      />
      <p className="mt-1.5 text-center text-xs tabular-nums text-[var(--ink-muted)]" aria-hidden="true">
        {pin.length} of {PIN_LENGTH}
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
              onClick={() => onChange(key === "back" ? pin.slice(0, -1) : pin + key)}
              className={`min-h-[56px] rounded-2xl border border-[var(--border)] bg-[var(--bg)] font-bold text-[var(--ink)] transition active:scale-[0.97] active:bg-[var(--surface)] disabled:opacity-60 ${key === "back" ? "text-sm" : "text-xl tabular-nums"}`}
            >
              {key === "back" ? "Delete" : key}
            </button>
          ),
        )}
      </div>
    </div>
  );
}

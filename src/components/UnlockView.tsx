"use client";

import { SignUp, useAuth, useSignIn, useSignUp } from "@clerk/nextjs";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { NipponLogoBadge } from "./StationBadge";
import { safeNextPath } from "@/lib/safe-next";

export function UnlockView({
  nextPath = "/",
  clerkReady = false,
  ticket = "",
}: {
  nextPath?: string;
  clerkReady?: boolean;
  ticket?: string;
}) {
  if (!clerkReady) {
    return <UnlockShell clerkReady={false} />;
  }
  return <ClerkUnlock key={ticket} nextPath={nextPath} ticket={ticket} />;
}

function UnlockShell({
  clerkReady,
  invitation,
  error,
  busy,
  onSubmit,
  verifyEmail,
  onResendCode,
  onRestart,
}: {
  clerkReady: boolean;
  invitation?: ReactNode;
  error?: string | null;
  busy?: boolean;
  onSubmit?: (event: FormEvent<HTMLFormElement>) => void;
  verifyEmail?: boolean;
  onResendCode?: () => void;
  onRestart?: () => void;
}) {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center px-6 pb-10 pt-[max(2.5rem,calc(var(--app-safe-top)+1.5rem))] text-[var(--ink)] safe-bottom">
      <div className="mb-8 flex flex-col items-center text-center">
        <NipponLogoBadge size={64} />
        <h1 className="mt-4 text-2xl font-extrabold">Nippon HQ</h1>
        <p className="mt-1 text-sm text-[var(--ink-muted)]">Station gate</p>
      </div>
      <div className="space-y-4 rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-4">
        {!invitation ? (
          <p className="text-sm text-[var(--ink-muted)]">
            {verifyEmail ? "Enter the verification code sent to your email." : "Sign in with your email and password."}
          </p>
        ) : null}
        {!clerkReady ? (
          <p className="text-sm text-[var(--ink-muted)]">Email sign-in is not configured on this host yet.</p>
        ) : null}
        {verifyEmail ? (
          <form onSubmit={onSubmit} className="space-y-3" method="post" action="/unlock">
            <input
              name="code"
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              placeholder="Verification code"
              aria-label="Verification code"
              required
              className="min-h-[48px] w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 text-base"
            />
            <button
              type="submit"
              disabled={busy}
              className="flex min-h-[48px] w-full items-center justify-center rounded-xl bg-[var(--tokyo)] px-4 font-bold text-white disabled:opacity-60"
            >
              {busy ? "Please wait…" : "Verify and sign in"}
            </button>
            <button type="button" onClick={onResendCode} disabled={busy} className="min-h-[44px] text-sm underline disabled:opacity-60">
              Send a new code
            </button>
            {onRestart ? (
              <button type="button" onClick={onRestart} disabled={busy} className="ml-4 min-h-[44px] text-sm underline disabled:opacity-60">
                Start over
              </button>
            ) : null}
          </form>
        ) : invitation ?? (
          <form onSubmit={onSubmit} className="space-y-3" method="post" action="/unlock">
            <input
              id="username"
              name="username"
              type="email"
              inputMode="email"
              autoComplete="username"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              placeholder="Email"
              aria-label="Email"
              className="min-h-[48px] w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 text-base"
            />
            <input
              id="password"
              name="password"
              type="password"
              autoComplete="current-password"
              placeholder="Password"
              aria-label="Password"
              className="min-h-[48px] w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 text-base"
            />
            <button
              type="submit"
              disabled={busy || !clerkReady}
              className="flex min-h-[48px] w-full items-center justify-center rounded-xl bg-[var(--tokyo)] px-4 font-bold text-white disabled:opacity-60"
            >
              {busy ? "Signing in..." : "Sign in"}
            </button>
          </form>
        )}
        {error ? (
          <p role="alert" className="text-sm text-[var(--danger)]">
            {error}
          </p>
        ) : null}
        <div id="clerk-captcha" />
      </div>
    </main>
  );
}

function needsEmailCode(signIn: ReturnType<typeof useSignIn>["signIn"]): boolean {
  return (signIn.status === "needs_client_trust" || signIn.status === "needs_second_factor") &&
    signIn.supportedSecondFactors.some((factor) => factor.strategy === "email_code");
}

const inviteFields = [
  { field: "password", name: "password", label: "Password", type: "password", autoComplete: "new-password" },
  { field: "first_name", name: "firstName", label: "First name", type: "text", autoComplete: "given-name" },
  { field: "last_name", name: "lastName", label: "Last name", type: "text", autoComplete: "family-name" },
  { field: "username", name: "username", label: "Username", type: "text", autoComplete: "username" },
  { field: "phone_number", name: "phoneNumber", label: "Phone number", type: "tel", autoComplete: "tel" },
] as const;

const inputClass = "min-h-[48px] w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 text-base";
const buttonClass = "min-h-[48px] w-full rounded-xl bg-[var(--tokyo)] px-4 font-bold text-white disabled:opacity-60";

function ClerkUnlock({ nextPath, ticket }: { nextPath: string; ticket: string }) {
  const { isLoaded } = useAuth();
  const { signIn, fetchStatus: signInStatus } = useSignIn();
  const { signUp, fetchStatus: signUpStatus } = useSignUp();
  const startedTicket = useRef(false);
  const [invitationStatus, setInvitationStatus] = useState<"opening" | "sign-up" | "sign-in" | "failed">("opening");
  const [sentInviteCode, setSentInviteCode] = useState<"email" | "phone" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const busy = !isLoaded || submitting || signInStatus === "fetching" || signUpStatus === "fetching";
  const verifyEmail = isLoaded && (!ticket || invitationStatus === "sign-in") && needsEmailCode(signIn);
  const destination = `/setup?next=${encodeURIComponent(safeNextPath(nextPath))}`;

  const finish = async (kind: "sign-in" | "sign-up") => {
    const target = kind === "sign-up" ? signUp : signIn;
    const result = await target.finalize({
      navigate: ({ session, decorateUrl }) => {
        if (session?.currentTask) {
          setError("Your account requires another step. Ask the trip organizer for help.");
          return;
        }
        const url = decorateUrl(destination);
        window.location.href = url;
      },
    });
    if (result.error) setError(result.error.message || "Could not finish sign-in.");
  };

  const sendCode = async () => {
    const result = await signIn.mfa.sendEmailCode();
    if (result.error) setError(result.error.message || "Could not send a verification code.");
  };

  useEffect(() => {
    if (!ticket || !isLoaded || startedTicket.current) return;
    startedTicket.current = true;
    void (async () => {
      const invited = await signUp.ticket({ ticket });
      if (!invited.error) {
        if (signUp.status === "complete") {
          await finish("sign-up");
          return;
        }
        if (signUp.status === "missing_requirements") {
          setInvitationStatus("sign-up");
          return;
        }
      }
      const existing = await signIn.ticket({ ticket });
      if (!existing.error && signIn.status === "complete") {
        await finish("sign-in");
        return;
      }
      if (!existing.error && needsEmailCode(signIn)) {
        setInvitationStatus("sign-in");
        await sendCode();
        return;
      }
      setInvitationStatus("failed");
      setError("That invitation could not be opened. Ask for a new invite.");
    })().catch(() => {
      setInvitationStatus("failed");
      setError("Could not open your invitation. Open your invitation link again to retry.");
    });
    // Ticket handling runs once on arrival.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ticket, isLoaded]);

  const submitPassword = async (fields: FormData) => {
    const address = String(fields.get("username") ?? "").trim();
    const password = String(fields.get("password") ?? "");
    if (!address || !password) {
      setError("Enter your email and password.");
      return;
    }
    const gate = await fetch("/api/sign-in", {
      method: "POST",
      credentials: "same-origin",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: address }),
    });
    if (!gate.ok) {
      const body = (await gate.json().catch(() => null)) as { error?: string } | null;
      setError(body?.error || "Could not start sign-in.");
      return;
    }
    const signedIn = await signIn.password({ identifier: address, password });
    if (signedIn.error) {
      setError(signedIn.error.message || "Could not sign in.");
      return;
    }
    if (signIn.status === "complete") {
      await finish("sign-in");
      return;
    }
    if (needsEmailCode(signIn)) {
      await sendCode();
      return;
    }
    setError("Could not finish sign-in.");
  };

  const submitCode = async (fields: FormData) => {
    const code = String(fields.get("code") ?? "").trim();
    if (!code) {
      setError("Enter your verification code.");
      return;
    }
    const result = await signIn.mfa.verifyEmailCode({ code });
    if (result.error) setError(result.error.message || "Could not verify the code.");
    else if (signIn.status === "complete") await finish("sign-in");
    else setError("Could not finish sign-in.");
  };

  const restart = async () => {
    const result = await signIn.reset();
    if (result.error) setError(result.error.message || "Could not restart sign-in.");
  };

  const run = async (action: () => Promise<void>) => {
    if (busy) return;
    setError(null);
    setSubmitting(true);
    try {
      await action();
    } catch {
      setError("Could not reach the sign-in service. Try again.");
    } finally {
      setSubmitting(false);
    }
  };

  let invitation: ReactNode;
  if (ticket && invitationStatus === "opening") {
    invitation = <p className="text-sm text-[var(--ink-muted)]">Opening your invitation…</p>;
  } else if (ticket && invitationStatus === "failed") {
    invitation = <a className="text-sm underline" href={`/unlock?next=${encodeURIComponent(nextPath)}`}>Sign in to an existing account</a>;
  } else if (invitationStatus === "sign-up") {
    const missing = inviteFields.filter(({ field }) => signUp.missingFields.includes(field));
    const verification = signUp.unverifiedFields.includes("email_address") && signUp.verifications.emailAddress.supportedStrategies.includes("email_code") ? "email"
      : signUp.unverifiedFields.includes("phone_number") && signUp.verifications.phoneNumber.supportedStrategies.includes("phone_code") ? "phone" : null;
    const sendInviteCode = async () => {
      const result = verification === "email" ? await signUp.verifications.sendEmailCode()
        : await signUp.verifications.sendPhoneCode();
      if (result.error) setError(result.error.message || "Could not send a verification code.");
      else setSentInviteCode(verification);
    };
    const submitInvitation = async (fields: FormData) => {
      if (missing.length) {
        const details = Object.fromEntries(missing.map(({ name }) => [name, String(fields.get(name) ?? "")]));
        const result = await signUp.update(details);
        if (result.error) {
          setError(result.error.message || "Could not update your account.");
          return;
        }
      } else if (verification) {
        const code = String(fields.get("code") ?? "").trim();
        const result = verification === "email" ? await signUp.verifications.verifyEmailCode({ code })
          : await signUp.verifications.verifyPhoneCode({ code });
        if (result.error) {
          setError(result.error.message || "Could not verify the code.");
          return;
        }
      }
      if (signUp.status === "complete") await finish("sign-up");
    };

    if (signUp.status === "complete") {
      invitation = <button className={buttonClass} disabled={busy} onClick={() => void run(() => finish("sign-up"))}>Finish signing in</button>;
    } else if (missing.length < signUp.missingFields.length || (!missing.length && !verification)) {
      invitation = <SignUp routing="hash" forceRedirectUrl={destination} signInUrl={`/unlock?next=${encodeURIComponent(nextPath)}`} />;
    } else {
      invitation = (
        <form className="space-y-3" method="post" action="/unlock" onSubmit={(event) => {
          event.preventDefault();
          const fields = new FormData(event.currentTarget);
          void run(() => submitInvitation(fields));
        }}>
          <p className="text-sm text-[var(--ink-muted)]">
            {missing.length ? "Finish setting up your invited account." : `Verify your ${verification === "email" ? "email address" : "phone number"}.`}
          </p>
          {missing.map(({ name, label, type, autoComplete }) => (
            <label key={name} className="block space-y-1 text-sm font-semibold">
              <span>{label}</span>
              <input className={inputClass} name={name} type={type} autoComplete={autoComplete} required />
            </label>
          ))}
          {!missing.length && sentInviteCode === verification ? (
            <input className={inputClass} name="code" inputMode="numeric" autoComplete="one-time-code" aria-label="Verification code" placeholder="Verification code" required />
          ) : null}
          {missing.length || sentInviteCode === verification ? (
            <button className={buttonClass} disabled={busy}>{busy ? "Please wait…" : "Continue"}</button>
          ) : null}
          {!missing.length ? (
            <button className={sentInviteCode === verification ? "min-h-[44px] text-sm underline" : buttonClass} type="button" disabled={busy} onClick={() => void run(sendInviteCode)}>
              {sentInviteCode === verification ? "Send a new code" : "Send verification code"}
            </button>
          ) : null}
        </form>
      );
    }
  }

  return (
    <UnlockShell
      clerkReady
      invitation={invitation}
      error={error}
      busy={busy}
      verifyEmail={verifyEmail}
      onResendCode={() => void run(sendCode)}
      onRestart={ticket ? undefined : () => void run(restart)}
      onSubmit={(event) => {
        event.preventDefault();
        const fields = new FormData(event.currentTarget);
        void run(() => (verifyEmail ? submitCode(fields) : submitPassword(fields)));
      }}
    />
  );
}

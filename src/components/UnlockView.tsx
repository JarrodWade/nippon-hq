"use client";

import { SignUp, useAuth, useSignIn, useSignUp } from "@clerk/nextjs";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { safeNextPath } from "@/lib/safe-next";
import { NipponLogoBadge } from "./StationBadge";
import { TicketIcon } from "./TripIcons";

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

function MailIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={className ?? "h-5 w-5"}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x="3" y="5" width="18" height="14" rx="2.5" />
      <path d="m4 7 8 6 8-6" />
    </svg>
  );
}

function KeyIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={className ?? "h-5 w-5"}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <circle cx="8" cy="15" r="4" />
      <path d="m11 12 9-9m-2 2 2 2m-5 1 2 2" />
    </svg>
  );
}

function PassCardIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={className ?? "h-4 w-4"}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x="3" y="6" width="18" height="12" rx="2" />
      <path d="M7 10h4m-4 4h2m6-2a2 2 0 1 0 0-0.01" />
    </svg>
  );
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
  const [showPassword, setShowPassword] = useState(false);

  return (
    <div className="flex min-h-dvh w-full flex-col bg-[#000000] text-[var(--ink)]">
      {/* Top hero station gate artwork extending behind status bar safe area */}
      <div className="relative mx-auto w-full max-w-lg shrink-0 overflow-hidden">
        <div
          className="relative w-full"
          style={{
            height: "clamp(205px, 31dvh, 295px)",
            paddingTop: "env(safe-area-inset-top, 0px)",
          }}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/images/station-gate-hero.jpg"
            alt=""
            aria-hidden="true"
            className="absolute inset-0 h-full w-full object-cover object-[50%_72%] select-none"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0"
            style={{
              background:
                "linear-gradient(180deg, rgba(0,0,0,0.42) 0%, rgba(0,0,0,0.08) 32%, rgba(0,0,0,0.42) 76%, #000000 100%)",
            }}
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 hidden sm:block"
            style={{
              background:
                "linear-gradient(90deg, #000000 0%, rgba(0,0,0,0) 14%, rgba(0,0,0,0) 86%, #000000 100%)",
            }}
          />
        </div>

        {/* Circular Nippon HQ crest overlapping the hero bottom edge */}
        <div className="relative z-10 -mt-10 flex justify-center">
          <div className="rounded-full bg-[#000000] p-0.5 shadow-[0_6px_28px_rgba(240,90,70,0.28)]">
            <NipponLogoBadge size={72} />
          </div>
        </div>
      </div>

      <main
        className="mx-auto flex w-full max-w-md flex-1 flex-col justify-between pb-6"
        style={{
          paddingLeft: "max(20px, env(safe-area-inset-left, 0px))",
          paddingRight: "max(20px, env(safe-area-inset-right, 0px))",
        }}
      >
        <div className="flex flex-col">
          {/* Station Gate Heading */}
          <div className="mt-3 flex flex-col items-center text-center">
            <h1 className="text-[28px] font-extrabold leading-tight tracking-tight text-white">
              Nippon HQ
            </h1>
            <p className="mt-1 text-[15px] font-medium text-[#d4d4d8]">
              Station gate
            </p>
            <p className="mt-1.5 inline-flex items-center gap-1.5 text-[12.5px] text-[#a1a1aa]">
              <TicketIcon className="h-3.5 w-3.5" />
              <span>改札口 • Ticket Gate</span>
            </p>
            <p className="mt-2.5 text-[11px] leading-relaxed tracking-[0.01em] text-[#8e8e93]">
              <span className="whitespace-nowrap">Please stand behind the yellow line</span>
              <span className="mx-1.5 hidden sm:inline">•</span>
              <br className="sm:hidden" />
              <span className="whitespace-nowrap">黄色い線の内側にお下がりください</span>
            </p>
          </div>

          {/* Auth Controls — NO outer card wrapper */}
          <div className="mt-4 w-full">
            {verifyEmail ? (
              <form onSubmit={onSubmit} className="space-y-4" method="post" action="/unlock">
                <div className="overflow-hidden rounded-[18px] border border-white/[0.08] bg-[#181818]">
                  <label htmlFor="code" className="flex min-h-[64px] items-center gap-3.5 px-4 py-2.5">
                    <MailIcon className="h-5 w-5 shrink-0 text-[#a1a1aa]" />
                    <span className="min-w-0 flex-1">
                      <span className="block text-[12px] font-medium text-[#a1a1aa]">Verification code</span>
                      <input
                        id="code"
                        name="code"
                        type="text"
                        inputMode="numeric"
                        autoComplete="one-time-code"
                        placeholder="Enter 6-digit code"
                        aria-label="Verification code"
                        required
                        className="apple-form-control mt-0.5 w-full bg-transparent text-[16px] text-white placeholder:text-[#6e6e73] focus:outline-none"
                      />
                    </span>
                  </label>
                </div>
                <button
                  type="submit"
                  disabled={busy}
                  className="flex min-h-[52px] w-full items-center justify-center gap-2 rounded-[16px] bg-[var(--tokyo)] px-4 text-[16px] font-bold text-white shadow-[0_8px_24px_rgba(240,90,70,0.28)] active:scale-[0.99] disabled:opacity-60"
                >
                  <TicketIcon className="h-5 w-5" />
                  <span>{busy ? "Please wait…" : "Verify and sign in"}</span>
                </button>
                <div className="flex items-center justify-center gap-5 pt-1 text-[13.5px] text-[#a1a1aa]">
                  <button type="button" onClick={onResendCode} disabled={busy} className="min-h-[40px] underline-offset-4 hover:text-white hover:underline disabled:opacity-60">
                    Send a new code
                  </button>
                  {onRestart ? (
                    <button type="button" onClick={onRestart} disabled={busy} className="min-h-[40px] underline-offset-4 hover:text-white hover:underline disabled:opacity-60">
                      Start over
                    </button>
                  ) : null}
                </div>
              </form>
            ) : invitation ?? (
              <form onSubmit={onSubmit} className="space-y-4" method="post" action="/unlock">
                <div className="divide-y divide-white/[0.08] overflow-hidden rounded-[18px] border border-white/[0.08] bg-[#181818]">
                  <label
                    htmlFor="username"
                    className="flex min-h-[66px] cursor-text items-center gap-3.5 px-4 py-2.5 focus-within:bg-white/[0.02]"
                  >
                    <MailIcon className="h-5 w-5 shrink-0 text-[#a1a1aa]" />
                    <span className="min-w-0 flex-1">
                      <span className="block text-[12px] font-medium leading-tight text-[#a1a1aa]">
                        Email
                      </span>
                      <input
                        id="username"
                        name="username"
                        type="email"
                        inputMode="email"
                        autoComplete="username"
                        autoCapitalize="none"
                        autoCorrect="off"
                        spellCheck={false}
                        placeholder="crew@nipponhq.jp"
                        aria-label="Email"
                        className="apple-form-control mt-0.5 w-full bg-transparent text-[16px] leading-snug text-white placeholder:text-[#6e6e73] focus:outline-none"
                      />
                    </span>
                  </label>

                  <div className="flex min-h-[66px] items-center gap-3.5 px-4 py-2.5 focus-within:bg-white/[0.02]">
                    <KeyIcon className="h-5 w-5 shrink-0 text-[#a1a1aa]" />
                    <label htmlFor="password" className="min-w-0 flex-1 cursor-text">
                      <span className="block text-[12px] font-medium leading-tight text-[#a1a1aa]">
                        Password
                      </span>
                      <input
                        id="password"
                        name="password"
                        type={showPassword ? "text" : "password"}
                        autoComplete="current-password"
                        placeholder="••••••••••"
                        aria-label="Password"
                        className="apple-form-control mt-0.5 w-full bg-transparent text-[16px] leading-snug text-white placeholder:text-[#6e6e73] focus:outline-none"
                      />
                    </label>
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? "Hide password" : "Show password"}
                      aria-pressed={showPassword}
                      className="inline-flex min-h-[32px] shrink-0 items-center justify-center rounded-lg bg-white/[0.08] px-3 text-[12.5px] font-medium text-[#e4e4e7] active:scale-95"
                    >
                      {showPassword ? "Hide" : "Show"}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={busy || !clerkReady}
                  className="flex min-h-[52px] w-full items-center justify-center gap-2 rounded-[16px] bg-[var(--tokyo)] px-4 text-[16px] font-bold text-white shadow-[0_8px_24px_rgba(240,90,70,0.28)] transition-transform active:scale-[0.99] disabled:opacity-60"
                >
                  <TicketIcon className="h-5 w-5" />
                  <span>{busy ? "Signing in…" : "Tap to Enter / Sign in"}</span>
                </button>
              </form>
            )}

            {error ? (
              <p
                role="alert"
                className="mt-4 rounded-2xl border border-[var(--tokyo)]/35 bg-[#261412] px-3.5 py-2.5 text-center text-[13.5px] text-[#ff8b7d]"
              >
                {error}
              </p>
            ) : null}

            {!clerkReady ? (
              <p className="mt-3 text-center text-[12px] text-[#71717a]">
                Email sign-in is not configured on this host yet.
              </p>
            ) : null}

            <div id="clerk-captcha" />
          </div>
        </div>
      </main>

      {/* Subtle Japanese tactile yellow paving strip + Nippon Pass footer */}
      <footer className="mt-auto w-full shrink-0">
        <div
          aria-hidden="true"
          className="h-3.5 w-full"
          style={{
            backgroundColor: "#b89634",
            backgroundImage:
              "radial-gradient(circle, rgba(255,232,140,0.75) 1.5px, rgba(130,98,18,0.45) 2.2px, transparent 2.8px)",
            backgroundSize: "14px 7px",
            backgroundPosition: "center",
            boxShadow: "inset 0 2px 3px rgba(0,0,0,0.35), inset 0 -2px 3px rgba(0,0,0,0.35)",
          }}
        />
        <div
          className="flex items-center justify-center gap-2 border-t border-white/[0.08] bg-[#141414] pt-3 text-[11px] font-medium uppercase tracking-[0.16em] text-[#a1a1aa]"
          style={{
            paddingBottom: "max(12px, env(safe-area-inset-bottom, 0px))",
            paddingLeft: "max(16px, env(safe-area-inset-left, 0px))",
            paddingRight: "max(16px, env(safe-area-inset-right, 0px))",
          }}
        >
          <PassCardIcon className="h-4 w-4 text-[#a1a1aa]" />
          <span>Nippon Pass • Inside</span>
        </div>
      </footer>
    </div>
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

const inviteInputClass =
  "apple-form-control min-h-[48px] w-full rounded-xl border border-white/[0.08] bg-[#0d0d0d] px-3.5 text-[16px] text-white placeholder:text-[#6e6e73] focus:outline-none";
const inviteButtonClass =
  "min-h-[50px] w-full rounded-[16px] bg-[var(--tokyo)] px-4 text-[16px] font-bold text-white disabled:opacity-60";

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
    invitation = <p className="text-center text-sm text-[#a1a1aa]">Opening your invitation…</p>;
  } else if (ticket && invitationStatus === "failed") {
    invitation = (
      <div className="text-center">
        <a className="text-sm text-[#d4d4d8] underline underline-offset-4" href={`/unlock?next=${encodeURIComponent(nextPath)}`}>
          Sign in to an existing account
        </a>
      </div>
    );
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
      invitation = <button className={inviteButtonClass} disabled={busy} onClick={() => void run(() => finish("sign-up"))}>Finish signing in</button>;
    } else if (missing.length < signUp.missingFields.length || (!missing.length && !verification)) {
      invitation = <SignUp routing="hash" forceRedirectUrl={destination} signInUrl={`/unlock?next=${encodeURIComponent(nextPath)}`} />;
    } else {
      invitation = (
        <form
          className="space-y-3 rounded-[18px] border border-white/[0.08] bg-[#181818] p-4"
          method="post"
          action="/unlock"
          onSubmit={(event) => {
            event.preventDefault();
            const fields = new FormData(event.currentTarget);
            void run(() => submitInvitation(fields));
          }}
        >
          <p className="text-sm text-[#a1a1aa]">
            {missing.length ? "Finish setting up your invited account." : `Verify your ${verification === "email" ? "email address" : "phone number"}.`}
          </p>
          {missing.map(({ name, label, type, autoComplete }) => (
            <label key={name} className="block space-y-1 text-sm font-semibold text-[#e4e4e7]">
              <span>{label}</span>
              <input className={inviteInputClass} name={name} type={type} autoComplete={autoComplete} required />
            </label>
          ))}
          {!missing.length && sentInviteCode === verification ? (
            <input className={inviteInputClass} name="code" inputMode="numeric" autoComplete="one-time-code" aria-label="Verification code" placeholder="Verification code" required />
          ) : null}
          {missing.length || sentInviteCode === verification ? (
            <button className={inviteButtonClass} disabled={busy}>{busy ? "Please wait…" : "Continue"}</button>
          ) : null}
          {!missing.length ? (
            <button className={sentInviteCode === verification ? "min-h-[44px] text-sm text-[#a1a1aa] underline underline-offset-4" : inviteButtonClass} type="button" disabled={busy} onClick={() => void run(sendInviteCode)}>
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

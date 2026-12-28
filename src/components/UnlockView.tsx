"use client";

import { SignUp, useAuth, useSignIn, useSignUp } from "@clerk/nextjs";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { whenVisible } from "./when-visible";
import { safeNextPath } from "@/lib/safe-next";
import { SittingNekoIcon } from "./icons/JapanUIElements";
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

function roundedWindowPath(x: number, y: number, w: number, h: number, r: number) {
  return `M${x + r} ${y}H${x + w - r}A${r} ${r} 0 0 1 ${x + w} ${y + r}V${y + h - r}A${r} ${r} 0 0 1 ${x + w - r} ${y + h}H${x + r}A${r} ${r} 0 0 1 ${x} ${y + h - r}V${y + r}A${r} ${r} 0 0 1 ${x + r} ${y}Z`;
}

function SignInTrainWindowHero() {
  const winLeft = { x: -54, y: 18, w: 108, h: 128, r: 16 };
  const winCenter = { x: 74, y: 18, w: 242, h: 128, r: 16 };
  const winRight = { x: 336, y: 18, w: 108, h: 128, r: 16 };
  const windows = [winLeft, winCenter, winRight];

  const wallCutoutPath = [
    "M-4 0H394V176H-4Z",
    ...windows.map((win) => roundedWindowPath(win.x, win.y, win.w, win.h, win.r)),
  ].join(" ");

  return (
    <div
      className="relative mx-auto w-full max-w-lg shrink-0 overflow-hidden bg-[var(--bg)]"
      style={{ paddingTop: "max(14px, var(--app-safe-top, env(safe-area-inset-top, 0px)))" }}
    >
      {/* Inside-the-Shinkansen multi-window viewport */}
      <div className="relative h-[clamp(110px,50svh_-_176px,176px)] w-full overflow-hidden bg-[#0a0a0c]" aria-hidden="true">
        {/* Back layer: single seamlessly cross-faded 3-panel Japanese horizon panorama */}
        <div className="window-scenery-scroll absolute inset-y-0 left-0 flex h-full w-[2280px]">
          {[0, 1].map((idx) => (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              key={idx}
              src="/images/signin-japan-panorama.jpg"
              alt=""
              aria-hidden="true"
              className="h-full w-[1140px] shrink-0 object-cover object-[50%_46%] select-none"
            />
          ))}
        </div>

        {/* Front layer: Shinkansen cabin wall with 3 rounded window cutouts (no CSS mask-image) */}
        <svg
          viewBox="0 0 390 176"
          preserveAspectRatio="none"
          className="pointer-events-none absolute inset-0 z-[2] h-full w-full"
          aria-hidden="true"
        >
          <defs>
            <linearGradient id="cabinGlass" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.1" />
              <stop offset="32%" stopColor="#FFFFFF" stopOpacity="0.02" />
              <stop offset="56%" stopColor="#FFFFFF" stopOpacity="0" />
              <stop offset="76%" stopColor="#FFFFFF" stopOpacity="0.05" />
              <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
            </linearGradient>
            <linearGradient id="cabinFadeBottom" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--bg)" stopOpacity="0" />
              <stop offset="65%" stopColor="var(--bg)" stopOpacity="0.88" />
              <stop offset="100%" stopColor="var(--bg)" stopOpacity="1" />
            </linearGradient>
            <linearGradient id="cabinHeaderFade" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--bg)" stopOpacity="1" />
              <stop offset="100%" stopColor="var(--bg)" stopOpacity="0" />
            </linearGradient>
            {windows.map((win, i) => (
              <clipPath key={i} id={`shinkansenWinClip-${i}`}>
                <rect x={win.x} y={win.y} width={win.w} height={win.h} rx={win.r} />
              </clipPath>
            ))}
          </defs>

          {/* Subtle glass reflection sheen & top roller-shade lip inside each window */}
          {windows.map((win, i) => (
            <g key={i} clipPath={`url(#shinkansenWinClip-${i})`}>
              <rect
                x={win.x}
                y={win.y}
                width={win.w}
                height={win.h}
                fill="url(#cabinGlass)"
              />
              {/* Pull-down shade lip */}
              <rect x={win.x} y={win.y} width={win.w} height={8} fill="#18181c" fillOpacity="0.92" />
              <line
                x1={win.x}
                y1={win.y + 8}
                x2={win.x + win.w}
                y2={win.y + 8}
                stroke="rgba(255,255,255,0.16)"
                strokeWidth="0.9"
              />
              {/* Centered silver pull handle */}
              <rect
                x={win.x + win.w / 2 - 14}
                y={win.y + 3.2}
                width={28}
                height={2.2}
                rx={1.1}
                fill="rgba(255,255,255,0.28)"
              />
            </g>
          ))}

          {/* Solid cabin interior wall with 3 rounded cutouts */}
          <path d={wallCutoutPath} fill="var(--bg)" fillRule="evenodd" />

          {/* Crisp brushed-metal inner bezel strokes around each window */}
          {windows.map((win, i) => (
            <rect
              key={i}
              x={win.x}
              y={win.y}
              width={win.w}
              height={win.h}
              rx={win.r}
              fill="none"
              stroke="var(--border-strong)"
              strokeWidth="1.5"
            />
          ))}

          {/* Clean cabin sill edge highlight */}
          <line x1="0" y1="154" x2="390" y2="154" stroke="rgba(255,255,255,0.08)" strokeWidth="1" />

          {/* Fade the window edges into the cabin */}
          <rect x="0" y="0" width="390" height="16" fill="url(#cabinHeaderFade)" />
          <rect x="0" y="154" width="390" height="22" fill="url(#cabinFadeBottom)" />
        </svg>

        {/* Left/right OLED edge vignette so peeking windows blend cleanly on wide screens */}
        <div className="pointer-events-none absolute inset-y-0 left-0 z-[3] w-8 bg-gradient-to-r from-[var(--bg)] to-transparent" />
        <div className="pointer-events-none absolute inset-y-0 right-0 z-[3] w-8 bg-gradient-to-l from-[var(--bg)] to-transparent" />
      </div>

      {/* Circular Nippon HQ crest overlapping the cabin sill */}
      <div className="relative z-10 -mt-7 flex justify-center">
        <div className="rounded-full bg-[var(--bg)] p-0.5 shadow-[0_6px_28px_rgba(240,90,70,0.28)]">
          <NipponLogoBadge size={68} />
        </div>
      </div>
    </div>
  );
}

const gateButtonClass =
  "flex min-h-[52px] w-full items-center justify-center gap-2 rounded-[16px] bg-[#c63728] px-4 text-[16px] font-bold text-white shadow-[0_8px_24px_rgba(240,90,70,0.28)] motion-safe:transition-transform motion-safe:active:scale-[0.99] disabled:opacity-60";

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
    <div className="flex min-h-dvh w-full flex-col bg-[var(--bg)] text-[var(--ink)]">
      {/* Inside-the-Shinkansen multi-window horizon hero */}
      <SignInTrainWindowHero />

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
            <h1 className="inline-flex items-center justify-center gap-2 text-[28px] font-extrabold leading-tight tracking-tight text-[var(--ink)]">
              <span>Nippon HQ</span>
              <SittingNekoIcon size={32} className="-mt-0.5" />
            </h1>
            <p className="mt-1 text-[15px] font-medium text-[var(--ink-secondary)]">
              Station gate
            </p>
            <p className="mt-2.5 text-[12px] leading-snug tracking-[0.01em] text-[var(--ink-muted)]">
              <span>Please stand behind the yellow line</span>
              <br />
              <span lang="ja">黄色い線の内側にお下がりください</span>
            </p>
          </div>

          {/* Auth Controls — NO outer card wrapper */}
          <div className="mt-4 w-full">
            {verifyEmail ? (
              <form onSubmit={onSubmit} className="space-y-4" method="post" action="/unlock">
                <div className="overflow-hidden rounded-[18px] border border-[var(--border)] bg-[var(--surface)]">
                  <label htmlFor="code" className="flex min-h-[64px] items-center gap-3.5 px-4 py-2.5 focus-within:inset-ring-2 focus-within:inset-ring-[var(--tokyo)]">
                    <MailIcon className="h-5 w-5 shrink-0 text-[var(--ink-muted)]" />
                    <span className="min-w-0 flex-1">
                      <span className="block text-[13px] font-medium text-[var(--ink-secondary)]">Verification code</span>
                      <input
                        id="code"
                        name="code"
                        type="text"
                        inputMode="numeric"
                        autoComplete="one-time-code"
                        placeholder="Enter 6-digit code"
                        aria-label="Verification code"
                        required
                        className="apple-form-control mt-0.5 w-full bg-transparent text-[16px] text-[var(--ink)] placeholder:text-[var(--ink-muted)] focus:outline-none"
                      />
                    </span>
                  </label>
                </div>
                <button
                  type="submit"
                  disabled={busy}
                  className={gateButtonClass}
                >
                  <TicketIcon className="h-5 w-5" />
                  <span>{busy ? "Please wait…" : "Verify and sign in"}</span>
                </button>
                <div className="flex items-center justify-center gap-5 pt-1 text-[13.5px] text-[var(--ink-muted)]">
                  <button type="button" onClick={onResendCode} disabled={busy} className="min-h-[44px] underline-offset-4 hover:text-[var(--ink)] hover:underline disabled:opacity-60">
                    Send a new code
                  </button>
                  {onRestart ? (
                    <button type="button" onClick={onRestart} disabled={busy} className="min-h-[44px] underline-offset-4 hover:text-[var(--ink)] hover:underline disabled:opacity-60">
                      Start over
                    </button>
                  ) : null}
                </div>
              </form>
            ) : invitation ?? (
              <form onSubmit={onSubmit} className="space-y-4" method="post" action="/unlock">
                <div className="divide-y divide-[var(--border)] overflow-hidden rounded-[18px] border border-[var(--border)] bg-[var(--surface)]">
                  <label
                    htmlFor="username"
                    className="flex min-h-[66px] cursor-text items-center gap-3.5 px-4 py-2.5 focus-within:inset-ring-2 focus-within:inset-ring-[var(--tokyo)]"
                  >
                    <MailIcon className="h-5 w-5 shrink-0 text-[var(--ink-muted)]" />
                    <span className="min-w-0 flex-1">
                      <span className="block text-[13px] font-medium leading-tight text-[var(--ink-secondary)]">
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
                        className="apple-form-control mt-0.5 w-full bg-transparent text-[16px] leading-snug text-[var(--ink)] placeholder:text-[var(--ink-muted)] focus:outline-none"
                      />
                    </span>
                  </label>

                  <div className="flex min-h-[66px] items-center gap-3.5 px-4 py-2.5 focus-within:inset-ring-2 focus-within:inset-ring-[var(--tokyo)]">
                    <KeyIcon className="h-5 w-5 shrink-0 text-[var(--ink-muted)]" />
                    <label htmlFor="password" className="min-w-0 flex-1 cursor-text">
                      <span className="block text-[13px] font-medium leading-tight text-[var(--ink-secondary)]">
                        Password
                      </span>
                      <input
                        id="password"
                        name="password"
                        type={showPassword ? "text" : "password"}
                        autoComplete="current-password"
                        placeholder="••••••••••"
                        aria-label="Password"
                        className="apple-form-control mt-0.5 w-full bg-transparent text-[16px] leading-snug text-[var(--ink)] placeholder:text-[var(--ink-muted)] focus:outline-none"
                      />
                    </label>
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? "Hide password" : "Show password"}
                      aria-pressed={showPassword}
                      className="inline-flex min-h-[44px] min-w-[60px] shrink-0 items-center justify-center rounded-xl bg-[var(--surface-elevated)] px-3 text-[13px] font-semibold text-[var(--ink)] active:bg-[var(--border-strong)]"
                    >
                      {showPassword ? "Hide" : "Show"}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={busy || !clerkReady}
                  className={gateButtonClass}
                >
                  <TicketIcon className="h-5 w-5" />
                  <span>{busy ? "Signing in…" : "Tap to Enter"}</span>
                  {!busy && <span className="sr-only">— Sign in</span>}
                </button>
              </form>
            )}

            {error ? (
              <p
                role="alert"
                className="mt-4 rounded-2xl border border-[var(--tokyo)]/35 bg-[var(--danger-bg)] px-3.5 py-2.5 text-center text-[13.5px] text-[var(--danger)]"
              >
                {error}
              </p>
            ) : null}

            {!clerkReady ? (
              <p className="mt-3 text-center text-[12px] text-[var(--ink-muted)]">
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
          className="flex items-center justify-center gap-2 border-t border-[var(--border)] bg-[var(--surface)] pt-3 text-[11px] font-medium uppercase tracking-[0.16em] text-[var(--ink-muted)]"
          style={{
            paddingBottom: "max(12px, env(safe-area-inset-bottom, 0px))",
            paddingLeft: "max(16px, env(safe-area-inset-left, 0px))",
            paddingRight: "max(16px, env(safe-area-inset-right, 0px))",
          }}
        >
          <PassCardIcon className="h-4 w-4 text-[var(--ink-muted)]" />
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
  "apple-form-control min-h-[48px] w-full rounded-xl border border-[var(--border)] bg-[var(--surface-input)] px-3.5 text-[16px] text-[var(--ink)] placeholder:text-[var(--ink-muted)] focus:ring-2 focus:ring-[var(--tokyo)]";
const inviteButtonClass =
  "min-h-[50px] w-full rounded-[16px] bg-[#c63728] px-4 text-[16px] font-bold text-white disabled:opacity-60";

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
    const redeem = async () => {
      startedTicket.current = true;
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
    };
    return whenVisible(() => void redeem().catch(() => {
      setInvitationStatus("failed");
      setError("Could not open your invitation. Open your invitation link again to retry.");
    }));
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
    invitation = <p className="text-center text-sm text-[var(--ink-muted)]">Opening your invitation…</p>;
  } else if (ticket && invitationStatus === "failed") {
    invitation = (
      <div className="text-center">
        <a className="text-sm text-[var(--ink-secondary)] underline underline-offset-4" href={`/unlock?next=${encodeURIComponent(nextPath)}`}>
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
          className="space-y-3 rounded-[18px] border border-[var(--border)] bg-[var(--surface)] p-4"
          method="post"
          action="/unlock"
          onSubmit={(event) => {
            event.preventDefault();
            const fields = new FormData(event.currentTarget);
            void run(() => submitInvitation(fields));
          }}
        >
          <p className="text-sm text-[var(--ink-muted)]">
            {missing.length ? "Finish setting up your invited account." : `Verify your ${verification === "email" ? "email address" : "phone number"}.`}
          </p>
          {missing.map(({ name, label, type, autoComplete }) => (
            <label key={name} className="block space-y-1 text-sm font-semibold text-[var(--ink)]">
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
            <button className={sentInviteCode === verification ? "min-h-[44px] text-sm text-[var(--ink-muted)] underline underline-offset-4" : inviteButtonClass} type="button" disabled={busy} onClick={() => void run(sendInviteCode)}>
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

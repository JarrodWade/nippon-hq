"use client";

import { useSignIn, useSignUp } from "@clerk/nextjs";
import { useEffect, useState, type FormEvent } from "react";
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
    return <UnlockShell nextPath={nextPath} clerkReady={false} ticket={ticket} />;
  }
  return <ClerkUnlock nextPath={nextPath} ticket={ticket} />;
}

function UnlockShell({
  nextPath,
  clerkReady,
  ticket,
  error,
  busy,
  onSubmit,
}: {
  nextPath: string;
  clerkReady: boolean;
  ticket: string;
  error?: string | null;
  busy?: boolean;
  onSubmit?: (event: FormEvent<HTMLFormElement>) => void;
}) {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center px-6 pb-10 pt-[max(2.5rem,calc(var(--app-safe-top)+1.5rem))] text-[var(--ink)] safe-bottom">
      <div className="mb-8 flex flex-col items-center text-center">
        <NipponLogoBadge size={64} />
        <h1 className="mt-4 text-2xl font-extrabold">Nippon HQ</h1>
        <p className="mt-1 text-sm text-[var(--ink-muted)]">Station gate</p>
      </div>
      <div className="space-y-4 rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-4">
        <p className="text-sm text-[var(--ink-muted)]">
          Sign in with your email and password.
        </p>
        {!clerkReady ? (
          <p className="text-sm text-[var(--ink-muted)]">Email sign-in is not configured on this host yet.</p>
        ) : null}
        {ticket && clerkReady ? (
          <p className="text-sm text-[var(--ink-muted)]">Opening your invitation…</p>
        ) : (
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
        <p className="sr-only">{nextPath}</p>
      </div>
    </main>
  );
}

function ClerkUnlock({ nextPath, ticket }: { nextPath: string; ticket: string }) {
  const { signIn, fetchStatus: signInStatus } = useSignIn();
  const { signUp, fetchStatus: signUpStatus } = useSignUp();
  const [error, setError] = useState<string | null>(null);
  const busy = signInStatus === "fetching" || signUpStatus === "fetching";

  const finish = async (kind: "sign-in" | "sign-up") => {
    const target = kind === "sign-up" ? signUp : signIn;
    await target.finalize({
      navigate: ({ session, decorateUrl }) => {
        if (session?.currentTask) return;
        const url = decorateUrl(safeNextPath(nextPath));
        window.location.href = url;
      },
    });
  };

  useEffect(() => {
    if (!ticket) return;
    void (async () => {
      setError(null);
      const invited = await signUp.create({ strategy: "ticket", ticket });
      if (!invited.error && signUp.status === "complete") {
        await finish("sign-up");
        return;
      }
      const existing = await signIn.ticket({ ticket });
      if (!existing.error && signIn.status === "complete") {
        await finish("sign-in");
        return;
      }
      setError("That invitation could not be opened. Ask for a new invite.");
    })();
    // Ticket handling runs once on arrival.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ticket]);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);
    const fields = new FormData(event.currentTarget);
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
    setError("Could not finish sign-in.");
  };

  return (
    <UnlockShell
      nextPath={nextPath}
      clerkReady
      ticket={ticket}
      error={error}
      busy={busy}
      onSubmit={(event) => void submit(event)}
    />
  );
}

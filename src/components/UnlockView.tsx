"use client";

import { NipponLogoBadge } from "./StationBadge";

export function UnlockView({ nextPath = "/" }: { nextPath?: string; claimOpen?: boolean; groupPin?: boolean }) {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center px-6 pb-10 pt-[max(2.5rem,calc(var(--app-safe-top)+1.5rem))] text-[var(--ink)] safe-bottom">
      <div className="mb-8 flex flex-col items-center text-center">
        <NipponLogoBadge size={64} />
        <h1 className="mt-4 text-2xl font-extrabold">Nippon HQ</h1>
        <p className="mt-1 text-sm text-[var(--ink-muted)]">Station gate</p>
      </div>
      <div className="space-y-4 rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-4">
        <p className="text-sm text-[var(--ink-muted)]">
          Sign in with your Grok account to open Nippon HQ. Use the same SpaceXSI sign-in page, including X or Grok.
        </p>
        <a
          href={nextPath}
          className="flex min-h-[48px] w-full items-center justify-center rounded-xl bg-[var(--tokyo)] px-4 font-bold text-white"
        >
          Continue
        </a>
      </div>
    </main>
  );
}

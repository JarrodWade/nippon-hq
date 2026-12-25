"use client";

import { NipponLogoBadge } from "./StationBadge";

export function ClosedView() {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center px-6 pb-10 pt-[max(2.5rem,calc(var(--app-safe-top)+1.5rem))] text-[var(--ink)] safe-bottom">
      <div className="mb-8 flex flex-col items-center text-center">
        <NipponLogoBadge size={64} />
        <h1 className="mt-4 text-2xl font-extrabold">Nippon HQ</h1>
        <p className="mt-1 text-sm text-[var(--ink-muted)]">Station closed</p>
      </div>
      <div className="space-y-4 rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-4">
        <p className="text-sm text-[var(--ink-muted)]">
          This trip station is closed to this account. No trips are available.
        </p>
        <a
          href="/sign-out"
          className="flex min-h-[48px] w-full items-center justify-center rounded-xl bg-[var(--tokyo)] px-4 font-bold text-white"
        >
          Sign out
        </a>
      </div>
    </main>
  );
}

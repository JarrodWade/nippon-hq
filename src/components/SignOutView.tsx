"use client";

import { useClerk } from "@clerk/nextjs";
import { useEffect } from "react";
import { clearVault } from "../../public/vault.js";
import { NipponLogoBadge } from "./StationBadge";

async function clearDevice() {
  await Promise.allSettled([clearVault(), Promise.race([
    (async () => {
      const worker = await navigator.serviceWorker?.getRegistration("/");
      const sub = await worker?.pushManager?.getSubscription();
      if (!sub) return;
      await Promise.allSettled([
        sub.unsubscribe(),
        fetch("/api/reminders", { method: "DELETE", keepalive: true }),
      ]);
    })(),
    new Promise(resolve => setTimeout(resolve, 2500)),
  ])]);
}

export function SignOutView({ clerkReady }: { clerkReady: boolean }) {
  if (!clerkReady) return <SignOutShell clerkReady={false} />;
  return <ClerkSignOut />;
}

function SignOutShell({ clerkReady }: { clerkReady: boolean }) {
  useEffect(() => {
    if (!clerkReady) {
      void clearDevice().then(() => window.location.replace("/unlock"));
    }
  }, [clerkReady]);

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center px-6 pb-10 pt-[max(2.5rem,calc(var(--app-safe-top)+1.5rem))] text-[var(--ink)] safe-bottom">
      <div className="mb-8 flex flex-col items-center text-center">
        <NipponLogoBadge size={64} />
        <h1 className="mt-4 text-2xl font-extrabold">Nippon HQ</h1>
        <p className="mt-1 text-sm text-[var(--ink-muted)]">Signing out</p>
      </div>
    </main>
  );
}

function ClerkSignOut() {
  const clerk = useClerk();

  useEffect(() => {
    void clearDevice().then(() => clerk.signOut({ redirectUrl: "/unlock" }));
  }, [clerk]);

  return <SignOutShell clerkReady />;
}

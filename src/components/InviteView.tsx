"use client";

import { useEffect, useState } from "react";
import { apiJson } from "./api";
import { NipponLogoBadge } from "./StationBadge";

export function InviteView({ token }: { token: string }) {
  const [tripName, setTripName] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void apiJson<{ invite: { tripName: string } }>(`/api/invites/${encodeURIComponent(token)}`)
      .then((data) => setTripName(data.invite.tripName))
      .catch((err) => setError(err instanceof Error ? err.message : "This invite is no longer valid"));
  }, [token]);

  const accept = async () => {
    setBusy(true);
    setError(null);
    try {
      const session = await fetch("/api/session", { credentials: "same-origin" });
      if (session.status === 401) {
        window.location.assign(`/setup?next=${encodeURIComponent(`/invite/${encodeURIComponent(token)}`)}`);
        return;
      }
      if (session.status === 403) {
        window.location.assign("/closed");
        return;
      }
      if (!session.ok) throw new Error("Could not check your sign-in. Try again.");
      const res = await apiJson<{ tripId: string }>(`/api/invites/${encodeURIComponent(token)}`, { method: "POST" });
      window.location.assign(`/trips/${res.tripId}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not join that trip.");
      setBusy(false);
    }
  };

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center px-6 pb-10 pt-[max(2.5rem,calc(var(--app-safe-top)+1.5rem))] text-[var(--ink)] safe-bottom">
      <div className="mb-8 flex flex-col items-center text-center">
        <NipponLogoBadge size={64} />
        <h1 className="mt-4 text-2xl font-extrabold">Nippon HQ</h1>
        <p className="mt-1 text-sm text-[var(--ink-muted)]">{tripName ? `Join ${tripName}` : "Invite"}</p>
      </div>
      {error ? <p className="mb-4 text-sm text-[var(--danger)]">{error}</p> : null}
      <button
        type="button"
        disabled={busy || !tripName}
        onClick={() => void accept()}
        className="min-h-[48px] rounded-xl bg-[var(--tokyo)] px-4 text-base font-bold text-white disabled:opacity-60"
      >
        {busy ? "Joining..." : "Join this trip"}
      </button>
    </main>
  );
}

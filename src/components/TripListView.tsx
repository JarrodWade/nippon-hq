"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import { apiJson } from "./api";
import { NipponLogoBadge } from "./StationBadge";

type TripSummary = {
  id: string;
  name: string;
  windowNote: string;
  month: number | null;
  role: "owner" | "member";
};

export function TripListView() {
  const [trips, setTrips] = useState<TripSummary[]>([]);
  const [me, setMe] = useState<{ id: string; name: string } | null>(null);
  const [name, setName] = useState("");
  const [month, setMonth] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);

  const refresh = async () => {
    const data = await apiJson<{ trips: TripSummary[]; me: { id: string; name: string } }>("/api/trips");
    setTrips(data.trips);
    setMe(data.me);
  };

  useEffect(() => {
    void refresh()
      .catch((err) => setError(err instanceof Error ? err.message : "Could not load trips."))
      .finally(() => setLoading(false));
  }, []);

  const create = async (e: FormEvent) => {
    e.preventDefault();
    setCreating(true);
    setError(null);
    try {
      const res = await apiJson<{ trip: TripSummary }>("/api/trips", {
        method: "POST",
        body: JSON.stringify({
          name: name.trim(),
          month: month ? Number(month) : null,
        }),
      });
      window.location.assign(`/trips/${res.trip.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create the trip.");
      setCreating(false);
    }
  };

  const lock = async () => {
    await apiJson("/api/lock", { method: "POST" });
    window.location.assign("/unlock");
  };

  return (
    <main className="flex min-h-dvh w-full flex-col bg-[var(--bg)] pb-6 text-[var(--ink)] safe-bottom">
      <header className="app-top-bar mb-6 border-b border-[var(--border)] pb-3">
        <div className="mx-auto flex w-full max-w-lg items-center justify-between gap-3 px-4 pt-3">
          <div className="flex items-center gap-3">
            <NipponLogoBadge size={40} />
            <div>
              <h1 className="text-xl font-extrabold tracking-tight">Nippon HQ</h1>
              <p className="text-sm text-[var(--ink-muted)]">{me ? me.name : "Your trips"}</p>
            </div>
          </div>
          <button type="button" onClick={() => void lock()} className="min-h-[44px] rounded-full border border-[var(--border)] px-3 text-sm font-semibold">
            Sign out
          </button>
        </div>
      </header>
      <div className="mx-auto flex w-full max-w-lg flex-1 flex-col px-4">

      {error ? (
        <div role="alert" className="mb-4 rounded-xl border border-[var(--danger)]/30 bg-[var(--danger-bg)] px-3.5 py-2.5 text-sm text-[var(--danger)]">
          {error}
        </div>
      ) : null}

      {loading ? <p className="text-sm text-[var(--ink-muted)]">Loading trips...</p> : null}

      <ul className="space-y-3">
        {trips.map((trip) => (
          <li key={trip.id}>
            <Link
              href={`/trips/${trip.id}`}
              className="flex min-h-[72px] items-center justify-between gap-3 rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-4 py-3"
            >
              <div className="min-w-0">
                <p className="font-bold">{trip.name}</p>
                <p className="text-sm text-[var(--ink-muted)]">{trip.windowNote || (trip.role === "owner" ? "Your trip" : "Shared with you")}</p>
              </div>
              <span className="shrink-0 text-xs font-semibold uppercase tracking-wider text-[var(--ink-muted)]">{trip.role}</span>
            </Link>
          </li>
        ))}
      </ul>

      {!loading && trips.length === 0 ? (
        <p className="mt-4 text-sm text-[var(--ink-muted)]">No trips yet. Create one to start a plan.</p>
      ) : null}

      <form onSubmit={(e) => void create(e)} className="mt-8 space-y-3 rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-4">
        <h2 className="text-base font-bold">Create a trip</h2>
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Trip name"
          className="min-h-[48px] w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 text-base"
        />
        <select
          value={month}
          onChange={(e) => setMonth(e.target.value)}
          className="min-h-[48px] w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 text-base"
        >
          <option value="">Month not set</option>
          {["January","February","March","April","May","June","July","August","September","October","November","December"].map((label, i) => (
            <option key={label} value={String(i + 1)}>{label}</option>
          ))}
        </select>
        <button type="submit" disabled={creating || !name.trim()} className="min-h-[48px] w-full rounded-xl bg-[var(--tokyo)] px-4 text-base font-bold text-white disabled:opacity-60">
          {creating ? "Creating..." : "Create trip"}
        </button>
      </form>
      </div>
    </main>
  );
}

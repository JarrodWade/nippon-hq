"use client";

import { useEffect, useState, type FormEvent } from "react";
import { apiJson } from "./api";
import { NipponLogoBadge } from "./StationBadge";
import { prepareTripPhoto } from "./photo";
import { safeNextPath } from "@/lib/safe-next";

type Unbound = { id: string; name: string; needsPin: boolean };
type Profile = { id: string; name: string; ready: boolean };

export function ProfileSetupView({ nextPath = "/" }: { nextPath?: string }) {
  const [grokName, setGrokName] = useState("");
  const [profile, setProfile] = useState<Profile | null>(null);
  const [canCreate, setCanCreate] = useState(false);
  const [unbound, setUnbound] = useState<Unbound[]>([]);
  const [name, setName] = useState("");
  const [pin, setPin] = useState("");
  const [picked, setPicked] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = async () => {
    const data = await apiJson<{
      grokName: string;
      profile: Profile | null;
      canCreate: boolean;
      unbound: Unbound[];
    }>("/api/profile");
    setGrokName(data.grokName);
    setProfile(data.profile);
    setUnbound(data.unbound);
    setCanCreate(data.canCreate);
    setName(data.profile?.name || data.grokName || "");
  };

  useEffect(() => {
    void load().catch((err) => setError(err instanceof Error ? err.message : "Could not load your profile."));
  }, []);

  // Migrated profiles can already be complete when their Clerk account binds.
  useEffect(() => {
    if (profile?.ready) window.location.replace(safeNextPath(nextPath));
  }, [profile?.ready, nextPath]);

  const bind = async (e: FormEvent) => {
    e.preventDefault();
    if (!picked) return;
    setBusy(true);
    setError(null);
    try {
      const data = await apiJson<{ profile: Profile }>("/api/profile", {
        method: "POST",
        body: JSON.stringify({ action: "bind", userId: picked, pin }),
      });
      setProfile(data.profile);
      setName(data.profile.name);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not bind that profile.");
    } finally {
      setBusy(false);
    }
  };

  const finish = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await apiJson("/api/profile", { method: "POST", body: JSON.stringify({ action: canCreate ? "create" : "finish", name }) });
      window.location.assign(safeNextPath(nextPath));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save that profile.");
      setBusy(false);
    }
  };

  const upload = async (file: File | null) => {
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      const prepared = await prepareTripPhoto(file);
      const form = new FormData();
      form.append("file", prepared, prepared.name);
      await apiJson("/api/profile/photo", { method: "POST", body: form });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save that photo.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col px-6 pb-10 pt-[max(2.5rem,calc(var(--app-safe-top)+1.5rem))] text-[var(--ink)] safe-bottom">
      <div className="mb-8 flex flex-col items-center text-center">
        <NipponLogoBadge size={64} />
        <h1 className="mt-4 text-2xl font-extrabold">Nippon HQ</h1>
        <p className="mt-1 text-sm text-[var(--ink-muted)]">Profile stop</p>
      </div>
      {error ? (
        <div role="alert" className="mb-4 rounded-xl border border-[var(--danger)]/30 bg-[var(--danger-bg)] px-3.5 py-2.5 text-sm text-[var(--danger)]">
          {error}
        </div>
      ) : null}

      {!profile && unbound.length > 0 ? (
        <form onSubmit={(e) => void bind(e)} className="space-y-3 rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-4">
          <h2 className="text-base font-bold">Keep an existing profile</h2>
          <p className="text-sm text-[var(--ink-muted)]">
            Pick your current name so trip data stays on that profile. If it has a PIN, enter it once.
          </p>
          <div className="space-y-2">
            {unbound.map((row) => (
              <label key={row.id} className="flex min-h-[48px] items-center gap-3 rounded-xl border border-[var(--border)] px-3">
                <input type="radio" name="profile" checked={picked === row.id} onChange={() => setPicked(row.id)} />
                <span className="font-semibold">{row.name}</span>
              </label>
            ))}
          </div>
          {unbound.find((row) => row.id === picked)?.needsPin ? (
            <input
              value={pin}
              onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 8))}
              inputMode="numeric"
              placeholder="8-digit PIN"
              className="min-h-[48px] w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 text-base"
            />
          ) : null}
          <button type="submit" disabled={busy || !picked} className="min-h-[48px] w-full rounded-xl bg-[var(--tokyo)] font-bold text-white disabled:opacity-60">
            {busy ? "Binding..." : "Bind this profile"}
          </button>
        </form>
      ) : null}

      {!profile && !canCreate && unbound.length === 0 ? (
        <div className="space-y-3 rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-4">
          <h2 className="text-base font-bold">No profile to claim</h2>
          <p className="text-sm text-[var(--ink-muted)]">
            This signed-in email can only keep its own existing trip profile.
          </p>
        </div>
      ) : null}

      {canCreate || (profile && !profile.ready) ? (
        <form onSubmit={(e) => void finish(e)} className="space-y-3 rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-4">
          <h2 className="text-base font-bold">{canCreate ? "Choose your name" : "Preferred name and photo"}</h2>
          <p className="text-sm text-[var(--ink-muted)]">Trip members see this name and picture. A photo is optional.</p>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Preferred name"
            className="min-h-[48px] w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 text-base"
          />
          {!canCreate && <label className="relative flex min-h-[48px] w-full cursor-pointer items-center justify-center rounded-xl border border-[var(--border)] text-sm font-bold">
            Upload a profile picture
            <input
              type="file"
              accept="image/*"
              className="absolute inset-0 cursor-pointer opacity-0"
              onChange={(e) => {
                void upload(e.target.files?.[0] ?? null);
                e.target.value = "";
              }}
            />
          </label>}
          <button type="submit" disabled={busy || !name.trim()} className="min-h-[48px] w-full rounded-xl bg-[var(--tokyo)] font-bold text-white disabled:opacity-60">
            {busy ? "Saving..." : "Open trips"}
          </button>
        </form>
      ) : null}
    </main>
  );
}

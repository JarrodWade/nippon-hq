"use client";

import { useEffect, useState, type FormEvent } from "react";
import { whenVisible } from "./when-visible";
import { apiJson } from "./api";
import { NipponLogoBadge } from "./StationBadge";
import { safeNextPath } from "@/lib/safe-next";

export function ProfileSetupView({ nextPath = "/" }: { nextPath?: string }) {
  const [canCreate, setCanCreate] = useState(false);
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const [saving, setSaving] = useState(false);
  const destination = safeNextPath(nextPath);

  // GETs (including Next prefetches) never claim a profile. Wait for a
  // visible page, then let the server determine the verified identity.
  useEffect(() => {
    const controller = new AbortController();
    const cancel = whenVisible(async () => {
      try {
        const result = await apiJson<{ ready?: boolean; canCreate?: boolean }>("/api/profile", {
          method: "POST", body: JSON.stringify({ action: "claim" }), signal: controller.signal,
        });
        if (controller.signal.aborted) return;
        if (result.ready) window.location.replace(destination);
        else if (result.canCreate) setCanCreate(true);
        else setError("Could not open your trips. Please retry.");
      } catch {
        if (!controller.signal.aborted) setError("Could not open your trips. Check your connection and retry.");
      }
    });
    return () => {
      cancel();
      controller.abort();
    };
  }, [destination, retry]);

  async function create(event: FormEvent) {
    event.preventDefault();
    if (!canCreate || saving || !name.trim()) return;
    setSaving(true);
    setError("");
    try {
      await apiJson("/api/profile", { method: "POST", body: JSON.stringify({ action: "create", name }) });
      window.location.replace(destination);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save your name.");
      setSaving(false);
    }
  }

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col items-center justify-center gap-4 px-6 py-10 text-center text-[var(--ink)] safe-bottom">
      <NipponLogoBadge size={64} />
      <h1 className="text-2xl font-extrabold">Nippon HQ</h1>
      {error && <p role="alert" className="text-sm text-[var(--danger)]">{error}</p>}
      {canCreate ? (
        <form onSubmit={create} className="w-full space-y-3 rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-4 text-left">
          <label htmlFor="traveler" className="font-bold">Choose your name</label>
          <p className="text-sm text-[var(--ink-secondary)]">Trip members will see this name. You can add a photo later in Profile.</p>
          <input id="traveler" autoComplete="nickname" required maxLength={40} value={name}
            onChange={e => setName(e.target.value)} disabled={saving}
            className="min-h-12 w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 text-base" />
          <button disabled={saving || !name.trim()} className="min-h-12 w-full rounded-xl bg-[var(--tokyo)] font-bold text-black disabled:opacity-60">
            {saving ? "Saving…" : "Open trips"}
          </button>
        </form>
      ) : error ? (
        <button className="min-h-11 rounded-xl bg-[var(--tokyo)] px-5 font-bold text-black"
          onClick={() => { setError(""); setRetry(n => n + 1); }}>Retry</button>
      ) : <p role="status" className="text-sm text-[var(--ink-secondary)]">Opening your trips…</p>}
      {(error || canCreate) && <a className="inline-flex min-h-11 items-center font-semibold" href="/sign-out">Sign out</a>}
    </main>
  );
}

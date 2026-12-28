"use client";

import { useEffect, useState } from "react";

type Status = { publicKey: string | null; enabled: boolean; expires?: string; unsubscribe?: boolean };

async function update(tripId: string, body: unknown) {
  const res = await fetch("/api/reminders", {
    method: "POST", headers: { "x-nippon-trip": tripId, "content-type": "application/json" },
    body: JSON.stringify(body), signal: AbortSignal.timeout(12000),
  });
  if (!res.ok) throw Error();
  return res.json() as Promise<Status>;
}

export function DepartureReminders({ tripId, expanded = false }: { tripId: string; expanded?: boolean }) {
  const [open, setOpen] = useState(expanded);
  const [status, setStatus] = useState<Status>();
  const [registration, setRegistration] = useState<ServiceWorkerRegistration>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!("standalone" in navigator && navigator.standalone) || !("serviceWorker" in navigator)
        || !("Notification" in window) || !("PushManager" in window)) return;
    let cancelled = false;
    async function check() {
      const worker = await navigator.serviceWorker.getRegistration("/");
      const sub = await worker?.pushManager.getSubscription();
      const result = await update(tripId, { action: "status", endpoint: sub?.endpoint ?? null });
      if (cancelled || (!result.publicKey && !result.enabled)) return;
      setStatus(result);
      await navigator.serviceWorker.register("/offline-sw.js", { updateViaCache: "none" });
      const ready = await Promise.race([navigator.serviceWorker.ready,
        new Promise<never>((_, reject) => setTimeout(reject, 15000))]);
      if (!cancelled) setRegistration(ready);
    }
    void check().catch(() => { if (!cancelled) setError("Reopen Trip Settings when connected."); });
    return () => { cancelled = true; };
  }, [tripId]);

  if (!status) {
    if (error) return <p role="alert" className="mb-3 text-sm">{error}</p>;
    return expanded ? <p className="mb-3 text-sm text-[var(--ink-muted)]">Departure reminders require a supported iPhone Home Screen installation and an available notification service.</p> : null;
  }
  const denied = Notification.permission === "denied";
  async function toggle() {
    if (!registration || !status) return;
    setBusy(true);
    setError("");
    let created: PushSubscription | undefined;
    try {
      if (status.enabled) {
        const sub = await registration.pushManager.getSubscription();
        if (!sub) throw Error();
        const result = await update(tripId, { action: "off", endpoint: sub.endpoint });
        if (result.unsubscribe) await sub.unsubscribe().catch(() => {});
        setStatus({ ...status, enabled: false });
      } else if (status.publicKey) {
        if (await Notification.requestPermission() !== "granted") throw Error();
        let existing = await registration.pushManager.getSubscription();
        const applicationServerKey = Uint8Array.from(atob(status.publicKey.replace(/-/g,"+").replace(/_/g,"/")), c => c.charCodeAt(0));
        const previous = existing?.options.applicationServerKey;
        if (existing && previous && (previous.byteLength !== applicationServerKey.length ||
            new Uint8Array(previous).some((byte, i) => byte !== applicationServerKey[i]))) {
          await existing.unsubscribe();
          existing = null;
        }
        const subscription = existing ?? (created = await registration.pushManager.subscribe({
          userVisibleOnly: true, applicationServerKey,
        }));
        const result = await update(tripId, { action: "on", subscription, publicKey: status.publicKey });
        setStatus({ ...status, ...result });
      }
    } catch {
      await created?.unsubscribe().catch(() => {});
      setError("Couldn’t confirm the change. Reopen Trip Settings to check.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <details open={open} onToggle={event => setOpen(event.currentTarget.open)} className="mb-3 rounded-2xl bg-[var(--surface)] px-3 text-sm">
      <summary className="cursor-pointer py-3 font-bold">
        <span lang="ja" className="text-[var(--tokyo)]">旅</span> Departure reminders · {status.enabled ? status.publicKey && !denied ? "On" : "Paused" : "Off"}
      </summary>
      <div className="space-y-2 pb-3 text-[var(--ink-secondary)]">
        <p>On this iPhone for this trip. About 3 hours before flights with known airports and 45 minutes before trains from recognized Japanese stations. Includes your bookings and those marked for everyone.</p>
        <p>Alerts hide trip details and may arrive late or be missed. {status.enabled && status.expires
          ? "Ends " + new Date(status.expires).toLocaleDateString() + "." : "Lasts up to 90 days."}</p>
        {denied && <p>Allow notifications for Nippon HQ in iPhone Settings.</p>}
        {error && <p role="alert">{error}</p>}
        <button type="button" disabled={busy || !registration || (!status.enabled && (denied || !status.publicKey))}
          onClick={toggle} className="min-h-11 rounded-full border border-[var(--border)] px-4 font-bold disabled:opacity-50">
          {busy ? "Saving…" : status.enabled ? "Turn off for this trip" : "Turn on for this trip"}
        </button>
      </div>
    </details>
  );
}

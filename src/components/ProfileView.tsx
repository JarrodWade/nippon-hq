"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import { RESEND_COOLDOWN_MS, resendSecondsLeft } from "@/lib/resend-cooldown";
import { apiJson } from "./api";
import { MemberAvatar } from "./MemberAvatar";
import { prepareTripPhoto } from "./photo";
import { NipponLogoBadge } from "./StationBadge";

type EmailRow = { id: string; email: string; verified: boolean };
type Pending = { id: string; subject: string; fromEmail: string; createdAt: string };
type Trip = { id: string; name: string };

export function ProfileView() {
  const [name, setName] = useState("");
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);
  const [emails, setEmails] = useState<EmailRow[]>([]);
  const [pending, setPending] = useState<Pending[]>([]);
  const [trips, setTrips] = useState<Trip[]>([]);
  const [newEmail, setNewEmail] = useState("");
  const [tripPick, setTripPick] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [resentId, setResentId] = useState<string | null>(null);
  const [resendUntil, setResendUntil] = useState<Record<string, number>>({});
  const [resendBusyId, setResendBusyId] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());

  const load = async () => {
    const data = await apiJson<{
      profile: { id: string; name: string; hasPhoto: boolean } | null;
      emails: EmailRow[];
      pendingMail: Pending[];
      trips: Trip[];
    }>("/api/profile");
    setName(data.profile?.name ?? "");
    setPhotoUrl(data.profile?.hasPhoto ? `/api/profile-photos/${data.profile.id}` : null);
    setEmails(data.emails);
    setPending(data.pendingMail);
    setTrips(data.trips);
  };

  useEffect(() => {
    void load().catch((err) => setError(err instanceof Error ? err.message : "Could not load your profile."));
  }, []);

  useEffect(() => {
    const cooling = Object.values(resendUntil).some((until) => until > Date.now());
    if (!cooling) return;
    const timer = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(timer);
  }, [resendUntil]);

  const saveName = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await apiJson("/api/profile", { method: "POST", body: JSON.stringify({ action: "finish", name }) });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save that name.");
    } finally {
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
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save that photo.");
    } finally {
      setBusy(false);
    }
  };

  const addEmail = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const data = await apiJson<{ emails: EmailRow[] }>("/api/profile/emails", {
        method: "POST",
        body: JSON.stringify({ email: newEmail }),
      });
      setEmails(data.emails);
      setNewEmail("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save that address.");
      await load().catch(() => undefined);
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-lg flex-col px-4 pb-10 pt-[max(1.5rem,calc(var(--app-safe-top)+1rem))] text-[var(--ink)] safe-bottom">
      <div className="mb-6 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <NipponLogoBadge size={40} />
          <div>
            <h1 className="text-xl font-extrabold">Profile</h1>
            <p className="text-sm text-[var(--ink-muted)]">Name, photo, and forwarding mail</p>
          </div>
        </div>
        <Link href="/" className="inline-flex min-h-[44px] items-center text-sm font-semibold">
          Trips
        </Link>
      </div>
      {error ? (
        <div role="alert" className="mb-4 rounded-xl border border-[var(--danger)]/30 bg-[var(--danger-bg)] px-3.5 py-2.5 text-sm text-[var(--danger)]">
          {error}
        </div>
      ) : null}

      <section className="mb-4 space-y-3 rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-4">
        <div className="flex items-center gap-3">
          {photoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={photoUrl} alt="" className="h-14 w-14 rounded-full object-cover" />
          ) : (
            <MemberAvatar name={name} size={56} />
          )}
          <form onSubmit={(e) => void saveName(e)} className="min-w-0 flex-1 space-y-2">
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="min-h-[48px] w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 text-base"
            />
            <button type="submit" disabled={busy} className="min-h-[44px] rounded-xl bg-[var(--tokyo)] px-4 text-sm font-bold text-white disabled:opacity-60">
              Save name
            </button>
          </form>
        </div>
        <label className="relative flex min-h-[48px] w-full cursor-pointer items-center justify-center rounded-xl border border-[var(--border)] text-sm font-bold">
          Replace picture
          <input
            type="file"
            accept="image/*"
            className="absolute inset-0 cursor-pointer opacity-0"
            onChange={(e) => {
              void upload(e.target.files?.[0] ?? null);
              e.target.value = "";
            }}
          />
        </label>
        {photoUrl ? (
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              setBusy(true);
              void apiJson("/api/profile/photo", { method: "DELETE" })
                .then(() => load())
                .catch((err: unknown) => setError(err instanceof Error ? err.message : "Could not remove that photo."))
                .finally(() => setBusy(false));
            }}
            className="min-h-[44px] w-full text-sm font-semibold text-[var(--danger)]"
          >
            Remove picture
          </button>
        ) : null}
      </section>

      <section className="mb-4 space-y-3 rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-4">
        <h2 className="text-base font-bold">Forwarding addresses</h2>
        <p className="text-sm text-[var(--ink-muted)]">
          Add each mailbox you forward bookings from. Confirm the link we send before mail from that address can wait for your approval.
        </p>
        <ul className="space-y-2">
          {emails.map((row) => (
            <li key={row.id} className="flex items-center justify-between gap-2 rounded-xl border border-[var(--border)] px-3 py-2">
              <span className="min-w-0">
                <span className="block truncate text-sm font-semibold">{row.email}</span>
                <span className="text-xs text-[var(--ink-muted)]">
                  {resentId === row.id
                    ? "Confirmation sent"
                    : row.verified
                      ? "Confirmed"
                      : "Check that inbox for the confirmation link"}
                </span>
              </span>
              <span className="flex shrink-0 gap-2">
                {!row.verified ? (
                  <button
                    type="button"
                    disabled={resendBusyId === row.id || resendSecondsLeft(resendUntil[row.id] ?? 0, now) > 0}
                    className="min-h-[44px] text-xs font-semibold disabled:opacity-60"
                    onClick={() => {
                      const left = resendSecondsLeft(resendUntil[row.id] ?? 0, Date.now());
                      if (left > 0 || resendBusyId === row.id) return;
                      setResendBusyId(row.id);
                      setError(null);
                      void apiJson<{ emails: EmailRow[] }>("/api/profile/emails", {
                        method: "POST",
                        body: JSON.stringify({ resendId: row.id }),
                      })
                        .then((data) => {
                          setEmails(data.emails);
                          setResentId(row.id);
                          setResendUntil((current) => ({ ...current, [row.id]: Date.now() + RESEND_COOLDOWN_MS }));
                          setNow(Date.now());
                        })
                        .catch((err: unknown) => setError(err instanceof Error ? err.message : "Could not resend that link."))
                        .finally(() => setResendBusyId((current) => (current === row.id ? null : current)));
                    }}
                  >
                    {resendSecondsLeft(resendUntil[row.id] ?? 0, now) > 0
                      ? `Resend in ${resendSecondsLeft(resendUntil[row.id] ?? 0, now)}s`
                      : "Resend"}
                  </button>
                ) : null}
                <button
                  type="button"
                  className="min-h-[44px] text-xs font-semibold text-[var(--danger)]"
                  onClick={() => {
                    void apiJson<{ emails: EmailRow[] }>("/api/profile/emails", {
                      method: "POST",
                      body: JSON.stringify({ removeId: row.id }),
                    })
                      .then((data) => setEmails(data.emails))
                      .catch((err: unknown) => setError(err instanceof Error ? err.message : "Could not remove that address."));
                  }}
                >
                  Remove
                </button>
              </span>
            </li>
          ))}
        </ul>
        <form onSubmit={(e) => void addEmail(e)} className="space-y-2">
          <input
            value={newEmail}
            onChange={(e) => setNewEmail(e.target.value)}
            placeholder="Email you forward from"
            inputMode="email"
            autoComplete="email"
            className="min-h-[48px] w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 text-base"
          />
          <button type="submit" disabled={busy || !newEmail.trim()} className="min-h-[48px] w-full rounded-xl border border-[var(--border)] text-sm font-bold disabled:opacity-60">
            Add address
          </button>
        </form>
      </section>

      <section className="space-y-3 rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-4">
        <h2 className="text-base font-bold">Forwarded mail</h2>
        <p className="text-sm text-[var(--ink-muted)]">Nothing attaches to a flight, hotel, train, or other booking until you approve it.</p>
        {pending.length === 0 ? <p className="text-sm text-[var(--ink-muted)]">No forwarded mail waiting for you.</p> : null}
        <ul className="space-y-3">
          {pending.map((mail) => (
            <li key={mail.id} className="space-y-2 rounded-xl border border-[var(--border)] p-3">
              <p className="font-semibold">{mail.subject}</p>
              <p className="text-xs text-[var(--ink-muted)]">{mail.fromEmail}</p>
              {trips.length > 1 ? (
                <select
                  value={tripPick[mail.id] ?? trips[0]?.id ?? ""}
                  onChange={(e) => setTripPick((current) => ({ ...current, [mail.id]: e.target.value }))}
                  className="min-h-[44px] w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 text-base"
                >
                  {trips.map((trip) => (
                    <option key={trip.id} value={trip.id}>
                      {trip.name}
                    </option>
                  ))}
                </select>
              ) : null}
              <div className="flex gap-2">
                <button
                  type="button"
                  className="min-h-[44px] flex-1 rounded-xl bg-[var(--tokyo)] text-sm font-bold text-white"
                  onClick={() => {
                    const tripId = tripPick[mail.id] || trips[0]?.id;
                    if (!tripId) {
                      setError("Join a trip before approving mail.");
                      return;
                    }
                    void apiJson("/api/inbound", {
                      method: "POST",
                      body: JSON.stringify({ approveId: mail.id, tripId }),
                    })
                      .then(() => load())
                      .catch((err: unknown) => setError(err instanceof Error ? err.message : "Could not approve that mail."));
                  }}
                >
                  Approve
                </button>
                <button
                  type="button"
                  className="min-h-[44px] flex-1 rounded-xl border border-[var(--border)] text-sm font-semibold"
                  onClick={() => {
                    void apiJson("/api/inbound", { method: "POST", body: JSON.stringify({ discardId: mail.id }) })
                      .then(() => load())
                      .catch((err: unknown) => setError(err instanceof Error ? err.message : "Could not discard that mail."));
                  }}
                >
                  Discard
                </button>
              </div>
            </li>
          ))}
        </ul>
      </section>
    </main>
  );
}

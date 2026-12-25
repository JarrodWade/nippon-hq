"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { RESEND_COOLDOWN_MS, resendSecondsLeft } from "@/lib/resend-cooldown";
import { parseTemperatureUnit, type TemperatureUnit } from "@/lib/temperature";
import { apiJson } from "./api";
import { BackButton } from "./BackButton";
import { MemberAvatar } from "./MemberAvatar";
import { prepareTripPhoto } from "./photo";
import { safeReturnPath } from "./profile-return";
import { NipponLogoBadge } from "./StationBadge";
import { setProfileTemperatureDefault } from "./temperature-unit";

type EmailRow = { id: string; email: string; verified: boolean };
type Pending = { id: string; subject: string; fromEmail: string; createdAt: string };
type Trip = { id: string; name: string };

function savedPhotoUrl(id: string, stamp: number): string {
  return `/api/profile-photos/${id}?t=${stamp}`;
}

export function ProfileView() {
  const [profileId, setProfileId] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [temperatureUnit, setTemperatureUnit] = useState<TemperatureUnit>("c");
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);
  const [pendingPhoto, setPendingPhoto] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [emails, setEmails] = useState<EmailRow[]>([]);
  const [pending, setPending] = useState<Pending[]>([]);
  const [trips, setTrips] = useState<Trip[]>([]);
  const [newEmail, setNewEmail] = useState("");
  const [tripPick, setTripPick] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [resentId, setResentId] = useState<string | null>(null);
  const [resendUntil, setResendUntil] = useState<Record<string, number>>({});
  const [resendBusyId, setResendBusyId] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const router = useRouter();
  const searchParams = useSearchParams();
  const returnPath = safeReturnPath(searchParams.get("return"));

  const load = async () => {
    const data = await apiJson<{
      profile: { id: string; name: string; hasPhoto: boolean; temperatureUnit?: unknown } | null;
      emails: EmailRow[];
      pendingMail: Pending[];
      trips: Trip[];
      grokEmail?: string;
    }>("/api/profile");
    setProfileId(data.profile?.id ?? null);
    setName(data.profile?.name ?? "");
    setTemperatureUnit(parseTemperatureUnit(data.profile?.temperatureUnit));
    setPhotoUrl(data.profile?.hasPhoto ? savedPhotoUrl(data.profile.id, Date.now()) : null);
    setEmails(data.emails);
    setPending(data.pendingMail);
    setTrips(data.trips);
    setNewEmail((current) => current || data.grokEmail || "");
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

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), 3200);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const saveName = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await apiJson("/api/profile", { method: "POST", body: JSON.stringify({ action: "finish", name }) });
      await load();
      setNotice("Name saved.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save that name.");
    } finally {
      setBusy(false);
    }
  };

  const choosePhoto = async (file: File | null) => {
    if (!file) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const prepared = await prepareTripPhoto(file);
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      setPendingPhoto(prepared);
      setPreviewUrl(URL.createObjectURL(prepared));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not read that photo.");
    } finally {
      setBusy(false);
    }
  };

  const savePhoto = async () => {
    if (!pendingPhoto) return;
    setBusy(true);
    setError(null);
    try {
      const form = new FormData();
      form.append("file", pendingPhoto, pendingPhoto.name);
      await apiJson("/api/profile/photo", { method: "POST", body: form });
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      setPendingPhoto(null);
      setPreviewUrl(null);
      await load();
      setNotice("Picture saved.");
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
      setNotice("Email address saved.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save that address.");
      await load().catch(() => undefined);
    } finally {
      setBusy(false);
    }
  };

  const shownPhoto = previewUrl || photoUrl;

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-lg flex-col px-4 pb-10 pt-[max(1.5rem,calc(var(--app-safe-top)+1rem))] text-[var(--ink)] safe-bottom">
      <div className="mb-3">
        {returnPath ? (
          <BackButton href={returnPath} label="Back" />
        ) : (
          <BackButton
            label="Back"
            onClick={() => {
              const referrer = document.referrer;
              if (referrer && new URL(referrer).origin === window.location.origin) {
                router.back();
                return;
              }
              router.push("/");
            }}
          />
        )}
      </div>
      <div className="mb-6 flex items-center gap-3">
        <NipponLogoBadge size={40} />
        <h1 className="text-xl font-extrabold">Profile</h1>
      </div>
      {error ? (
        <div role="alert" className="mb-4 rounded-xl border border-[var(--danger)]/30 bg-[var(--danger-bg)] px-3.5 py-2.5 text-sm text-[var(--danger)]">
          {error}
        </div>
      ) : null}
      {notice && !error ? (
        <div role="status" className="pointer-events-none fixed bottom-[calc(env(safe-area-inset-bottom)+1rem)] left-1/2 z-50 -translate-x-1/2 whitespace-nowrap rounded-full bg-[var(--ink)] px-4 py-3 text-sm font-semibold text-[var(--bg)] shadow-lg">
          {notice}
        </div>
      ) : null}

      <section className="mb-4 space-y-3 rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-4">
        <div className="flex items-center gap-3">
          {shownPhoto ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={shownPhoto} alt="" className="h-14 w-14 rounded-full object-cover" />
          ) : (
            <MemberAvatar id={profileId} name={name} size={56} />
          )}
          <form onSubmit={(e) => void saveName(e)} className="min-w-0 flex-1 space-y-2">
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              aria-label="Name"
              className="min-h-[48px] w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 text-base"
            />
            <button type="submit" disabled={busy} className="min-h-[44px] rounded-xl bg-[var(--tokyo)] px-4 text-sm font-bold text-white disabled:opacity-60">
              Save name
            </button>
          </form>
        </div>
        <label className="relative flex min-h-[48px] w-full cursor-pointer items-center justify-center rounded-xl border border-[var(--border)] text-sm font-bold">
          {photoUrl || previewUrl ? "Replace picture" : "Add picture"}
          <input
            type="file"
            accept="image/*"
            className="absolute inset-0 cursor-pointer opacity-0"
            onChange={(e) => {
              void choosePhoto(e.target.files?.[0] ?? null);
              e.target.value = "";
            }}
          />
        </label>
        {pendingPhoto ? (
          <button
            type="button"
            disabled={busy}
            onClick={() => void savePhoto()}
            className="min-h-[48px] w-full rounded-xl bg-[var(--tokyo)] text-sm font-bold text-white disabled:opacity-60"
          >
            Save picture
          </button>
        ) : null}
        {photoUrl && !pendingPhoto ? (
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
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            window.location.assign("/sign-out");
          }}
          className="min-h-[48px] w-full rounded-xl border border-[var(--border)] text-sm font-semibold disabled:opacity-60"
        >
          Sign out
        </button>
      </section>

      <section className="mb-4 space-y-3 rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-4">
        <p className="text-sm text-[var(--ink-muted)]">Default temperature for forecasts. The weather card can still switch units for this visit.</p>
        <div role="group" aria-label="Default temperature unit" className="inline-flex w-fit rounded-xl border border-[var(--border)] bg-[var(--bg)] p-1">
          {(["c", "f"] as const).map((unit) => (
            <button
              key={unit}
              type="button"
              disabled={busy}
              aria-pressed={temperatureUnit === unit}
              onClick={() => {
                if (unit === temperatureUnit) return;
                setBusy(true);
                setError(null);
                setNotice(null);
                void apiJson<{ profile: { temperatureUnit?: unknown } }>("/api/profile", {
                  method: "POST",
                  body: JSON.stringify({ action: "temperature", temperatureUnit: unit }),
                })
                  .then((data) => {
                    const next = parseTemperatureUnit(data.profile.temperatureUnit, unit);
                    setTemperatureUnit(next);
                    setProfileTemperatureDefault(next);
                    setNotice(`Default set to ${next === "f" ? "°F" : "°C"}.`);
                  })
                  .catch((err: unknown) => setError(err instanceof Error ? err.message : "Could not save that temperature unit."))
                  .finally(() => setBusy(false));
              }}
              className={`min-h-[36px] min-w-[48px] rounded-lg px-3 text-sm font-bold disabled:opacity-60 ${
                temperatureUnit === unit
                  ? "bg-[var(--tokyo)] text-white"
                  : "border border-[var(--border)]"
              }`}
            >
              °{unit.toUpperCase()}
            </button>
          ))}
        </div>
      </section>

      <section className="mb-4 space-y-3 rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-4">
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
                      .then((data) => { setEmails(data.emails); setNotice("Address removed."); })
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
            aria-label="Forwarding email"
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

"use client";

import { AiHealth } from "./AiHealth";
import { QualitySettings } from "./QualitySettings";
import { ProfileFriends } from "./Friends";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { RESEND_COOLDOWN_MS, resendSecondsLeft } from "@/lib/resend-cooldown";
import { parseTemperatureUnit, type TemperatureUnit } from "@/lib/temperature";
import { clearVault } from "../../public/vault.js";
import { apiJson } from "./api";
import { BackButton } from "./BackButton";
import {
  DarumaIcon,
  OmikujiIcon,
  SakuraIcon,
  SakuraPetal,
  ToriiIcon,
} from "./icons/JapanUIElements";
import { MemberAvatar } from "./MemberAvatar";
import { defaultTripIdForMail, type ApprovedMailNotice } from "./PendingMailSheet";
import { prepareTripPhoto } from "./photo";
import { safeReturnPath } from "./profile-return";
import { NipponLogoBadge } from "./StationBadge";
import { clearTemperatureOverride } from "./temperature-unit";
import { useThemeMode } from "./theme-mode";

type Usage = { used: number; limit: number };
type EmailRow = { id: string; email: string; verified: boolean };
type Pending = {
  id: string;
  subject: string;
  fromEmail: string;
  createdAt: string;
  suggestedTripId?: string | null;
  matchReason?: string | null;
};
type Trip = { id: string; name: string };
type DarumaEyes = 0 | 1 | 2;

type Fortune = {
  kanji: string;
  tier: string;
  tip: string;
};

const OMIKUJI_FORTUNES: Fortune[] = [
  { kanji: "大吉", tier: "Great Blessing", tip: "Clear skies over Mt. Fuji on your window side." },
  { kanji: "中吉", tier: "Good Luck", tip: "The hidden ramen counter down the alley has no line." },
  { kanji: "吉", tier: "Blessing", tip: "You catch the Shinkansen right as the chime starts." },
  { kanji: "小吉", tier: "Small Luck", tip: "Your favorite konbini onigiri is freshly restocked." },
  { kanji: "末吉", tier: "Future Luck", tip: "A surprise shrine stamp awaits off the main road." },
];

const DARUMA_STORAGE_KEY = "nippon-hq:daruma-eyes";

const PROFILE_PETALS = [
  { left: "6%", top: "110px", rotate: -18, delay: "0s" },
  { left: "92%", top: "86px", rotate: 32, delay: "-2.8s" },
  { left: "84%", top: "240px", rotate: -40, delay: "-5s" },
];

function savedPhotoUrl(id: string, stamp: number): string {
  return `/api/profile-photos/${id}?t=${stamp}`;
}

function SectionHeading({
  icon,
  children,
}: {
  icon: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <h2 className="mb-2 flex items-center gap-1.5 px-1 text-[11.5px] font-semibold uppercase tracking-[0.08em] text-[var(--ink-muted)]">
      <span className="text-[var(--tokyo)]">{icon}</span>
      <span>{children}</span>
    </h2>
  );
}

function CameraIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={className ?? "h-3.5 w-3.5"}
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" />
      <circle cx="12" cy="13" r="4" />
    </svg>
  );
}

function SignOutIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={className ?? "h-4 w-4"}
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
      <path d="m16 17 5-5-5-5M21 12H9" />
    </svg>
  );
}

export function ProfileView() {
  const [pilot, setPilot] = useState(false);
  const [usage, setUsage] = useState<Usage | null>(null);
  const [profileId, setProfileId] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [journeyWeather, setJourneyWeather] = useState(true);
  const [temperatureUnit, setTemperatureUnit] = useState<TemperatureUnit>("c");
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);
  const [pendingPhoto, setPendingPhoto] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [emails, setEmails] = useState<EmailRow[]>([]);
  const [pending, setPending] = useState<Pending[]>([]);
  const [trips, setTrips] = useState<Trip[]>([]);
  const [newEmail, setNewEmail] = useState("");
  const [tripPick, setTripPick] = useState<Record<string, string>>({});
  const [lastPickedTripId, setLastPickedTripId] = useState<string | null>(null);
  const [bulkTripId, setBulkTripId] = useState<string>("");
  const [approvedNotice, setApprovedNotice] = useState<ApprovedMailNotice | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [resentId, setResentId] = useState<string | null>(null);
  const [resendUntil, setResendUntil] = useState<Record<string, number>>({});
  const [resendBusyId, setResendBusyId] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [darumaEyes, setDarumaEyes] = useState<DarumaEyes>(1);
  const [darumaTapped, setDarumaTapped] = useState(false);
  const [fortune, setFortune] = useState<Fortune | null>(null);
  const { theme, setTheme } = useThemeMode();
  const router = useRouter();
  const searchParams = useSearchParams();
  const target = searchParams.get("section");
  useEffect(() => {
    if ((target !== "forwarding" && target !== "friends") || !profileId) return;
    const section = document.getElementById(target);
    section?.focus({ preventScroll: true });
    section?.scrollIntoView();
  }, [target, profileId]);
  const returnPath = safeReturnPath(searchParams.get("return"));

  useEffect(() => {
    try {
      const saved = localStorage.getItem(DARUMA_STORAGE_KEY);
      if (saved === "0" || saved === "1" || saved === "2") {
        setDarumaEyes(Number(saved) as DarumaEyes);
      }
    } catch {
      // ignore storage errors
    }
  }, []);

  const load = async () => {
    const data = await apiJson<{
      profile: { id: string; name: string; hasPhoto: boolean; journeyWeather?: boolean; temperatureUnit?: unknown } | null;
      aiHealth?: boolean;
      usage: Usage | null;
      emails: EmailRow[];
      pendingMail: Pending[];
      trips: Trip[];
      grokEmail?: string;
    }>("/api/profile");
    setProfileId(data.profile?.id ?? null);
    setPilot(data.aiHealth === true);
    setUsage(data.profile ? data.usage : null);
    setName(data.profile?.name ?? "");
    setJourneyWeather(data.profile?.journeyWeather ?? true);
    setTemperatureUnit(parseTemperatureUnit(data.profile?.temperatureUnit));
    setPhotoUrl(data.profile?.hasPhoto ? savedPhotoUrl(data.profile.id, Date.now()) : null);
    setEmails(data.emails);
    setPending(data.pendingMail);
    setTrips(data.trips);
    const suggested =
      data.pendingMail.find((m) => m.suggestedTripId && data.trips.some((t) => t.id === m.suggestedTripId))
        ?.suggestedTripId ??
      data.trips[0]?.id ??
      "";
    setBulkTripId((current) => (current && data.trips.some((t) => t.id === current) ? current : suggested));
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

  const cycleDaruma = () => {
    const next = ((darumaEyes + 1) % 3) as DarumaEyes;
    setDarumaEyes(next);
    setDarumaTapped(true);
    try {
      localStorage.setItem(DARUMA_STORAGE_KEY, String(next));
    } catch {
      // ignore storage errors
    }
    const messages: Record<DarumaEyes, string> = {
      0: "Daruma ready for a new Japan wish.",
      1: "Left eye painted — wish set! いってらっしゃい",
      2: "Both eyes painted — wish fulfilled! おめでとう!",
    };
    setError(null);
    setNotice(messages[next]);
  };

  const drawFortune = () => {
    const pick = OMIKUJI_FORTUNES[Math.floor(Math.random() * OMIKUJI_FORTUNES.length)]!;
    setFortune(pick);
    setError(null);
    setNotice(`${pick.kanji} • ${pick.tier}`);
  };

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
    setNotice("Saving picture…");
    let localPreview: string | null = null;
    try {
      const prepared = await prepareTripPhoto(file);
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      localPreview = URL.createObjectURL(prepared);
      setPendingPhoto(prepared);
      setPreviewUrl(localPreview);
      const form = new FormData();
      form.append("file", prepared, prepared.name);
      await apiJson("/api/profile/photo", { method: "POST", body: form });
      URL.revokeObjectURL(localPreview);
      setPendingPhoto(null);
      setPreviewUrl(null);
      await load();
      setNotice("Picture saved.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save that photo.");
      setNotice(null);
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
    <div className="relative flex min-h-dvh w-full flex-col overflow-x-clip bg-[var(--bg)] text-[var(--ink)]">
      {/* Subtle drifting sakura petals */}
      <div className="pointer-events-none fixed inset-0 overflow-hidden" aria-hidden="true">
        {PROFILE_PETALS.map((petal) => (
          <span
            key={petal.left + petal.top}
            className="petal-drift absolute opacity-40"
            style={{
              left: petal.left,
              top: petal.top,
              animationDelay: petal.delay,
              transform: `rotate(${petal.rotate}deg)`,
            }}
          >
            <SakuraPetal className="h-3.5 w-3.5" />
          </span>
        ))}
      </div>

      <header className="app-top-bar" style={{ paddingTop: "max(14px, var(--app-safe-top))" }}>
        <div
          className="mx-auto flex w-full max-w-lg items-center justify-between gap-3 py-3"
          style={{
            paddingLeft: "max(16px, env(safe-area-inset-left, 0px))",
            paddingRight: "max(16px, env(safe-area-inset-right, 0px))",
          }}
        >
          <div className="flex min-w-0 items-center gap-2.5">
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
            <NipponLogoBadge size={36} />
            <div className="min-w-0">
              <h1 className="truncate text-[20px] font-extrabold leading-tight tracking-tight text-[var(--ink)]">
                My Profile
              </h1>
              <p className="flex items-center gap-1 whitespace-nowrap text-[10.5px] font-medium uppercase tracking-[0.04em] text-[var(--ink-muted)]">
                <span>Traveler Pass • 旅券</span>
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={cycleDaruma}
            aria-label={`Daruma wish charm (${darumaEyes} of 2 eyes painted). Tap to make or fulfill a wish.`}
            title="Tap the Daruma to paint its eyes"
            className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-[var(--border)] bg-[var(--surface)] transition-transform active:scale-90"
          >
            <span key={darumaEyes} className={darumaTapped ? "inline-flex daruma-wish" : "inline-flex"}>
              <DarumaIcon size={28} eyes={darumaEyes} />
            </span>
          </button>
        </div>
      </header>

      <main
        className="relative z-10 mx-auto flex w-full max-w-lg flex-1 flex-col pt-2"
        style={{
          paddingLeft: "max(16px, env(safe-area-inset-left, 0px))",
          paddingRight: "max(16px, env(safe-area-inset-right, 0px))",
          paddingBottom: "max(2.5rem, calc(env(safe-area-inset-bottom, 0px) + 1.5rem))",
        }}
      >
        {error ? (
          <div
            role="alert"
            className="mb-4 rounded-2xl border border-[var(--danger)]/35 bg-[var(--danger-bg)] px-4 py-3 text-sm text-[var(--danger)]"
          >
            {error}
          </div>
        ) : null}

        {notice && !error ? (
          <div
            role="status"
            className="pointer-events-none fixed left-1/2 z-50 -translate-x-1/2 whitespace-nowrap rounded-full border border-[var(--border-strong)] bg-[var(--surface)]/95 px-4 py-2.5 text-[13.5px] font-semibold text-[var(--ink)] shadow-xl backdrop-blur-md"
            style={{ bottom: "max(18px, calc(env(safe-area-inset-bottom, 0px) + 12px))" }}
          >
            {notice}
          </div>
        ) : null}

        {/* Passport / Traveler Hero Card */}
        <section className="mb-6 overflow-hidden rounded-[22px] border border-[var(--border)] bg-[var(--surface)]">
          <div className="p-4">
            <div className="flex items-center gap-3.5">
              {/* Avatar with corner upload badge */}
              <div className="relative shrink-0">
                <label className="relative block cursor-pointer rounded-full ring-2 ring-[var(--tokyo)]/60">
                  {shownPhoto ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={shownPhoto} alt="" className="h-[68px] w-[68px] rounded-full object-cover" />
                  ) : (
                    <MemberAvatar id={profileId} name={name} size={68} />
                  )}
                  <span className="absolute -bottom-0.5 -right-0.5 inline-flex h-7 w-7 items-center justify-center rounded-full border-2 border-[var(--surface)] bg-[var(--tokyo)] text-white shadow-sm">
                    <CameraIcon className="h-3.5 w-3.5" />
                  </span>
                  <input
                    type="file"
                    accept="image/*"
                    aria-label={photoUrl || previewUrl ? "Replace picture" : "Add picture"}
                    className="absolute inset-0 cursor-pointer opacity-0"
                    onChange={(e) => {
                      void choosePhoto(e.target.files?.[0] ?? null);
                      e.target.value = "";
                    }}
                  />
                </label>
              </div>

              <form onSubmit={(e) => void saveName(e)} className="min-w-0 flex-1 space-y-2">
                <label className="block">
                  <span className="block text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--ink-muted)]">
                    Traveler name
                  </span>
                  <div className="mt-1 flex items-center gap-2">
                    <input
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      aria-label="Name"
                      className="apple-form-control min-h-[42px] min-w-0 flex-1 rounded-xl border border-[var(--border)] bg-[var(--surface-input)] px-3 text-[16px] font-semibold text-[var(--ink)] focus:border-[var(--tokyo)] focus:outline-none"
                    />
                    <button
                      type="submit"
                      disabled={busy}
                      className="min-h-[42px] shrink-0 rounded-xl bg-[var(--tokyo)] px-4 text-[14px] font-bold text-white active:scale-95 disabled:opacity-60"
                    >
                      Save
                    </button>
                  </div>
                </label>
              </form>
            </div>

            {pendingPhoto || photoUrl ? (
              <div className="mt-3 flex items-center gap-2">
                {pendingPhoto ? (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void savePhoto()}
                    className="min-h-[40px] flex-1 rounded-xl bg-[var(--tokyo)] text-[13.5px] font-bold text-white active:scale-[0.99] disabled:opacity-60"
                  >
                    Save new picture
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
                    className="min-h-[38px] rounded-xl border border-[var(--border)] px-3.5 text-[12.5px] font-semibold text-[var(--danger)] active:scale-95"
                  >
                    Remove picture
                  </button>
                ) : null}
              </div>
            ) : null}
          </div>

          <div className="flex items-center justify-between gap-2 border-t border-[var(--border)] bg-[var(--surface-input)]/60 px-4 py-2.5 text-[10.5px] font-medium uppercase tracking-[0.08em] text-[var(--ink-muted)]">
            <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
              <SakuraIcon className="h-3.5 w-3.5 shrink-0" />
              <span>Member Pass • 日本</span>
            </span>
            <span className="whitespace-nowrap text-[var(--ink-secondary)]">
              {darumaEyes === 0 ? "Make a wish" : darumaEyes === 1 ? "Wish active" : "Wish fulfilled"}
            </span>
          </div>
        </section>

        {profileId && <ProfileFriends key={profileId} expanded={target === "friends"} />}

        {usage && (
          <section aria-label="Your Grok usage" className="mb-6">
            <SectionHeading icon={<DarumaIcon size={15} eyes={2} />}>Your Grok usage</SectionHeading>
            <div className="rounded-[20px] border border-[var(--border)] bg-[var(--surface)] px-4 py-3">
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-[15px] font-semibold text-[var(--ink)]">Last 24 hours</span>
                <span className="text-sm font-bold tabular-nums text-[var(--ink)]">{usage.used} of {usage.limit} requests</span>
              </div>
              <div role="meter" aria-label="Grok requests" aria-valuemin={0} aria-valuemax={usage.limit} aria-valuenow={usage.used}
                className="mt-2 h-1.5 overflow-hidden rounded-full bg-[var(--border)]">
                <div className="h-full rounded-full bg-[var(--tokyo)]" style={{ width: `${Math.min(100, usage.used * 100 / usage.limit)}%` }} />
              </div>
              <p className="mt-2 text-[12.5px] leading-relaxed text-[var(--ink-muted)]">
                Only your requests across trips and imports count here. One reply can use several requests.
              </p>
              {pilot && <AiHealth key={profileId} />}
            </div>
          </section>
        )}

        {profileId && (
          <section aria-label="AI & privacy" className="mb-6">
            <SectionHeading icon={<SakuraIcon className="h-3.5 w-3.5" />}>AI &amp; privacy</SectionHeading>
            <QualitySettings key={profileId} owner={pilot} />
          </section>
        )}

        {/* Preferences + Daily Omikuji */}
        <section className="mb-6">
          <SectionHeading icon={<ToriiIcon className="h-3.5 w-3.5" />}>
            Preferences & Charm
          </SectionHeading>
          <div className="divide-y divide-[var(--border)] overflow-hidden rounded-[20px] border border-[var(--border)] bg-[var(--surface)]">
            <div className="flex min-h-[60px] items-center justify-between gap-3 px-4 py-3">
              <div className="min-w-0">
                <p className="text-[15px] font-semibold text-[var(--ink)]">Appearance</p>
                <p className="text-[12.5px] text-[var(--ink-muted)]">Light by default</p>
              </div>
              <div
                role="group"
                aria-label="Appearance theme"
                className="inline-flex shrink-0 rounded-[10px] border border-[var(--border)] bg-[var(--surface-input)] p-1"
              >
                {(["light", "dark"] as const).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    aria-pressed={theme === mode}
                    onClick={() => {
                      if (theme === mode) return;
                      setTheme(mode);
                      setError(null);
                      setNotice(mode === "light" ? "Light mode enabled." : "Dark mode enabled.");
                    }}
                    className={`min-h-11 min-w-[54px] rounded-[7px] px-2.5 text-[13px] font-bold transition-colors ${
                      theme === mode
                        ? "bg-[var(--tokyo)] text-black"
                        : "text-[var(--ink-muted)] hover:text-[var(--ink)]"
                    }`}
                  >
                    {mode === "dark" ? "Dark" : "Light"}
                  </button>
                ))}
              </div>
            </div>

            <p className="hidden px-4 py-3 text-[13px] leading-relaxed text-[var(--ink-secondary)] motion-reduce:block">
              Reduced motion is active. Animations are optional. If you’d like to see them and feel comfortable doing so, turn off Reduce Motion in iPhone Settings → Accessibility → Motion.
            </p>
            <button type="button" role="switch" aria-checked={journeyWeather}
              disabled={busy || !profileId}
              className="flex min-h-[60px] w-full items-center justify-between gap-3 px-4 py-3 text-left text-[15px] font-semibold disabled:opacity-60"
              onClick={async () => {
                setBusy(true);
                setError(null);
                setNotice(null);
                try {
                  const data = await apiJson<{ profile: { journeyWeather: boolean } }>("/api/profile", {
                    method: "POST", body: JSON.stringify({ action: "journeyWeather", journeyWeather: !journeyWeather }),
                  });
                  setJourneyWeather(data.profile.journeyWeather);
                } catch (err) {
                  setError(err instanceof Error ? err.message : "Could not save the weather setting.");
                } finally {
                  setBusy(false);
                }
              }}>
              Show weather in Journey
              <span aria-hidden="true" className={`flex h-7 w-12 shrink-0 items-center rounded-full p-1 ${journeyWeather ? "justify-end bg-[var(--tokyo)]" : "bg-[var(--ink-muted)]"}`}>
                <span className="size-5 rounded-full bg-white shadow" />
              </span>
            </button>
            <div className="flex min-h-[60px] items-center justify-between gap-3 px-4 py-3">
              <div className="min-w-0">
                <p className="text-[15px] font-semibold text-[var(--ink)]">Temperature</p>
                <p className="text-[12.5px] text-[var(--ink-muted)]">Forecast default</p>
              </div>
              <div
                role="group"
                aria-label="Default temperature unit"
                className="inline-flex shrink-0 rounded-[10px] border border-[var(--border)] bg-[var(--surface-input)] p-1"
              >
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
                          if (profileId) clearTemperatureOverride(profileId);
                          setNotice(`Default set to ${next === "f" ? "°F" : "°C"}.`);
                        })
                        .catch((err: unknown) => setError(err instanceof Error ? err.message : "Could not save that temperature unit."))
                        .finally(() => setBusy(false));
                    }}
                    className={`min-h-11 min-w-11 rounded-[7px] px-2.5 text-[13.5px] font-bold transition-colors disabled:opacity-60 ${
                      temperatureUnit === unit
                        ? "bg-[var(--tokyo)] text-white"
                        : "text-[var(--ink-muted)] hover:text-[var(--ink)]"
                    }`}
                  >
                    °{unit.toUpperCase()}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-col gap-2.5 px-4 py-3.5">
              <div className="flex items-center justify-between gap-3">
                <div className="flex min-w-0 items-center gap-2.5">
                  <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[var(--tokyo)]/15 text-[var(--tokyo)]">
                    <OmikujiIcon className="h-4 w-4" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-[15px] font-semibold text-[var(--ink)]">Omikuji • おみくじ</p>
                    <p className="text-[12.5px] text-[var(--ink-muted)]">Daily Japan fortune</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={drawFortune}
                  className="min-h-[34px] shrink-0 rounded-full border border-[var(--border-strong)] bg-[var(--surface-input)] px-3.5 text-[12.5px] font-semibold text-[var(--ink)] active:scale-95"
                >
                  {fortune ? "Draw again" : "Draw"}
                </button>
              </div>
              {fortune ? (
                <div className="flex items-center gap-3 rounded-xl border border-[var(--tokyo)]/25 bg-[var(--tokyo)]/10 px-3.5 py-2.5">
                  <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[var(--tokyo)] text-[14px] font-black text-white">
                    {fortune.kanji}
                  </span>
                  <div className="min-w-0">
                    <p className="text-[12px] font-bold uppercase tracking-[0.06em] text-[var(--tokyo)]">
                      {fortune.tier}
                    </p>
                    <p className="text-[13px] leading-snug text-[var(--ink)]">{fortune.tip}</p>
                  </div>
                </div>
              ) : null}
            </div>
          </div>
        </section>

        {/* Forwarding Emails */}
        <section id="forwarding" aria-label="Forwarding Emails" tabIndex={-1} className="mb-6"
          style={{ scrollMarginTop: "calc(6rem + var(--app-safe-top, 0px))" }}>
          <SectionHeading icon={<SakuraIcon className="h-3.5 w-3.5" />}>
            Forwarding Emails
          </SectionHeading>
          <div className="overflow-hidden rounded-[20px] border border-[var(--border)] bg-[var(--surface)]">
            <p className="border-b border-[var(--border)] px-4 py-3 text-[13px] leading-relaxed text-[var(--ink-muted)]">
              Confirm your address before forwarding. Unverified mail is skipped. Only you can review a booking until you share it with a trip.
            </p>
            {emails.length > 0 ? (
              <ul className="divide-y divide-[var(--border)]">
                {emails.map((row) => (
                  <li key={row.id} className="flex items-center justify-between gap-2 px-4 py-3">
                    <span className="min-w-0">
                      <span className="block truncate text-[14.5px] font-semibold text-[var(--ink)]">
                        {row.email}
                      </span>
                      <span className="mt-0.5 inline-flex items-center gap-1.5 text-[12px]">
                        <span
                          className={`inline-block h-1.5 w-1.5 rounded-full ${
                            row.verified ? "bg-[var(--success)]" : "bg-[var(--amber-ink)]"
                          }`}
                        />
                        <span className={row.verified ? "text-[var(--success)]" : "text-[var(--amber-ink)]"}>
                          {resentId === row.id
                            ? "Confirmation sent"
                            : row.verified
                              ? "Confirmed"
                              : "Pending confirmation"}
                        </span>
                      </span>
                    </span>
                    <span className="flex shrink-0 items-center gap-2">
                      {!row.verified ? (
                        <button
                          type="button"
                          disabled={resendBusyId === row.id || resendSecondsLeft(resendUntil[row.id] ?? 0, now) > 0}
                          className="min-h-[36px] rounded-lg border border-[var(--border-strong)] px-2.5 text-[12px] font-semibold text-[var(--ink-secondary)] disabled:opacity-50"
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
                            ? `${resendSecondsLeft(resendUntil[row.id] ?? 0, now)}s`
                            : "Resend"}
                        </button>
                      ) : null}
                      <button
                        type="button"
                        className="min-h-[36px] px-1.5 text-[12px] font-semibold text-[var(--danger)]"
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
            ) : null}
            <form
              onSubmit={(e) => void addEmail(e)}
              className="flex items-center gap-2 border-t border-[var(--border)] bg-[var(--surface-input)]/50 p-3"
            >
              <input
                value={newEmail}
                onChange={(e) => setNewEmail(e.target.value)}
                placeholder="Email you forward from"
                aria-label="Forwarding email"
                inputMode="email"
                autoComplete="email"
                className="apple-form-control min-h-[44px] min-w-0 flex-1 rounded-xl border border-[var(--border)] bg-[var(--surface-input)] px-3 text-[16px] text-[var(--ink)] placeholder:text-[var(--ink-muted)] focus:border-[var(--tokyo)] focus:outline-none"
              />
              <button
                type="submit"
                disabled={busy || !newEmail.trim()}
                className="min-h-[44px] shrink-0 rounded-xl bg-[var(--surface-elevated)] px-4 text-[13.5px] font-bold text-[var(--ink)] active:scale-95 disabled:opacity-45"
              >
                Add
              </button>
            </form>
          </div>
        </section>

        {/* Pending Mail */}
        <section className="mb-6">
          <SectionHeading icon={<DarumaIcon size={15} eyes={pending.length > 0 ? 1 : 2} />}>
            Waiting for Approval {pending.length > 0 ? `(${pending.length})` : ""}
          </SectionHeading>
          {approvedNotice ? (
            <div className="mb-3 rounded-[18px] border border-[var(--tokyo)]/35 bg-[var(--tokyo)]/10 p-3.5">
              <p className="text-[14px] font-semibold text-[var(--ink)]">
                Reading {approvedNotice.count} {approvedNotice.count === 1 ? "document" : "documents"} in the background…
              </p>
              <p className="mt-0.5 text-[12px] text-[var(--ink-muted)]">
                Review them on {approvedNotice.tripName} before anything is added to the itinerary.
              </p>
              <Link
                href={`/trips/${approvedNotice.tripId}`}
                className="mt-2.5 inline-flex min-h-[38px] items-center rounded-xl bg-[var(--tokyo)] px-3.5 text-[13px] font-bold text-white"
              >
                Open {approvedNotice.tripName} →
              </Link>
            </div>
          ) : null}
          <div className="overflow-hidden rounded-[20px] border border-[var(--border)] bg-[var(--surface)]">
            {pending.length > 1 && trips.length > 0 ? (
              <div className="space-y-2 border-b border-[var(--border)] bg-[var(--surface-input)]/45 p-4">
                <p className="text-[11.5px] font-semibold uppercase tracking-[0.06em] text-[var(--ink-muted)]">
                  Approve all ({pending.length})
                </p>
                {trips.length > 1 ? (
                  <select
                    aria-label="Trip for all waiting emails"
                    value={bulkTripId || trips[0]?.id || ""}
                    onChange={(e) => {
                      setBulkTripId(e.target.value);
                      setLastPickedTripId(e.target.value);
                    }}
                    className="apple-form-control min-h-[44px] w-full rounded-xl border border-[var(--border)] bg-[var(--surface-input)] px-3 text-[16px] text-[var(--ink)]"
                  >
                    {trips.map((trip) => (
                      <option key={trip.id} value={trip.id}>
                        {trip.name}
                      </option>
                    ))}
                  </select>
                ) : null}
                <button
                  type="button"
                  disabled={busy}
                  className="min-h-[44px] w-full rounded-xl bg-[var(--tokyo)] text-[14px] font-bold text-white active:scale-[0.99] disabled:opacity-50"
                  onClick={() => {
                    const targetTripId = bulkTripId || lastPickedTripId || trips[0]?.id;
                    if (!targetTripId) {
                      setError("Join a trip before approving mail.");
                      return;
                    }
                    setBusy(true);
                    setError(null);
                    void apiJson<{ tripId?: string; documentIds?: string[] }>("/api/inbound", {
                      method: "POST",
                      body: JSON.stringify({ approveIds: pending.map((m) => m.id), tripId: targetTripId }),
                    })
                      .then(async (res) => {
                        const finalTripId = res.tripId ?? targetTripId;
                        const tripName = trips.find((t) => t.id === finalTripId)?.name ?? "Trip";
                        setLastPickedTripId(finalTripId);
                        setApprovedNotice({
                          tripId: finalTripId,
                          tripName,
                          count: res.documentIds?.length ?? pending.length,
                        });
                        await load();
                      })
                      .catch((err: unknown) => setError(err instanceof Error ? err.message : "Could not approve those emails."))
                      .finally(() => setBusy(false));
                  }}
                >
                  Approve all ({pending.length}) to {trips.find((t) => t.id === (bulkTripId || trips[0]?.id))?.name ?? "Trip"}
                </button>
              </div>
            ) : null}
            {pending.length === 0 ? (
              <div className="flex flex-col items-center px-5 py-7 text-center">
                <DarumaIcon size={38} eyes={2} />
                <p className="mt-2.5 text-[14.5px] font-semibold text-[var(--ink)]">All caught up • 準備万端</p>
                <p className="mt-1 text-[12.5px] text-[var(--ink-muted)]">
                  Forwarded bookings wait here until approved.
                </p>
              </div>
            ) : (
              <ul className="divide-y divide-[var(--border)]">
                {pending.map((mail) => {
                  const selectedTripId =
                    tripPick[mail.id] ??
                    defaultTripIdForMail(mail, trips, { lastPickedTripId });
                  const suggestedTripName = mail.suggestedTripId
                    ? trips.find((t) => t.id === mail.suggestedTripId)?.name ?? null
                    : null;
                  return (
                    <li key={mail.id} className="space-y-2.5 p-4">
                      <div>
                        <p className="text-[15px] font-semibold text-[var(--ink)]">{mail.subject}</p>
                        <p className="text-[12.5px] text-[var(--ink-muted)]">{mail.fromEmail}</p>
                        {suggestedTripName && mail.matchReason ? (
                          <p className="mt-1 inline-flex items-center rounded-full bg-[var(--tokyo)]/15 px-2 py-0.5 text-[11px] font-semibold text-[var(--tokyo)]">
                            Suggested: {suggestedTripName} · {mail.matchReason}
                          </p>
                        ) : null}
                      </div>
                      {trips.length > 1 ? (
                        <select
                          value={selectedTripId}
                          onChange={(e) => {
                            setTripPick((current) => ({ ...current, [mail.id]: e.target.value }));
                            setLastPickedTripId(e.target.value);
                          }}
                          className="apple-form-control min-h-[44px] w-full rounded-xl border border-[var(--border)] bg-[var(--surface-input)] px-3 text-[16px] text-[var(--ink)]"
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
                          disabled={busy}
                          className="min-h-[44px] flex-1 rounded-xl bg-[var(--tokyo)] text-[14px] font-bold text-white active:scale-[0.99] disabled:opacity-50"
                          onClick={() => {
                            const tripId = selectedTripId || trips[0]?.id;
                            if (!tripId) {
                              setError("Join a trip before approving mail.");
                              return;
                            }
                            setBusy(true);
                            setError(null);
                            void apiJson<{ tripId?: string; documentIds?: string[] }>("/api/inbound", {
                              method: "POST",
                              body: JSON.stringify({ approveId: mail.id, tripId }),
                            })
                              .then(async (res) => {
                                const finalTripId = res.tripId ?? tripId;
                                const tripName = trips.find((t) => t.id === finalTripId)?.name ?? "Trip";
                                const addedCount = res.documentIds?.length ?? 1;
                                setLastPickedTripId(finalTripId);
                                setApprovedNotice((prev) =>
                                  prev && prev.tripId === finalTripId
                                    ? { ...prev, count: prev.count + addedCount }
                                    : { tripId: finalTripId, tripName, count: addedCount },
                                );
                                await load();
                              })
                              .catch((err: unknown) => setError(err instanceof Error ? err.message : "Could not approve that mail."))
                              .finally(() => setBusy(false));
                          }}
                        >
                          Approve
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          className="min-h-[44px] flex-1 rounded-xl border border-[var(--border-strong)] text-[14px] font-semibold text-[var(--ink-secondary)] active:scale-[0.99] disabled:opacity-50"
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
                  );
                })}
              </ul>
            )}
          </div>
        </section>

        {/* Account */}
        <section>
          <div className="overflow-hidden rounded-[20px] border border-[var(--border)] bg-[var(--surface)]">
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                void clearVault().catch(() => {}).then(() => window.location.assign("/sign-out"));
              }}
              className="flex min-h-[52px] w-full items-center justify-between px-4 text-left text-[15px] font-semibold text-[var(--danger)] active:bg-[var(--surface-elevated)] disabled:opacity-60"
            >
              <span>Sign out</span>
              <SignOutIcon className="h-4 w-4" />
            </button>
          </div>
        </section>
      </main>
    </div>
  );
}

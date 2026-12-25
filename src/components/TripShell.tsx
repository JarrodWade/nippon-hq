"use client";

import Link from "next/link";
import { useParams, usePathname } from "next/navigation";
import { useEffect, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import type { Member, Trip } from "@/lib/contract";
import { apiJson } from "./api";
import { monthLabel } from "./city-theme";
import { FormActions, FormGroup, FormInput, FormRow, FormSelect, iosField } from "./FormBits";
import { HistorySheet } from "./HistorySheet";
import { JapanStationBadge } from "./icons/JapanUIElements";
import { MemberAvatar } from "./MemberAvatar";
import { ModalSheet, NipponLogoBadge } from "./StationBadge";
import { TrainIcon } from "./TripIcons";
import { useTrip } from "./TripProvider";

function navTabs(tripId: string) {
  const base = `/trips/${tripId}`;
  return [
    {
      href: base,
      label: "Trip",
      match: (p: string) =>
        p === base ||
        p === `${base}/` ||
        p.startsWith(`${base}/flights`) ||
        p.startsWith(`${base}/stays`) ||
        p.startsWith(`${base}/trains`),
    },
    { href: `${base}/chat`, label: "Chat", match: (p: string) => p.startsWith(`${base}/chat`) },
    { href: `${base}/expenses`, label: "Expenses", match: (p: string) => p.startsWith(`${base}/expenses`) },
  ] as const;
}

const HEADER_PETALS = [
  { left: "22%", top: "6%", tilt: 28, delay: "0s" },
  { left: "42%", top: "78%", tilt: -42, delay: "-3s" },
  { left: "61%", top: "8%", tilt: 64, delay: "-6s" },
  { left: "78%", top: "62%", tilt: -18, delay: "-4.5s" },
];

function HeaderPetals() {
  return (
    <div className="pointer-events-none absolute inset-0" aria-hidden="true">
      {HEADER_PETALS.map((petal) => (
        <span
          key={petal.left}
          className="petal-drift absolute"
          style={{ left: petal.left, top: petal.top, animationDelay: petal.delay }}
        >
          <img
            src="/images/icon-petal.png"
            alt=""
            className="w-3.5 h-3.5 mix-blend-lighten opacity-30 pointer-events-none select-none"
            style={{ transform: `rotate(${petal.tilt}deg)` }}
          />
        </span>
      ))}
    </div>
  );
}

const A2HS_STORAGE_KEY = "nippon-hq:a2hs-dismissed";

const MONTHS = [
  { value: "", label: "Not set" },
  { value: "1", label: "January" },
  { value: "2", label: "February" },
  { value: "3", label: "March" },
  { value: "4", label: "April" },
  { value: "5", label: "May" },
  { value: "6", label: "June" },
  { value: "7", label: "July" },
  { value: "8", label: "August" },
  { value: "9", label: "September" },
  { value: "10", label: "October" },
  { value: "11", label: "November" },
  { value: "12", label: "December" },
];

export function SafariHomeScreenHint() {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    try {
      if (localStorage.getItem(A2HS_STORAGE_KEY) === "1") return;
    } catch {
      // ignore storage errors
    }
    const ua = navigator.userAgent;
    const isSafari =
      /Safari/i.test(ua) &&
      !/Chrome|CriOS|FxiOS|EdgiOS|Edg|OPR|Android/i.test(ua);
    const isStandalone =
      window.matchMedia("(display-mode: standalone)").matches ||
      Boolean((navigator as Navigator & { standalone?: boolean }).standalone);
    if (isSafari && !isStandalone) {
      setVisible(true);
    }
  }, []);

  if (!visible) return null;

  const dismiss = () => {
    setVisible(false);
    try {
      localStorage.setItem(A2HS_STORAGE_KEY, "1");
    } catch {
      // ignore storage errors
    }
  };

  return (
    <div className="mb-3 flex items-start justify-between gap-3 rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2.5 text-sm">
      <div className="min-w-0 pt-0.5">
        <p className="font-semibold text-[var(--ink)]">Add to Home Screen</p>
        <p className="mt-0.5 text-xs leading-relaxed text-[var(--ink-muted)]">
          In Safari, tap Share then Add to Home Screen. Home Screen apps don&apos;t share Safari cookies, so you&apos;ll unlock once more there.
        </p>
      </div>
      <button
        type="button"
        onClick={dismiss}
        aria-label="Dismiss Home Screen hint"
        className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-[var(--ink-muted)] hover:bg-[var(--bg)] active:scale-95"
      >
        <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
          <path d="M6 6l12 12M18 6L6 18" />
        </svg>
      </button>
    </div>
  );
}

function NamePickerModal() {
  const { bootstrap, namePickerOpen, setNamePickerOpen, showToast } = useTrip();
  const params = useParams<{ tripId: string }>();
  const tripId = params.tripId;
  const [locking, setLocking] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [role, setRole] = useState<"owner" | "member" | null>(null);
  const [inviteUrl, setInviteUrl] = useState<string | null>(null);
  const [resetUrl, setResetUrl] = useState<string | null>(null);
  const [invites, setInvites] = useState<{ id: string; expiresAt: string; revoked: boolean }[]>([]);
  const [members, setMembers] = useState<(Member & { role: "owner" | "member" })[]>([]);

  const me = bootstrap?.me ?? null;

  useEffect(() => {
    if (!namePickerOpen || !tripId) return;
    void apiJson<{ members: (Member & { role: "owner" | "member" })[]; role: "owner" | "member" }>(`/api/trips/${tripId}`)
      .then((data) => {
        setMembers(data.members);
        setRole(data.role);
        if (data.role === "owner") {
          return apiJson<{ invites: { id: string; expiresAt: string; revoked: boolean }[] }>(`/api/trips/${tripId}/invites`);
        }
        return null;
      })
      .then((data) => {
        if (data) setInvites(data.invites);
      })
      .catch((error) => setErr(error instanceof Error ? error.message : "Could not load people."));
  }, [namePickerOpen, tripId]);

  const handleLock = async () => {
    setLocking(true);
    setErr(null);
    try {
      await apiJson<{ ok: boolean }>("/api/lock", { method: "POST" });
      window.location.assign("/unlock");
    } catch (error) {
      setErr(error instanceof Error ? error.message : "Could not sign out.");
      setLocking(false);
    }
  };

  const makeInvite = async () => {
    setErr(null);
    try {
      const created = await apiJson<{ url: string }>(`/api/trips/${tripId}/invites`, { method: "POST" });
      setInviteUrl(created.url);
      const data = await apiJson<{ invites: { id: string; expiresAt: string; revoked: boolean }[] }>(`/api/trips/${tripId}/invites`);
      setInvites(data.invites);
      showToast("Invite link ready");
    } catch (error) {
      setErr(error instanceof Error ? error.message : "Could not create an invite.");
    }
  };

  const revoke = async (inviteId: string) => {
    setErr(null);
    try {
      await apiJson(`/api/trips/${tripId}/invites`, { method: "DELETE", body: JSON.stringify({ inviteId }) });
      setInvites((prev) => prev.map((invite) => (invite.id === inviteId ? { ...invite, revoked: true } : invite)));
    } catch (error) {
      setErr(error instanceof Error ? error.message : "Could not revoke that invite.");
    }
  };

  const resetPin = async (userId: string) => {
    setErr(null);
    try {
      const created = await apiJson<{ url: string }>(`/api/trips/${tripId}/invites`, {
        method: "PUT",
        body: JSON.stringify({ userId }),
      });
      setResetUrl(created.url);
      showToast("PIN reset link ready");
    } catch (error) {
      setErr(error instanceof Error ? error.message : "Could not make a PIN reset link.");
    }
  };

  const removeMember = async (userId: string, name: string) => {
    setErr(null);
    try {
      await apiJson(`/api/trips/${tripId}`, { method: "DELETE", body: JSON.stringify({ userId }) });
      setMembers((prev) => prev.filter((member) => member.id !== userId));
      showToast(`Removed ${name}`);
    } catch (error) {
      setErr(error instanceof Error ? error.message : "Could not remove that person.");
    }
  };

  return (
    <ModalSheet
      open={namePickerOpen}
      title={me ? me.name : "Account"}
      onClose={() => setNamePickerOpen(false)}
      dismissible
    >
      {err ? (
        <div
          role="alert"
          className="mb-4 rounded-xl border border-[var(--danger)]/30 bg-[var(--danger-bg)] px-3.5 py-2.5 text-sm text-[var(--danger)]"
        >
          {err}
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-2.5">
        {members.map((member) => (
          <div
            key={member.id}
            className="flex min-h-[52px] w-full items-center justify-between rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-4 py-3"
          >
            <span className="flex min-w-0 items-center gap-3">
              <MemberAvatar name={member.name} size={32} />
              <span className="min-w-0">
                <span className="block truncate text-base font-semibold">{member.name}</span>
                <span className="block text-xs font-semibold uppercase tracking-wider text-[var(--ink-muted)]">{member.role}</span>
              </span>
            </span>
            {role === "owner" && member.id !== me?.id ? (
              <span className="flex shrink-0 gap-2">
                <button
                  type="button"
                  onClick={() => void resetPin(member.id)}
                  className="min-h-[44px] rounded-full border border-[var(--border)] px-3 text-xs font-semibold"
                >
                  Reset PIN
                </button>
                <button
                  type="button"
                  onClick={() => void removeMember(member.id, member.name)}
                  className="min-h-[44px] rounded-full border border-[var(--border)] px-3 text-xs font-semibold text-[var(--danger)]"
                >
                  Remove
                </button>
              </span>
            ) : null}
          </div>
        ))}
      </div>

      {role === "owner" ? (
        <div className="mt-5 space-y-3 border-t border-[var(--border)] pt-4">
          <button
            type="button"
            onClick={() => void makeInvite()}
            className="min-h-[48px] w-full rounded-xl bg-[var(--tokyo)] px-4 text-sm font-bold text-white"
          >
            Create invite link
          </button>
          {inviteUrl ? (
            <p className="break-all rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-xs">{inviteUrl}</p>
          ) : null}
          {resetUrl ? (
            <p className="break-all rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-xs">{resetUrl}</p>
          ) : null}
          {invites.filter((invite) => !invite.revoked).map((invite) => (
            <button
              key={invite.id}
              type="button"
              onClick={() => void revoke(invite.id)}
              className="min-h-[44px] w-full rounded-xl border border-[var(--border)] text-sm font-semibold"
            >
              Revoke invite
            </button>
          ))}
        </div>
      ) : null}

      <div className="mt-5 grid gap-2 border-t border-[var(--border)] pt-4">
        <a href="/" className="inline-flex min-h-[44px] items-center justify-center rounded-xl border border-[var(--border)] text-sm font-semibold">
          All trips
        </a>
        <button
          type="button"
          onClick={() => void handleLock()}
          disabled={locking}
          className="min-h-[44px] w-full rounded-xl border border-[var(--border)] text-sm font-semibold text-[var(--danger)] active:scale-[0.98]"
        >
          {locking ? "Signing out..." : "Sign out"}
        </button>
      </div>
    </ModalSheet>
  );
}

function TripMenuSheet() {
  const { tripMenuOpen, setTripMenuOpen, setTripEditorOpen, setHistoryOpen } = useTrip();
  const tripId = useParams<{ tripId: string }>().tripId;
  return (
    <ModalSheet open={tripMenuOpen} title="Trip" onClose={() => setTripMenuOpen(false)}>
      <div className="grid gap-2">
        <a
          href="/"
          className="min-h-[48px] rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-4 text-left text-sm font-semibold leading-[48px] text-[var(--ink)]"
        >
          All trips
        </a>
        <button
          type="button"
          onClick={() => {
            setTripMenuOpen(false);
            setTripEditorOpen(true);
          }}
          className="min-h-[48px] rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-4 text-left text-sm font-semibold text-[var(--ink)]"
        >
          Edit trip
        </button>
        <button
          type="button"
          onClick={() => {
            setTripMenuOpen(false);
            setHistoryOpen(true);
          }}
          className="min-h-[48px] rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-4 text-left text-sm font-semibold text-[var(--ink)]"
        >
          History
        </button>
        <a
          href={`/api/export?trip=${encodeURIComponent(tripId ?? "")}`}
          className="inline-flex min-h-[48px] items-center rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-4 text-sm font-semibold text-[var(--ink)]"
        >
          Download a copy
        </a>
      </div>
    </ModalSheet>
  );
}

function TripEditorModal() {
  const { bootstrap, tripEditorOpen, setTripEditorOpen, setTripLocal, toastUndo, requireMember } = useTrip();
  const trip = bootstrap?.trip;
  const [name, setName] = useState("");
  const [windowNote, setWindowNote] = useState("");
  const [month, setMonth] = useState("");
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const openedRef = useRef(false);

  useEffect(() => {
    if (tripEditorOpen && trip && !openedRef.current) {
      openedRef.current = true;
      setName(trip.name);
      setWindowNote(trip.windowNote);
      setMonth(trip.month ? String(trip.month) : "");
      setErr(null);
    }
    if (!tripEditorOpen) openedRef.current = false;
  }, [tripEditorOpen, trip]);

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    if (!requireMember()) return;
    const trimmedName = name.trim();
    if (!trimmedName) {
      setErr("Trip name is required.");
      return;
    }
    setSaving(true);
    setErr(null);
    try {
      const res = await apiJson<{ trip: Trip; changeId: number | null }>("/api/trip", {
        method: "PATCH",
        body: JSON.stringify({
          name: trimmedName,
          windowNote: windowNote.trim(),
          month: month ? Number(month) : null,
        }),
      });
      setTripLocal(res.trip);
      setTripEditorOpen(false);
      toastUndo("Trip updated", res.changeId);
    } catch (error) {
      setErr(error instanceof Error ? error.message : "Could not save trip details.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <ModalSheet
      open={tripEditorOpen}
      title="Trip details"
      icon={<NipponLogoBadge size={28} />}
      onClose={() => setTripEditorOpen(false)}
    >
      <form onSubmit={(e) => void handleSave(e)} className="space-y-4">
        {err ? (
          <div
            role="alert"
            className="rounded-xl border border-[var(--danger)]/30 bg-[var(--danger-bg)] px-3.5 py-2.5 text-sm text-[var(--danger)]"
          >
            {err}
          </div>
        ) : null}

        <FormGroup title="Trip" icon={<TrainIcon className="h-3.5 w-3.5" />}>
          <FormRow label="Name" htmlFor="trip-name">
            <FormInput id="trip-name" {...iosField.words} required value={name} onChange={(e) => setName(e.target.value)} />
          </FormRow>
          <FormRow label="Note" htmlFor="trip-window">
            <FormInput
              id="trip-window"
              {...iosField.sentences}
              type="text"
              value={windowNote}
              onChange={(e) => setWindowNote(e.target.value)}
            />
          </FormRow>
          <FormRow label="Month" htmlFor="trip-month">
            <FormSelect id="trip-month" value={month} onChange={(e) => setMonth(e.target.value)}>
              {MONTHS.map((m) => (
                <option key={m.value || "none"} value={m.value}>
                  {m.label}
                </option>
              ))}
            </FormSelect>
          </FormRow>
        </FormGroup>

        <FormActions saving={saving} />
      </form>
    </ModalSheet>
  );
}

export function TripShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const tripId = useParams<{ tripId: string }>().tripId;
  const tabs = navTabs(tripId);
  const {
    bootstrap,
    expenses,
    setNamePickerOpen,
    setTripMenuOpen,
    toast,
    dismissToast,
  } = useTrip();

  const trip = bootstrap?.trip;
  const me = bootstrap?.me;
  const pendingDrafts = expenses.filter((e) => e.status === "draft" || e.status === "failed").length;
  const month = monthLabel(trip?.month ?? null);
  const subtitle = [trip?.windowNote, month].filter(Boolean).join(" · ") || "Japan trip";
  const headerRef = useRef<HTMLElement | null>(null);
  const toastRef = useRef<HTMLDivElement | null>(null);

  useLayoutEffect(() => {
    const root = document.documentElement;
    const apply = () => {
      const headerH = headerRef.current?.getBoundingClientRect().height ?? 0;
      const dockH = document.getElementById("date-strip-dock")?.getBoundingClientRect().height ?? 0;
      const toastH = toast ? (toastRef.current?.getBoundingClientRect().height ?? 0) : 0;
      // The docked chips sit inside the header. Keep --app-header-h as the title and tabs only.
      root.style.setProperty("--app-header-h", `${Math.max(0, headerH - dockH)}px`);
      root.style.setProperty("--app-chrome-h", `${headerH}px`);
      root.style.setProperty("--app-toast-h", `${toastH}px`);
    };
    apply();
    const observer = new ResizeObserver(apply);
    if (headerRef.current) observer.observe(headerRef.current);
    if (toastRef.current) observer.observe(toastRef.current);
    const dock = document.getElementById("date-strip-dock");
    if (dock) observer.observe(dock);
    return () => {
      observer.disconnect();
      root.style.setProperty("--app-toast-h", "0px");
    };
  }, [toast]);

  return (
    <div className="flex min-h-dvh flex-col bg-[#000000] text-[var(--ink)]">
      <header
        ref={headerRef}
        className="app-top-bar shrink-0 border-b border-white/[0.08] bg-[#000000]"
      >
        <div className="mx-auto max-w-lg safe-x">
          <div className="relative flex h-14 items-center justify-between gap-2">
            <HeaderPetals />
            <button
              type="button"
              onClick={() => setTripMenuOpen(true)}
              className="relative flex min-h-[44px] min-w-0 items-center gap-2.5 text-left active:opacity-80"
              aria-label="Trip menu"
            >
              <span className="inline-flex shrink-0" aria-hidden="true">
                <JapanStationBadge code="NV" number="03" color="#E60012" />
              </span>
              <div className="min-w-0">
                <div className="flex items-center">
                  <span className="truncate text-base font-extrabold tracking-tight text-[var(--ink)]">
                    {trip?.name ?? "Nippon HQ"}
                  </span>
                  <img src="/images/icon-sakura.png" alt="Sakura" className="w-4 h-4 inline-block ml-1.5 -mt-0.5 object-contain mix-blend-lighten opacity-80 select-none pointer-events-none" />
                </div>
                <p className="truncate text-xs tabular-nums text-[var(--ink-muted)]">{subtitle}</p>
              </div>
            </button>

            <button
              type="button"
              onClick={() => setNamePickerOpen(true)}
              className="relative inline-flex min-h-[44px] max-w-[140px] shrink-0 items-center gap-1.5 rounded-full border border-white/[0.08] bg-[#1C1C1E] px-3 text-sm font-semibold text-[var(--ink)] active:scale-95"
              aria-label="Account, invites, or sign out"
            >
              <MemberAvatar name={me?.name} size={22} />
              <span className="truncate">{me ? me.name : "Account"}</span>
            </button>
          </div>

          <nav aria-label="Primary" className="mb-2 grid grid-cols-3 gap-1 rounded-xl border border-white/[0.08] bg-[#1C1C1E] p-1">
            {tabs.map((tab) => {
              const active = tab.match(pathname);
              const showBadge = tab.href.endsWith("/expenses") && pendingDrafts > 0;
              return (
                <Link
                  key={tab.href}
                  href={tab.href}
                  aria-current={active ? "page" : undefined}
                  className={`flex min-h-[44px] items-center justify-center gap-1 rounded-lg px-2 text-sm font-semibold tracking-tight transition-colors ${
                    active
                      ? "bg-[#2C2C2E] text-white shadow-sm"
                      : "text-[var(--ink-muted)] hover:text-white"
                  }`}
                >
                  <span>{tab.label}</span>
                  {showBadge ? (
                    <span className="inline-flex h-5 min-w-[20px] items-center justify-center rounded-full bg-[var(--tokyo)] px-1.5 text-[11px] font-bold tabular-nums text-white">
                      {pendingDrafts}
                    </span>
                  ) : null}
                </Link>
              );
            })}
          </nav>
          <div id="date-strip-dock" />
        </div>
      </header>

      {toast ? (
        <div
          ref={toastRef}
          role="status"
          aria-live="polite"
          className="sticky z-40 shrink-0 border-b border-[var(--border)] bg-[var(--bg)]"
          style={{ top: "var(--app-chrome-h)" }}
        >
          <div className="mx-auto max-w-lg safe-x py-2">
            <div
              className={`flex items-center justify-between gap-3 rounded-2xl border px-4 py-2 text-sm font-medium ${
                toast.tone === "error"
                  ? "border-[var(--danger)]/40 bg-[var(--danger-bg)] text-[var(--danger)]"
                  : "border-[var(--border)] bg-[var(--ink)] text-[var(--bg)]"
              }`}
            >
              <span className="min-w-0 flex-1 break-words">{toast.message}</span>
              {toast.action ? (
                <button
                  type="button"
                  onClick={() => {
                    const fn = toast.action?.onAction;
                    dismissToast();
                    if (fn) void fn();
                  }}
                  className="min-h-[44px] shrink-0 rounded-lg bg-[var(--tokyo)] px-3 text-xs font-bold text-white"
                >
                  {toast.action.label}
                </button>
              ) : null}
              <button
                type="button"
                onClick={dismissToast}
                aria-label="Dismiss notification"
                className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full opacity-75 hover:opacity-100"
              >
                ×
              </button>
            </div>
          </div>
        </div>
      ) : null}

      <div id="app-scroll" className="flex-1">
        <div className="mx-auto flex min-h-full w-full max-w-lg flex-col">
          {children}
        </div>
      </div>

      <NamePickerModal />
      <TripMenuSheet />
      <TripEditorModal />
      <HistorySheet />
    </div>
  );
}

"use client";

import { CityEditor, type CityEditorState } from "./CityEditor";
import { CityPhoto } from "./CityPhoto";
import { DepartureReminders } from "./DepartureReminders";
import { InviteFriends } from "./Friends";
import { guideHref } from "../../public/field-guide.js";
import { DestinationFields } from "./DestinationFields";
import { destination } from "@/lib/destination";

import { displayTrip } from "@/lib/journey-range";

import { DateRangeField } from "./DateRangeField";

import Link from "next/link";
import { useParams, usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import type { Member, Trip } from "@/lib/contract";
import { useJourneyClock } from "./useJourneyClock";
import type { TripCardSummary } from "@/lib/trips";
import { apiJson } from "./api";
import { partitionTripsForChatSwitcher, switchTripHref } from "./chat-switcher";
import { cityPickerLabel, deriveTripDateRange, formatDateRange, formatWhen, getCityTheme, monthLabel, tripDateLabel } from "./city-theme";
import { FormActions, FormGroup, FormInput, FormRow, iosField } from "./FormBits";
import { HistorySheet } from "./HistorySheet";
import { SakuraPetal } from "./icons/JapanUIElements";
import { MemberAvatar } from "./MemberAvatar";
import { currentAppPath, profileHref } from "./profile-return";
import { ModalSheet, NipponLogoBadge, SafeLinkedText } from "./StationBadge";
import { CalendarIcon, ChatIcon, ReceiptIcon, TrainIcon } from "./TripIcons";
import { useTrip } from "./TripProvider";
import { TripPreferences } from "./TripPreferences";

function navTabs(tripId: string) {
  const base = `/trips/${tripId}`;
  return [
    {
      href: base,
      label: "Trip",
      icon: CalendarIcon,
      match: (p: string) =>
        p === base ||
        p === `${base}/` ||
        p.startsWith(`${base}/flights`) ||
        p.startsWith(`${base}/stays`) ||
        p.startsWith(`${base}/trains`) ||
        p.startsWith(`${base}/wallet`) ||
        p.startsWith(`${base}/entry`),
    },
    { href: `${base}/chat`, label: "Chat", icon: ChatIcon, match: (p: string) => p.startsWith(`${base}/chat`) },
    { href: `${base}/expenses`, label: "Expenses", icon: ReceiptIcon, match: (p: string) => p.startsWith(`${base}/expenses`) },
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
          <span className="block" style={{ transform: `rotate(${petal.tilt}deg)` }}>
            <SakuraPetal className="pointer-events-none h-3.5 w-3.5 select-none opacity-85" />
          </span>
        </span>
      ))}
    </div>
  );
}

const A2HS_STORAGE_KEY = "nippon-hq:a2hs-dismissed";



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
          Tap Share → Add to Home Screen for the full-screen app. Sign in once more there.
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
  const [err, setErr] = useState<string | null>(null);
  const [role, setRole] = useState<"owner" | "member" | null>(null);
  const [inviteUrl, setInviteUrl] = useState<string | null>(null);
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

  const removeMember = async (userId: string, name: string) => {
    if (!window.confirm(`Remove ${name} from this trip? Existing invite links will stop working for everyone.`)) return;
    setErr(null);
    try {
      await apiJson(`/api/trips/${tripId}`, { method: "DELETE", body: JSON.stringify({ userId }) });
      setMembers((prev) => prev.filter((member) => member.id !== userId));
      setInvites([]);
      setInviteUrl(null);
      showToast(`Removed ${name} and expired existing links`);
    } catch (error) {
      setErr(error instanceof Error ? error.message : "Could not remove that person.");
    }
  };

  return (
    <ModalSheet
      open={namePickerOpen}
      title="Trip members"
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
              <MemberAvatar id={member.id} name={member.name} photoUrl={member.photoUrl} size={32} />
              <span className="min-w-0">
                <span className="block truncate text-base font-semibold">{member.name}</span>
                <span className="block text-xs font-semibold uppercase tracking-wider text-[var(--ink-muted)]">{member.role}</span>
              </span>
            </span>
            {role === "owner" && member.id !== me?.id ? (
              <button
                type="button"
                onClick={() => void removeMember(member.id, member.name)}
                className="min-h-[44px] rounded-full border border-[var(--border)] px-3 text-xs font-semibold text-[var(--danger)]"
              >
                Remove
              </button>
            ) : null}
          </div>
        ))}
      </div>

      {role === "owner" ? (
        <div className="mt-5 space-y-3 border-t border-[var(--border)] pt-4">
          {namePickerOpen && <InviteFriends key={tripId + ":" + me?.id + ":" + members.length} trip={tripId} />}
          <button
            type="button"
            onClick={() => void makeInvite()}
            className="min-h-[48px] w-full rounded-xl bg-[var(--tokyo)] px-4 text-sm font-bold text-white"
          >
            Create invite link
          </button>
          {inviteUrl ? (
            <div className="flex items-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 py-2">
              <p className="min-w-0 flex-1 break-all text-xs">{inviteUrl}</p>
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard?.writeText(inviteUrl)
                    .then(() => showToast("Invite link copied"))
                    .catch(() => showToast("Could not copy invite link", { tone: "error" }));
                }}
                className="min-h-[36px] shrink-0 rounded-lg bg-[var(--tokyo)] px-3 text-xs font-bold text-white"
              >
                Copy
              </button>
            </div>
          ) : null}
          {invites.filter((invite) => !invite.revoked).map((invite) => (
            <button
              key={invite.id}
              type="button"
              onClick={() => void revoke(invite.id)}
              className="min-h-[44px] w-full rounded-xl border border-[var(--border)] px-3 text-sm font-semibold"
            >
              Revoke invite{invite.expiresAt ? ` · expires ${formatWhen(invite.expiresAt)}` : ""}
            </button>
          ))}
        </div>
      ) : null}

      <div className="mt-5 border-t border-[var(--border)] pt-4">
        <a href="/" className="inline-flex min-h-[44px] w-full items-center justify-center rounded-xl border border-[var(--border)] text-sm font-semibold">
          All trips
        </a>
      </div>
    </ModalSheet>
  );
}

function dropdownTripDateText(trip: { startDate?: string | null; endDate?: string | null; month?: number | null }) {
  if (trip.startDate) {
    const formatted = formatDateRange(trip.startDate, trip.endDate ?? trip.startDate);
    if (formatted) return formatted.replace("–", " – ");
  }
  if (trip.month) return monthLabel(trip.month) ?? null;
  return null;
}

function TripDropdownMenu() {
  const { bootstrap, tripMenuOpen, setTripMenuOpen, setTripEditorOpen, setHistoryOpen, showToast } = useTrip();
  const tripId = useParams<{ tripId: string }>().tripId;
  const pathname = usePathname();
  const router = useRouter();
  const [allTrips, setAllTrips] = useState<TripCardSummary[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [pastOpen, setPastOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const { today } = useJourneyClock();

  useEffect(() => {
    if (!tripMenuOpen) {
      setPastOpen(false);
      setConfirmDelete(false);
      return;
    }
    let cancelled = false;
    void apiJson<{ trips: TripCardSummary[] }>("/api/trips")
      .then((res) => {
        if (!cancelled && Array.isArray(res.trips)) {
          setAllTrips(res.trips);
          setLoaded(true);
        }
      })
      .catch(() => {
        if (!cancelled) setLoaded(true);
      });

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setTripMenuOpen(false);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      cancelled = true;
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [tripMenuOpen, setTripMenuOpen]);

  const { activeTrips, pastTrips } = useMemo(
    () => partitionTripsForChatSwitcher(allTrips, today),
    [allTrips, today],
  );

  const currentTripSummary = allTrips.find((t) => t.id === tripId);
  const isOwner = currentTripSummary?.role === "owner";
  const currentTrip = bootstrap ? displayTrip(bootstrap, bootstrap) : undefined;

  if (!tripMenuOpen) return null;

  const close = () => setTripMenuOpen(false);

  const handleDeleteTrip = async () => {
    if (deleting || !tripId) return;
    setDeleting(true);
    try {
      await apiJson(`/api/trips/${encodeURIComponent(tripId)}`, {
        method: "DELETE",
        body: JSON.stringify({ deleteTrip: true }),
      });
      setAllTrips((prev) => prev.filter((item) => item.id !== tripId));
      setTripMenuOpen(false);
      showToast("Trip deleted");
      router.push("/");
      router.refresh();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Could not delete trip.", { tone: "error" });
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50" role="presentation">
      <button
        type="button"
        aria-label="Close trip menu"
        onClick={close}
        className="absolute inset-0 bg-black/40 backdrop-blur-[1px]"
      />
      <div
        className="pointer-events-none fixed inset-x-0 z-50"
        style={{ top: "calc(var(--app-header-h) + var(--app-toast-h))" }}
      >
        <div className="mx-auto max-w-lg safe-x pt-1.5">
          <div
            role="menu"
            aria-label="My Trips and trip actions"
            className="sheet-panel pointer-events-auto max-h-[calc(100dvh-var(--app-header-h)-5rem)] overflow-y-auto rounded-2xl border border-[var(--border-strong)] bg-[var(--surface)] shadow-2xl"
          >
            <div className="px-3.5 pt-3 pb-2">
              <div className="mb-2 flex items-center justify-between gap-2">
                <p className="text-[11px] font-bold uppercase tracking-wider text-[var(--ink-muted)]">
                  My Trips
                </p>
                <Link
                  href="/"
                  onClick={close}
                  className="text-xs font-semibold text-[var(--tokyo)] hover:opacity-80"
                >
                  All trips →
                </Link>
              </div>

              <div className="overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface-elevated)]/30 divide-y divide-[var(--border)]">
                {!loaded && allTrips.length === 0 ? (
                  <>
                    {currentTrip ? (
                      <div className="flex min-h-[48px] items-center justify-between gap-3 bg-[var(--surface-elevated)]/60 px-3 py-2">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold text-[var(--ink)]">{currentTrip.name}</p>
                          {dropdownTripDateText(currentTrip) ? (
                            <p className="mt-0.5 truncate text-[11.5px] tabular-nums text-[var(--ink-muted)]">
                              {dropdownTripDateText(currentTrip)}
                            </p>
                          ) : null}
                        </div>
                        <svg
                          viewBox="0 0 24 24"
                          className="h-4.5 w-4.5 shrink-0 text-[var(--tokyo)]"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2.6"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          aria-label="Current trip"
                        >
                          <path d="M20 6 9 17l-5-5" />
                        </svg>
                      </div>
                    ) : null}
                    <div className="px-3 py-3">
                      <div className="h-4 w-36 animate-pulse rounded bg-[var(--border)]" />
                    </div>
                  </>
                ) : activeTrips.length > 0 ? (
                  activeTrips.map((item) => {
                    const isCurrent = item.id === tripId;
                    const dateStr = dropdownTripDateText(item);
                    return (
                      <Link
                        key={item.id}
                        href={switchTripHref(item.id, pathname)}
                        role="menuitem"
                        onClick={close}
                        className={`flex min-h-[48px] items-center justify-between gap-3 px-3 py-2 text-left transition active:bg-[var(--surface-elevated)] ${
                          isCurrent ? "bg-[var(--surface-elevated)]/70" : "hover:bg-[var(--surface-elevated)]/40"
                        }`}
                      >
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold text-[var(--ink)]">{item.name}</p>
                          {dateStr ? (
                            <p className="mt-0.5 truncate text-[11.5px] tabular-nums text-[var(--ink-muted)]">
                              {dateStr}
                            </p>
                          ) : null}
                        </div>
                        {isCurrent ? (
                          <svg
                            viewBox="0 0 24 24"
                            className="h-4.5 w-4.5 shrink-0 text-[var(--tokyo)]"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2.6"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            aria-label="Current trip"
                          >
                            <path d="M20 6 9 17l-5-5" />
                          </svg>
                        ) : null}
                      </Link>
                    );
                  })
                ) : (
                  <p className="px-3 py-2.5 text-xs text-[var(--ink-muted)]">No active trips</p>
                )}

                {pastTrips.length > 0 ? (
                  <div className="bg-[var(--surface-elevated)]/20">
                    <button
                      type="button"
                      aria-expanded={pastOpen}
                      onClick={() => setPastOpen((prev) => !prev)}
                      className="flex min-h-[42px] w-full items-center justify-between gap-2 px-3 py-1.5 text-left text-xs font-semibold text-[var(--ink-muted)] transition hover:bg-[var(--surface-elevated)]/50 hover:text-[var(--ink)]"
                    >
                      <span className="flex items-center gap-1.5">
                        <span>Past trips</span>
                        <span className="rounded-full border border-[var(--border)] bg-[var(--surface)] px-1.5 py-0.5 text-[10px] font-bold tabular-nums text-[var(--ink-muted)]">
                          {pastTrips.length}
                        </span>
                      </span>
                      <span className="flex items-center gap-1">
                        <span className="text-[10.5px] font-medium opacity-80">Archived</span>
                        <svg
                          viewBox="0 0 24 24"
                          className={`h-3.5 w-3.5 transition-transform ${pastOpen ? "rotate-180" : ""}`}
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2.4"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          aria-hidden="true"
                        >
                          <path d="m6 9 6 6 6-6" />
                        </svg>
                      </span>
                    </button>

                    {pastOpen ? (
                      <div className="divide-y divide-[var(--border)] border-t border-[var(--border)] bg-[var(--surface)]">
                        {pastTrips.map((item) => {
                          const isCurrent = item.id === tripId;
                          const dateStr = dropdownTripDateText(item);
                          return (
                            <Link
                              key={item.id}
                              href={switchTripHref(item.id, pathname)}
                              role="menuitem"
                              onClick={close}
                              className={`flex min-h-[48px] items-center justify-between gap-3 px-3 py-2 text-left transition active:bg-[var(--surface-elevated)] ${
                                isCurrent ? "bg-[var(--surface-elevated)]/70" : "hover:bg-[var(--surface-elevated)]/40"
                              }`}
                            >
                              <div className="min-w-0">
                                <p className="flex items-center gap-1.5 truncate text-sm font-semibold text-[var(--ink)]">
                                  <span className="truncate">{item.name}</span>
                                  <span className="shrink-0 rounded-full border border-[var(--border)] bg-[var(--surface-elevated)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--ink-muted)]">
                                    Archived
                                  </span>
                                </p>
                                {dateStr ? (
                                  <p className="mt-0.5 truncate text-[11.5px] tabular-nums text-[var(--ink-muted)]">
                                    {dateStr}
                                  </p>
                                ) : null}
                              </div>
                              {isCurrent ? (
                                <svg
                                  viewBox="0 0 24 24"
                                  className="h-4.5 w-4.5 shrink-0 text-[var(--tokyo)]"
                                  fill="none"
                                  stroke="currentColor"
                                  strokeWidth="2.6"
                                  strokeLinecap="round"
                                  strokeLinejoin="round"
                                  aria-label="Current trip"
                                >
                                  <path d="M20 6 9 17l-5-5" />
                                </svg>
                              ) : null}
                            </Link>
                          );
                        })}
                      </div>
                    ) : null}
                  </div>
                ) : null}
              </div>
            </div>

            <div className="border-t border-[var(--border)] px-3.5 pt-2.5 pb-3.5">
              <p className="mb-2 text-[11px] font-bold uppercase tracking-wider text-[var(--ink-muted)]">
                This trip
              </p>
              <div className="overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface-elevated)]/30 divide-y divide-[var(--border)]">
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    close();
                    setTripEditorOpen(true);
                  }}
                  className="flex min-h-[44px] w-full items-center gap-2.5 px-3 text-left text-sm font-semibold text-[var(--ink)] transition hover:bg-[var(--surface-elevated)]/60 active:bg-[var(--surface-elevated)]"
                >
                  <svg viewBox="0 0 24 24" className="h-4 w-4 shrink-0 text-[var(--ink-muted)]" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M12 20h9" />
                    <path d="M16.5 3.5a2.12 2.12 0 1 1 3 3L7 19l-4 1 1-4Z" />
                  </svg>
                  <span>Trip Settings</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    close();
                    setHistoryOpen(true);
                  }}
                  className="flex min-h-[44px] w-full items-center gap-2.5 px-3 text-left text-sm font-semibold text-[var(--ink)] transition hover:bg-[var(--surface-elevated)]/60 active:bg-[var(--surface-elevated)]"
                >
                  <svg viewBox="0 0 24 24" className="h-4 w-4 shrink-0 text-[var(--ink-muted)]" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
                    <path d="M3 3v5h5" />
                    <path d="M12 7v5l4 2" />
                  </svg>
                  <span>History</span>
                </button>
                <a href={guideHref(tripId)} role="menuitem" onClick={close}
                  className="flex min-h-11 items-center gap-2.5 px-3 text-sm font-semibold text-[var(--ink)]">
                  <span lang="ja" aria-hidden="true" className="w-4 text-[var(--tokyo)]">案</span>
                  Field Guide
                </a>
                <a
                  href={`/api/export?trip=${encodeURIComponent(tripId ?? "")}`}
                  role="menuitem"
                  onClick={close}
                  className="flex min-h-[44px] w-full items-center gap-2.5 px-3 text-sm font-semibold text-[var(--ink)] transition hover:bg-[var(--surface-elevated)]/60 active:bg-[var(--surface-elevated)]"
                >
                  <svg viewBox="0 0 24 24" className="h-4 w-4 shrink-0 text-[var(--ink-muted)]" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M12 3v12" />
                    <path d="m7 10 5 5 5-5" />
                    <path d="M5 21h14" />
                  </svg>
                  <span>Download a copy</span>
                </a>
                {isOwner ? (
                  <button
                    type="button"
                    role="menuitem"
                    aria-expanded={confirmDelete}
                    onClick={() => setConfirmDelete((prev) => !prev)}
                    className="flex min-h-[44px] w-full items-center gap-2.5 px-3 text-left text-sm font-semibold text-[var(--danger)] transition hover:bg-[var(--danger-bg)] active:bg-[var(--danger-bg)]"
                  >
                    <svg viewBox="0 0 24 24" className="h-4 w-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M3 6h18" />
                      <path d="M8 6V4h8v2" />
                      <path d="M19 6l-1 14H6L5 6" />
                    </svg>
                    <span>Delete trip</span>
                  </button>
                ) : null}
              </div>

              {isOwner && confirmDelete ? (
                <div
                  role="alertdialog"
                  aria-label="Delete trip"
                  className="mt-2.5 rounded-xl border border-[var(--danger)]/35 bg-[var(--danger-bg)]/50 p-3"
                >
                  <p className="text-xs leading-relaxed text-[var(--ink)]">
                    Delete <strong>{currentTrip?.name ?? "this trip"}</strong>? This removes the trip, itinerary, documents, and chats for all members.
                  </p>
                  <div className="mt-2.5 flex items-center justify-end gap-2">
                    <button
                      type="button"
                      disabled={deleting}
                      onClick={() => setConfirmDelete(false)}
                      className="min-h-[36px] rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 text-xs font-semibold text-[var(--ink)] active:scale-95 disabled:opacity-50"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={deleting}
                      onClick={() => void handleDeleteTrip()}
                      className="min-h-[36px] rounded-lg bg-[var(--danger)] px-3 text-xs font-bold text-white active:scale-95 disabled:opacity-50"
                    >
                      {deleting ? "Deleting…" : "Delete trip"}
                    </button>
                  </div>
                </div>
              ) : null}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function TripEditorModal() {
  const { tripId } = useParams<{ tripId: string }>();
  const [section, setSection] = useState<"Details" | "Cities" | "Trip Preferences">("Details");
  const [preference, setPreference] = useState("");
  const [cityEditor, setCityEditor] = useState<CityEditorState>({open:false});
  const [cityId, setCityId] = useState<string | null>(null);
  const { bootstrap, tripEditorOpen, setTripEditorOpen, setTripLocal, toastUndo, requireMember } = useTrip();
  const trip = bootstrap?.trip;
  const [name, setName] = useState("");
  const [settings, setSettings] = useState(() => destination());
  const [windowNote, setWindowNote] = useState("");
  const [dates, setDates] = useState({ start: "", end: "" });
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const openedRef = useRef(false);
  const cities = bootstrap?.cities ?? [];
  const city = cities.find(row => row.id === cityId) ?? cities[0];

  useEffect(() => {
    if (tripEditorOpen && trip && !openedRef.current) {
      openedRef.current = true;
      setSection(tripEditorOpen === "cities" ? "Cities" : "Details");
      setName(trip.name);
      setSettings(destination(trip));
      setWindowNote(trip.windowNote);
      setDates({ start: trip.startDate ?? "", end: trip.endDate ?? "" });
      setErr(null);
    }
    if (!tripEditorOpen) {
      openedRef.current = false;
      setSection("Details");
      setPreference("");
      setCityId(null);
    }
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
          ...settings,
          windowNote: windowNote.trim(),
          startDate: dates.start || (trip?.startDate ? null : undefined),
          endDate: dates.end || dates.start || (trip?.startDate ? null : undefined),
        }),
      });
      setTripLocal(res.trip);
      if (preference.trim()) setSection("Trip Preferences");
      else setTripEditorOpen(false);
      toastUndo("Trip updated", res.changeId);
    } catch (error) {
      setErr(error instanceof Error ? error.message : "Could not save trip details.");
    } finally {
      setSaving(false);
    }
  };

  const close = () => {
    const changed = trip && (name !== trip.name || windowNote !== trip.windowNote ||
      dates.start !== (trip.startDate ?? "") || dates.end !== (trip.endDate ?? "") ||
      JSON.stringify(settings) !== JSON.stringify(destination(trip)));
    if ((changed || preference.trim()) && !window.confirm("Discard unsaved trip details or preference draft?")) return;
    setTripEditorOpen(false);
  };

  return <>
    <ModalSheet
      open={!!tripEditorOpen}
      focusPanel
      dismissible={!saving}
      title="Trip Settings"
      icon={<NipponLogoBadge size={28} />}
      onClose={close}
    >
      <div role="group" aria-label="Trip settings sections"
        className="mb-4 grid grid-cols-[1fr_1fr_1.6fr] rounded-2xl border border-[var(--border)] bg-[var(--surface-input)] p-1">
        {(["Details", "Cities", "Trip Preferences"] as const).map(label => (
          <button key={label} type="button" aria-pressed={section === label}
            disabled={saving} onClick={() => setSection(label)}
            className="min-h-11 rounded-xl px-1 text-sm font-semibold text-[var(--ink-muted)] aria-pressed:bg-[var(--surface)] aria-pressed:text-[var(--ink)] aria-pressed:shadow-sm">
            {label}
          </button>
        ))}
      </div>
      <TripPreferences key={tripId + ":" + bootstrap?.me?.id} tripId={tripId} active={section === "Trip Preferences"}
        draft={preference} setDraft={setPreference} />
      {section === "Cities" && <section aria-label="Trip cities" className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          {cities.map(c => <button key={c.id} type="button"
            className="flex min-h-11 max-w-full items-center gap-2 rounded-xl border border-[var(--border)] px-2 text-left text-sm aria-pressed:border-[var(--tokyo)]"
            aria-pressed={c === city} onClick={() => setCityId(c.id)}>
            <CityPhoto name={c.name} size={24} />
            <span className="min-w-0 break-words">{cityPickerLabel(c, cities)}</span>
          </button>)}
          <button type="button" className="journey-action" onClick={() => requireMember() && setCityEditor({open:true,mode:"create"})}>+ City</button>
        </div>
        {city ? <div className="rounded-2xl bg-[var(--surface)] px-4 pb-3 text-sm">
          <button type="button" className="journey-action max-w-full break-all"
            onClick={() => requireMember() && setCityEditor({open:true, mode:"edit", city})}>Edit {city.name}</button>
          <p className="mb-2 break-words text-xs text-[var(--ink-secondary)]">{city.timeZone
            ? [city.region, city.timeZone].filter(Boolean).join(" · ")
            : "Local time unverified. Edit this city and select a result for its time zone and weather."}</p>
          <SafeLinkedText text={city.notes} />
        </div> : <p className="text-sm text-[var(--ink-secondary)]">Add a city and choose a search result for local time and weather.</p>}
      </section>}
      <div hidden={section !== "Details"}>
        <DepartureReminders key={tripId} tripId={tripId} expanded={tripEditorOpen === "reminders"} />
      </div>
      <form hidden={section !== "Details"} onSubmit={(e) => void handleSave(e)} className="space-y-4">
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
          <DestinationFields value={settings} onChange={setSettings} />
          <DateRangeField
            id="trip-dates"
            label="Trip dates"
            {...dates}
            otherRanges={(bootstrap?.cities ?? [])
              .filter((row) => Boolean(row.startDate))
              .map((row) => ({
                id: row.id,
                label: row.name,
                start: row.startDate!,
                end: row.endDate ?? row.startDate!,
                colorVar: getCityTheme(row.name).cssVar,
              }))}
            onChange={setDates}
          />
        </FormGroup>

        <FormActions saving={saving} />
      </form>
    </ModalSheet>
    <CityEditor state={cityEditor} onClose={() => setCityEditor({open:false})} onSaved={saved => setCityId(saved.id)} />
  </>;
}

export function TripShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const tripId = useParams<{ tripId: string }>().tripId;
  const profileLink = profileHref(currentAppPath(pathname, searchParams.toString()));
  const tabs = navTabs(tripId);
  const {
    bootstrap,
    expenses,
    tripMenuOpen,
    setTripMenuOpen,
    toast,
    dismissToast,
  } = useTrip();

  const trip = bootstrap ? displayTrip(bootstrap, bootstrap) : undefined;
  const me = bootstrap?.me;
  const pendingMailCount = bootstrap?.pendingMail?.length ?? 0;
  const pendingDrafts = expenses.filter((e) => e.status === "draft" || (e.status === "failed" && e.canSendToTracker)).length;
  const month = tripDateLabel(trip) ?? deriveTripDateRange(bootstrap?.cities ?? []) ?? monthLabel(trip?.month ?? null);
  const activeTab = tabs.find((tab) => tab.match(pathname));
  const subtitle = activeTab?.label === "Trip"
    ? [trip?.windowNote, month].filter(Boolean).join(" · ")
    : activeTab?.label;
  const headerRef = useRef<HTMLElement | null>(null);
  const toastRef = useRef<HTMLDivElement | null>(null);

  useLayoutEffect(() => {
    const root = document.documentElement;
    const apply = () => {
      const headerH = headerRef.current?.getBoundingClientRect().height ?? 0;
      const toastH = toastRef.current?.getBoundingClientRect().height ?? 0;
      root.style.setProperty("--app-header-h", `${headerH}px`);
      root.style.setProperty("--app-toast-h", `${toastH}px`);
    };
    apply();
    const observer = new ResizeObserver(apply);
    if (headerRef.current) observer.observe(headerRef.current, { box: "border-box" });
    if (toastRef.current) observer.observe(toastRef.current, { box: "border-box" });
    return () => {
      observer.disconnect();
      root.style.removeProperty("--app-header-h");
      root.style.removeProperty("--app-toast-h");
    };
  }, []);

  return (
    <div className="trip-shell flex min-h-dvh flex-col bg-[var(--bg)] text-[var(--ink)]">
      <header
        ref={headerRef}
        className="app-top-bar shrink-0 border-b border-[var(--border)] bg-[var(--bg)]"
      >
        <div className="mx-auto max-w-lg safe-x">
          <div className="relative flex min-h-13 items-center gap-2">
            <HeaderPetals />
            <Link
              href="/"
              className="-ml-1 inline-flex min-h-11 shrink-0 items-center gap-0.5 pr-1 text-xs font-semibold text-[var(--ink)]"
            >
              <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="m15 6-6 6 6 6" />
              </svg>
              All trips
            </Link>
            <button
              type="button"
              onClick={() => setTripMenuOpen(!tripMenuOpen)}
              className="relative flex min-h-11 min-w-0 flex-1 items-center gap-1.5 text-left active:opacity-80"
              aria-label={`Trip menu for ${trip?.name ?? "Nippon HQ"}`}
              aria-expanded={tripMenuOpen}
              aria-haspopup="menu"
            >
              <span className="inline-flex shrink-0" aria-hidden="true">
                <NipponLogoBadge size={28} />
              </span>
              <span className="min-w-0">
                <span className="flex items-center">
                  <span className="truncate text-sm font-extrabold tracking-tight text-[var(--ink)]">
                    {trip?.name ?? "Nippon HQ"}
                  </span>
                  <svg
                    viewBox="0 0 24 24"
                    className={`ml-1 h-3.5 w-3.5 shrink-0 text-[var(--ink-muted)] transition-transform ${tripMenuOpen ? "rotate-180" : ""}`}
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <path d="m6 9 6 6 6-6" />
                  </svg>
                </span>
                {subtitle ? <span className="block truncate text-xs tabular-nums text-[var(--ink-muted)]">{subtitle}</span> : null}
              </span>
            </button>

            <Link
              href={profileLink}
              className="relative inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-full border border-[var(--border)] bg-[var(--surface)] p-2 text-sm font-semibold text-[var(--ink)] active:scale-95"
              aria-label={pendingMailCount > 0 ? `My profile (${pendingMailCount} pending emails)` : "My profile"}
            >
              <MemberAvatar id={me?.id} name={me?.name} photoUrl={me?.photoUrl} size={28} />
              {pendingMailCount > 0 ? (
                <span className="absolute -right-0.5 -top-0.5 inline-flex min-h-4 min-w-4 items-center justify-center rounded-full bg-[var(--tokyo)] px-1 text-[10px] font-bold leading-none tabular-nums text-black">
                  {pendingMailCount}
                  <span className="sr-only"> pending emails</span>
                </span>
              ) : null}
            </Link>
          </div>
        </div>
      </header>

      <div ref={toastRef} className="sticky z-40 shrink-0" style={{ top: "var(--app-header-h)" }}>
        {toast ? (
          <div
            role="status"
            aria-live="polite"
            className="border-b border-[var(--border)] bg-[var(--bg)]"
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
      </div>

      <div id="app-scroll" className="flex flex-1 flex-col">
        <div className="mx-auto flex w-full max-w-lg flex-1 flex-col">
          {children}
        </div>
      </div>

      <nav aria-label="Primary" className="trip-bottom-tabs fixed inset-x-0 bottom-0 z-40 border-t border-[var(--border)] bg-[var(--nav-bg)] backdrop-blur-md safe-bottom">
        <div className="mx-auto grid max-w-lg grid-cols-3 gap-1 safe-x">
          {tabs.map((tab) => {
            const active = tab === activeTab;
            const pending = tab.label === "Expenses" ? pendingDrafts : 0;
            return (
              <Link
                key={tab.href}
                href={tab.href}
                aria-current={active ? "page" : undefined}
                className={`relative flex min-h-13 flex-col items-center justify-center gap-0.5 rounded-lg px-2 text-[11px] font-semibold focus-visible:outline-offset-[-2px] ${
                  active ? "text-[var(--tokyo)]" : "text-[var(--ink-muted)] hover:text-[var(--ink)]"
                }`}
              >
                <tab.icon className="h-5 w-5" />
                <span>{tab.label}</span>
                {pending > 0 ? (
                  <span className="absolute left-[calc(50%+0.5rem)] top-0.5 inline-flex min-h-4 min-w-4 items-center justify-center rounded-full bg-[var(--tokyo)] px-1 text-[10px] font-bold leading-none tabular-nums text-black">
                    {pending}<span className="sr-only"> pending</span>
                  </span>
                ) : null}
              </Link>
            );
          })}
        </div>
      </nav>

      <NamePickerModal />
      <TripDropdownMenu />
      <TripEditorModal />
      <HistorySheet />
    </div>
  );
}

"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import type { Member, Trip } from "@/lib/contract";
import { apiJson } from "./api";
import { monthLabel } from "./city-theme";
import { HistorySheet } from "./HistorySheet";
import { MemberAvatar } from "./MemberAvatar";
import { ModalSheet, NipponLogoBadge } from "./StationBadge";
import { useTrip } from "./TripProvider";

const NAV_TABS = [
  { href: "/", label: "Trip", match: (p: string) => p === "/" },
  { href: "/chat", label: "Chat", match: (p: string) => p.startsWith("/chat") },
  { href: "/expenses", label: "Expenses", match: (p: string) => p.startsWith("/expenses") },
] as const;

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
  const {
    bootstrap,
    namePickerOpen,
    setNamePickerOpen,
    setMe,
    addMemberLocal,
    refresh,
    showToast,
  } = useTrip();
  const [newName, setNewName] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [locking, setLocking] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const me = bootstrap?.me ?? null;
  const members = bootstrap?.members ?? [];

  const pickMember = async (member: Member) => {
    setErr(null);
    setBusyId(member.id);
    try {
      const res = await apiJson<{ me: Member }>("/api/me", {
        method: "POST",
        body: JSON.stringify({ memberId: member.id }),
      });
      setMe(res.me);
      setNamePickerOpen(false);
      showToast(`Signed in as ${res.me.name}`);
      void refresh();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not select name.");
    } finally {
      setBusyId(null);
    }
  };

  const addAndPick = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = newName.trim();
    if (!trimmed) {
      setErr("Enter a name first.");
      return;
    }
    setErr(null);
    setAdding(true);
    try {
      const created = await apiJson<{ member: Member }>("/api/members", {
        method: "POST",
        body: JSON.stringify({ name: trimmed }),
      });
      addMemberLocal(created.member);
      const picked = await apiJson<{ me: Member }>("/api/me", {
        method: "POST",
        body: JSON.stringify({ memberId: created.member.id }),
      });
      setMe(picked.me);
      setNewName("");
      setNamePickerOpen(false);
      showToast(`Signed in as ${picked.me.name}`);
      void refresh();
    } catch (error) {
      setErr(error instanceof Error ? error.message : "Could not add name.");
    } finally {
      setAdding(false);
    }
  };

  const handleLock = async () => {
    setLocking(true);
    setErr(null);
    try {
      await apiJson<{ ok: boolean }>("/api/lock", { method: "POST" });
      window.location.assign("/unlock");
    } catch (error) {
      setErr(error instanceof Error ? error.message : "Could not lock session.");
      setLocking(false);
    }
  };

  return (
    <ModalSheet
      open={namePickerOpen}
      title={me ? "Who's using this phone?" : "Pick your name"}
      onClose={() => setNamePickerOpen(false)}
      dismissible={Boolean(me)}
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
        {members.map((member) => {
          const active = me?.id === member.id;
          const isBusy = busyId === member.id;
          return (
            <button
              key={member.id}
              type="button"
              disabled={busyId !== null || adding}
              onClick={() => void pickMember(member)}
              className={`flex min-h-[52px] w-full items-center justify-between rounded-2xl border px-4 py-3 text-left transition active:scale-[0.99] ${
                active
                  ? "border-[var(--tokyo)] bg-[var(--tokyo)]/10 text-[var(--ink)]"
                  : "border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] hover:border-[var(--border-strong)]"
              }`}
            >
              <span className="flex items-center gap-3 min-w-0">
                <MemberAvatar name={member.name} size={32} />
                <span className="truncate text-base font-semibold">{member.name}</span>
              </span>
              <span className="shrink-0 text-xs font-semibold text-[var(--ink-muted)]">
                {isBusy ? "Saving..." : active ? "Current" : "Select"}
              </span>
            </button>
          );
        })}
      </div>

      <form onSubmit={(e) => void addAndPick(e)} className="mt-5 border-t border-[var(--border)] pt-4">
        <label htmlFor="new-member-name" className="block text-xs font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
          Add another name
        </label>
        <div className="mt-2 flex gap-2">
          <input
            id="new-member-name"
            type="text"
            maxLength={40}
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="Alex"
            className="min-h-[46px] flex-1 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3.5 text-base text-[var(--ink)] placeholder:text-[var(--ink-muted)] focus:border-[var(--tokyo)] focus:outline-none"
          />
          <button
            type="submit"
            disabled={adding || busyId !== null}
            className="min-h-[46px] shrink-0 rounded-xl bg-[var(--ink)] px-4 text-sm font-semibold text-[var(--bg)] disabled:opacity-50 active:scale-[0.98]"
          >
            {adding ? "Adding..." : "Add"}
          </button>
        </div>
      </form>

      <div className="mt-5 border-t border-[var(--border)] pt-4">
        <button
          type="button"
          onClick={() => void handleLock()}
          disabled={locking}
          className="min-h-[44px] w-full rounded-xl border border-[var(--border)] text-sm font-semibold text-[var(--danger)] active:scale-[0.98]"
        >
          {locking ? "Locking..." : "Lock this device"}
        </button>
      </div>
    </ModalSheet>
  );
}

function TripMenuSheet() {
  const { tripMenuOpen, setTripMenuOpen, setTripEditorOpen, setHistoryOpen } = useTrip();
  return (
    <ModalSheet open={tripMenuOpen} title="Trip" onClose={() => setTripMenuOpen(false)}>
      <div className="grid gap-2">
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
          href="/api/export"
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
    <ModalSheet open={tripEditorOpen} title="Trip details" onClose={() => setTripEditorOpen(false)}>
      <form onSubmit={(e) => void handleSave(e)} className="space-y-4">
        {err ? (
          <div
            role="alert"
            className="rounded-xl border border-[var(--danger)]/30 bg-[var(--danger-bg)] px-3.5 py-2.5 text-sm text-[var(--danger)]"
          >
            {err}
          </div>
        ) : null}

        <div>
          <label htmlFor="trip-name" className="block text-xs font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
            Name
          </label>
          <input
            id="trip-name"
            type="text"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="mt-1.5 min-h-[46px] w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3.5 text-base text-[var(--ink)] focus:border-[var(--tokyo)] focus:outline-none"
          />
        </div>

        <div>
          <label htmlFor="trip-window" className="block text-xs font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
            Window note
          </label>
          <input
            id="trip-window"
            type="text"
            value={windowNote}
            onChange={(e) => setWindowNote(e.target.value)}
            className="mt-1.5 min-h-[46px] w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3.5 text-base text-[var(--ink)] focus:border-[var(--tokyo)] focus:outline-none"
          />
        </div>

        <div>
          <label htmlFor="trip-month" className="block text-xs font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
            Month
          </label>
          <select
            id="trip-month"
            value={month}
            onChange={(e) => setMonth(e.target.value)}
            className="mt-1.5 min-h-[46px] w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3.5 text-base text-[var(--ink)] focus:border-[var(--tokyo)] focus:outline-none"
          >
            {MONTHS.map((m) => (
              <option key={m.value || "none"} value={m.value}>
                {m.label}
              </option>
            ))}
          </select>
        </div>

        <div className="flex gap-2.5 pt-2">
          <button
            type="button"
            onClick={() => setTripEditorOpen(false)}
            className="min-h-[48px] flex-1 rounded-xl border border-[var(--border)] text-sm font-semibold text-[var(--ink)]"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="min-h-[48px] flex-1 rounded-xl bg-[var(--tokyo)] text-sm font-semibold text-white disabled:opacity-50"
          >
            {saving ? "Saving..." : "Save"}
          </button>
        </div>
      </form>
    </ModalSheet>
  );
}

export function TripShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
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
      const toastH = toast ? (toastRef.current?.getBoundingClientRect().height ?? 0) : 0;
      root.style.setProperty("--app-header-h", `${headerH}px`);
      root.style.setProperty("--app-toast-h", `${toastH}px`);
    };
    apply();
    const observer = new ResizeObserver(apply);
    if (headerRef.current) observer.observe(headerRef.current);
    if (toastRef.current) observer.observe(toastRef.current);
    return () => {
      observer.disconnect();
      root.style.setProperty("--app-toast-h", "0px");
    };
  }, [toast]);

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-[var(--bg)] text-[var(--ink)]">
      <header
        ref={headerRef}
        className="z-30 shrink-0 border-b border-[var(--border)] bg-[var(--bg)] safe-top"
      >
        <div className="mx-auto max-w-lg safe-x">
          <div className="flex h-14 items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setTripMenuOpen(true)}
              className="flex min-h-[44px] min-w-0 items-center gap-2.5 text-left active:opacity-80"
              aria-label="Trip menu"
            >
              <NipponLogoBadge size={36} />
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="truncate text-base font-extrabold tracking-tight text-[var(--ink)]">
                    {trip?.name ?? "Nippon HQ"}
                  </span>
                </div>
                <p className="truncate text-xs text-[var(--ink-muted)]">{subtitle}</p>
              </div>
            </button>

            <button
              type="button"
              onClick={() => setNamePickerOpen(true)}
              className="inline-flex min-h-[44px] max-w-[140px] shrink-0 items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--surface)] px-3 text-sm font-semibold text-[var(--ink)] active:scale-95"
              aria-label="Switch display name or lock app"
            >
              <MemberAvatar name={me?.name} size={22} />
              <span className="truncate">{me ? me.name : "Pick name"}</span>
            </button>
          </div>

          <nav aria-label="Primary" className="-mx-1 grid grid-cols-3 gap-1 pb-1">
            {NAV_TABS.map((tab) => {
              const active = tab.match(pathname);
              const showBadge = tab.href === "/expenses" && pendingDrafts > 0;
              return (
                <Link
                  key={tab.href}
                  href={tab.href}
                  aria-current={active ? "page" : undefined}
                  className={`relative flex min-h-[44px] items-center justify-center gap-1 rounded-xl px-2 text-sm font-semibold transition ${
                    active
                      ? "text-[var(--ink)]"
                      : "text-[var(--ink-muted)] hover:text-[var(--ink)]"
                  }`}
                >
                  <span>{tab.label}</span>
                  {showBadge ? (
                    <span className="inline-flex h-5 min-w-[20px] items-center justify-center rounded-full bg-[var(--tokyo)] px-1.5 text-[11px] font-bold tabular-nums text-white">
                      {pendingDrafts}
                    </span>
                  ) : null}
                  {active ? (
                    <span
                      className="absolute right-3 bottom-0 left-3 h-[3px] rounded-full bg-[var(--tokyo)]"
                      aria-hidden="true"
                    />
                  ) : null}
                </Link>
              );
            })}
          </nav>
        </div>
      </header>

      {toast ? (
        <div
          ref={toastRef}
          role="status"
          aria-live="polite"
          className="z-40 shrink-0 border-b border-[var(--border)] bg-[var(--bg)]"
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

      <div className="mx-auto w-full max-w-lg shrink-0 safe-x">
        <div id="date-strip-dock" />
      </div>

      <div id="app-scroll" className="min-h-0 flex-1 overflow-y-auto">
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

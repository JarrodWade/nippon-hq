"use client";

import { destination as guideDestination, guideHref } from "../../public/field-guide.js";
import { formatMinor } from "@/lib/money";

import { displayTrip } from "@/lib/journey-range";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { ChatAction, ChatMessage, Expense } from "@/lib/contract";
import { useJourneyClock } from "./useJourneyClock";
import type { TripCardSummary } from "@/lib/trips";
import { apiJson } from "./api";
import type { Preview } from "./chat-stream-reader";
import { useChatViewport } from "./useChatViewport";
import { ChatComposer } from "./ChatComposer";
import { buildJourney } from "@/lib/journey";
import { ChatPlaceReview } from "./ChatPlaceReview";
import { ChatBookingReview } from "./ChatBookingReview";
import { ChatReceiptReview, useChatReceipts } from "./ChatReceiptReview";
import { ChatTicketCard } from "./ChatTicketCard";
import { ChatMarkdown } from "./ChatMarkdown";
import {
  normalizeChatProgress,
  type ChatApiResult,
  type ChatProgress,
} from "./chat-wait";
import { formatDateRange, monthLabel } from "./city-theme";
import { DocumentViewer } from "./DocumentViewer";
import { LazyThumb } from "./LazyThumb";
import { ChatWaiting } from "./ChatWaiting";
import { WavingNekoIcon, WavingNekoLoader } from "./icons/JapanUIElements";
import { MemberAvatar } from "./MemberAvatar";
import { isTripChatArchived, partitionTripsForChatSwitcher } from "./chat-switcher";
import { useTrip } from "./TripProvider";

function BotAvatar({ size = 20, className = "" }: { size?: number; className?: string }) {
  return (
    <img
      src="/images/yooo-avatar.jpg"
      alt="Nippon HQ"
      width={size}
      height={size}
      style={{ width: size, height: size }}
      className={`shrink-0 rounded-full object-cover ring-1 ring-[var(--border)] ${className}`}
    />
  );
}

const CHAT_POLL_MS = 15000;
const CHAT_PENDING_POLL_MS = 1000;
const LOCAL_MESSAGE_PREFIX = "local-";

const messageTime = new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit" });

function formatMessageTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return messageTime.format(d);
}

function mergeMessages(prev: ChatMessage[], incoming: ChatMessage[]): ChatMessage[] {
  if (incoming.length === 0) return prev;
  const byId = new Map<string, ChatMessage>();
  for (const m of prev) byId.set(m.id, m);
  for (const m of incoming) byId.set(m.id, m);
  return Array.from(byId.values()).sort(
    (a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id),
  );
}

function legacyChipTone(status?: Expense["status"]): {
  prefix: string;
  ringColor: string;
} {
  switch (status) {
    case "draft":
      return { prefix: "Expense draft", ringColor: "var(--amber-ink)" };
    case "logged":
    case "sent":
    case "sending":
      return { prefix: "Expense", ringColor: "var(--rail-green)" };
    case "failed":
      return { prefix: "Expense issue", ringColor: "var(--danger)" };
    case "discarded":
      return { prefix: "Discarded expense", ringColor: "var(--ink-muted)" };
    default:
      return { prefix: "Expense", ringColor: "var(--tokyo)" };
  }
}

export function LegacyExpenseChip({
  expenseId,
  expense,
  tripId,
}: {
  expenseId: string;
  expense?: Expense;
  tripId?: string;
}) {
  const tone = legacyChipTone(expense?.status);
  const href = tripId
    ? `/trips/${encodeURIComponent(tripId)}/expenses#expense-${encodeURIComponent(expenseId)}`
    : `#expense-${encodeURIComponent(expenseId)}`;
  const payload = expense?.payload;
  const total = payload?.currency === "USD" ? payload.totalCents : payload?.totalJpy;
  const amount = total && total > 0 ? formatMinor(total, payload?.currency ?? "JPY") : null;
  const title = expense?.payload.description?.trim() || null;
  const detail = [amount, title].filter(Boolean).join(" ");
  const summary = detail ? `${tone.prefix} · ${detail}` : `${tone.prefix} · View in Expenses`;

  return (
    <Link
      href={href}
      className="mt-2 inline-flex min-h-[44px] max-w-[92%] items-center gap-2 rounded-full border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 text-xs font-semibold text-[var(--ink)] shadow-xs transition hover:border-[var(--border-strong)] active:scale-[0.98]"
    >
      <span
        aria-hidden="true"
        className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--surface-elevated)] text-[8px] font-extrabold leading-none tracking-tight"
        style={{ border: `2px solid ${tone.ringColor}`, color: tone.ringColor }}
      >
        EX
      </span>
      <span className="min-w-0 truncate tabular-nums">{summary}</span>
      <span className="shrink-0 whitespace-nowrap font-bold text-[var(--tokyo)]">Expenses →</span>
    </Link>
  );
}

export function ChatView(props: { initialMessages?: ChatMessage[]; initialPending?: boolean; initialProgress?: ChatProgress | null }) {
  const { tripId } = useParams<{ tripId: string }>();
  const { bootstrap } = useTrip();
  return <ChatThread key={JSON.stringify([tripId, bootstrap?.me?.id])} {...props} />;
}

function ChatThread({
  initialMessages,
  initialPending = false,
  initialProgress = null,
}: {
  initialMessages?: ChatMessage[];
  initialPending?: boolean;
  initialProgress?: ChatProgress | null;
}) {
  const { bootstrap, expenses, refresh, showToast, undoChange } = useTrip();
  const { tripId } = useParams<{ tripId: string }>();
  const [messages, setMessages] = useState<ChatMessage[]>(() => initialMessages ?? []);
  const [loading, setLoading] = useState(!initialMessages);
  const [error, setError] = useState<string | null>(null);
  const [doneActions, setDoneActions] = useState<Record<string, string>>({});
  const [photoPreview, setPhotoPreview] = useState<{ url: string; id: string; opener: HTMLElement } | null>(null);
  const [manualTicket, setManualTicket] = useState<string>();
  const { historyRef, composerRef, followReply, scrollToLatest } = useChatViewport();
  const [awaitingReply, setAwaitingReply] = useState(initialPending);
  const [progress, setProgress] = useState<ChatProgress | null>(() =>
    initialPending ? normalizeChatProgress(initialProgress) : null,
  );
  const [preview, setPreview] = useState<Preview | null>(null);
  const frame = useRef<number | null>(null);
  const nextPreview = useRef<Preview | null>(null);
  const measurement = useRef<{ requestId: string; start: number; first: boolean } | null>(null);
  const [hasArchive, setHasArchive] = useState(false);
  const [archiveVisible, setArchiveVisible] = useState(false);
  const [archiveLoading, setArchiveLoading] = useState(false);
  const [archiveMessages, setArchiveMessages] = useState<ChatMessage[]>([]);
  const [allTrips, setAllTrips] = useState<TripCardSummary[]>([]);
  const [tripSwitcherOpen, setTripSwitcherOpen] = useState(false);
  const [pastTripsOpen, setPastTripsOpen] = useState(false);
  const [clearConfirmOpen, setClearConfirmOpen] = useState(false);
  const [clearingChat, setClearingChat] = useState(false);
  const generation = useRef(0);
  const loadingRef = useRef(false);
  const waitLoop = useRef(false);
  const lastIdRef = useRef<string | null>(null);
  const switcherRef = useRef<HTMLDivElement | null>(null);
  const initialScrolledRef = useRef(false);
  const awaitingReplyRef = useRef(initialPending);
  const localSendRef = useRef(false);
  const activeRequestIdRef = useRef<string | null>(null);
  const lastProgressPollAtRef = useRef(0);

  const { today } = useJourneyClock();

  useEffect(() => {
    let cancelled = false;
    void apiJson<{ trips: TripCardSummary[] }>("/api/trips")
      .then((res) => {
        if (!cancelled && Array.isArray(res.trips)) {
          setAllTrips(res.trips);
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!tripSwitcherOpen) return;
    const onPointerDown = (event: MouseEvent | TouchEvent) => {
      if (switcherRef.current && !switcherRef.current.contains(event.target as Node)) {
        setTripSwitcherOpen(false);
        setPastTripsOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setTripSwitcherOpen(false);
        setPastTripsOpen(false);
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("touchstart", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("touchstart", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [tripSwitcherOpen]);

  const { activeTrips, pastTrips } = useMemo(
    () => partitionTripsForChatSwitcher(allTrips, today),
    [allTrips, today],
  );

  useEffect(() => () => {
    if (frame.current !== null) cancelAnimationFrame(frame.current);
  }, []);

  useLayoutEffect(() => {
    if (followReply.current && document.visibilityState === "visible") scrollToLatest();
  }, [preview, messages, progress, awaitingReply, followReply, scrollToLatest]);

  // Pilot-only local User Timing. Measure the first render opportunity after
  // content commits to the DOM, never status updates or an optimistic message.
  // No message, ID or timing is sent from the browser.
  useLayoutEffect(() => {
    const sample = measurement.current;
    if (!sample || loading || error || archiveVisible || document.visibilityState !== "visible") return;
    const final = messages.some(m => m.role === "assistant" && m.requestId === sample.requestId && m.text.trim());
    if (!final && (sample.first || !preview?.text || !/[\p{L}\p{N}\p{Extended_Pictographic}]/u.test(preview.text) || sample.requestId !== activeRequestIdRef.current)) return;
    const frameId = requestAnimationFrame(() => {
      if (measurement.current !== sample || document.visibilityState !== "visible") return;
      const measure = (name: string) => {
        try {
          performance.clearMeasures(name);
          performance.measure(name, { start: sample.start });
        } catch { /* User Timing is optional on older browsers. */ }
      };
      if (!sample.first) measure("chat.firstContent");
      sample.first = true;
      if (final) {
        measure("chat.finalReply");
        measurement.current = null;
      }
    });
    return () => cancelAnimationFrame(frameId);
  }, [preview, messages, loading, error, archiveVisible]);

  const setWaiting = useCallback((pending: boolean) => {
    awaitingReplyRef.current = pending;
    setAwaitingReply(pending);
    if (!pending) {
      if (frame.current !== null) cancelAnimationFrame(frame.current);
      frame.current = null;
      nextPreview.current = null;
      setPreview(null);
      activeRequestIdRef.current = null;
      lastProgressPollAtRef.current = 0;
      setProgress(null);
    }
  }, []);

  const updateProgress = useCallback((next: ChatProgress | null, startedAt?: number) => {
    if (startedAt !== undefined) {
      if (startedAt < lastProgressPollAtRef.current) return;
      lastProgressPollAtRef.current = startedAt;
    }
    const normalized = normalizeChatProgress(next);
    if (
      activeRequestIdRef.current &&
      normalized &&
      normalized.requestId !== activeRequestIdRef.current
    ) {
      return;
    }
    setProgress((prev) => {
      if (prev?.requestId === normalized?.requestId && prev?.label === normalized?.label) {
        return prev;
      }
      return normalized;
    });
  }, []);

  useEffect(() => {
    if (!awaitingReply) return;
    // A disconnected tab may never see the server expire the turn.
    const timer = setTimeout(() => setWaiting(false), 180_000);
    return () => clearTimeout(timer);
  }, [awaitingReply, setWaiting]);

  const applyMessages = useCallback(
    (
      incoming: ChatMessage[],
      incremental: boolean,
      pending?: boolean,
      incomingProgress?: ChatProgress | null,
      pollStartedAt?: number,
    ) => {
      setMessages((prev) => {
        const accepted = new Set(incoming.filter((m) => m.role === "user").map((m) => m.requestId));
        const kept = incremental
          ? prev.filter((message) => !message.id.startsWith(LOCAL_MESSAGE_PREFIX) || !accepted.has(message.requestId))
          : prev.filter((message) => message.id.startsWith(LOCAL_MESSAGE_PREFIX) && !accepted.has(message.requestId));
        const next = mergeMessages(kept, incoming);
        const lastReal = [...next].reverse().find((message) => !message.id.startsWith(LOCAL_MESSAGE_PREFIX));
        lastIdRef.current = lastReal?.id ?? null;
        return next;
      });
      if (pending === true) {
        setWaiting(true);
        if (incomingProgress !== undefined) {
          updateProgress(incomingProgress, pollStartedAt);
        }
      } else if (pending === false && !localSendRef.current) {
        setWaiting(false);
      }
    },
    [setWaiting, updateProgress],
  );

  const loadMessages = useCallback(async (incremental: boolean) => {
    if (incremental && (loadingRef.current || waitLoop.current)) return;
    loadingRef.current = true;
    const sequence = ++generation.current;
    const pollStartedAt = Date.now();
    // A stalled mobile read would otherwise block every later poll.
    const controller = new AbortController();
    const deadline = setTimeout(() => controller.abort(), 20_000);
    try {
      const after = incremental && lastIdRef.current ? `?after=${encodeURIComponent(lastIdRef.current)}` : "";
      const res = await apiJson<ChatApiResult>(`/api/messages${after}`, { signal: controller.signal, headers: incremental ? { "x-nippon-poll": "1" } : {} });
      if (sequence !== generation.current) return;
      applyMessages(res.messages, incremental && !res.reset, res.pending, res.progress, pollStartedAt);
      if (typeof res.hasArchive === "boolean") setHasArchive(res.hasArchive);
      setError(null);
    } catch (err) {
      if (!incremental && sequence === generation.current) {
        setError(controller.signal.aborted ? "Chat refresh timed out. Check your connection."
          : err instanceof Error ? err.message : "Could not load chat.");
      }
    } finally {
      clearTimeout(deadline);
      if (sequence === generation.current) {
        loadingRef.current = false;
        setLoading(false);
      }
    }
  }, [applyMessages]);

  useEffect(() => {
    void loadMessages(false);
  }, [loadMessages]);

  useEffect(() => {
    let timer: ReturnType<typeof setInterval> | null = null;
    const start = () => {
      if (timer) return;
      timer = setInterval(() => {
        if (document.visibilityState === "visible") {
          void loadMessages(true);
        }
      }, awaitingReplyRef.current ? CHAT_PENDING_POLL_MS : CHAT_POLL_MS);
    };
    const stop = () => {
      if (!timer) return;
      clearInterval(timer);
      timer = null;
    };
    const onVis = () => {
      if (document.visibilityState === "visible") {
        void loadMessages(true);
        start();
      } else {
        stop();
      }
    };

    start();
    document.addEventListener("visibilitychange", onVis);
    return () => {
      stop();
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [loadMessages, awaitingReply]);

  useEffect(() => {
    if (!loading && (messages.length > 0 || archiveMessages.length > 0) && !initialScrolledRef.current) {
      initialScrolledRef.current = true;
      scrollToLatest();
    }
  }, [loading, messages.length, archiveMessages.length, scrollToLatest]);

  const runAction = async (action: ChatAction, messageId: string) => {
    const key = `${action.kind}:${action.itemId}`;
    try {
      if (action.kind === "confirm-change") {
        try {
          await apiJson("/api/messages/confirm", {
            method: "POST", body: JSON.stringify({ actionId: action.itemId, messageId }),
          });
          showToast("Trip updated");
          setDoneActions(prev => ({ ...prev, [key]: "Confirmed" }));
        } finally {
          void loadMessages(false);
        }
      } else if (action.kind === "undo-change") {
        const changeId = Number(action.itemId);
        if (!Number.isSafeInteger(changeId) || changeId < 1) {
          throw new Error("That change is no longer available.");
        }
        if (!(await undoChange(changeId))) return;
        setDoneActions((prev) => ({ ...prev, [key]: "Undone" }));
        return;
      } else if (action.kind === "restore") {
        await apiJson(`/api/ideas/${encodeURIComponent(action.itemId)}/restore`, {
          method: "POST",
        });
        setDoneActions((prev) => ({ ...prev, [key]: "Restored" }));
        showToast("Restored");
      } else if (action.kind === "undo-add") {
        await apiJson(`/api/ideas/${encodeURIComponent(action.itemId)}`, {
          method: "DELETE",
        });
        setDoneActions((prev) => ({ ...prev, [key]: "Undone" }));
        showToast("Removed");
      }
      void refresh();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Could not run action.", {
        tone: "error",
      });
    }
  };

  const expenseById = new Map(expenses.map((e) => [e.id, e]));
  const me = bootstrap?.me;
  const reviewDays = useMemo(() => {
    if (!bootstrap) return [];
    const { startDate, endDate } = bootstrap.trip;
    const format = new Intl.DateTimeFormat("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
    return buildJourney(bootstrap, bootstrap).days.filter(d => !(startDate && endDate) || (d.date >= startDate && d.date <= endDate))
      .map(({ date, items }) => {
        const hotel = items.find(i => i.kind === "hotel" && i.phase !== "out" && !i.stay.proposedStay);
        return { date, label: [format.format(new Date(date + "T12:00:00Z")), hotel?.label].filter(Boolean).join(" · ") };
      });
  }, [bootstrap]);
  const currentTrip = bootstrap ? displayTrip(bootstrap, bootstrap) : null;
  const visibleMessages = archiveVisible ? mergeMessages(archiveMessages, messages) : messages;
  // Pair by turn within the active private thread, never by position or
  // the most recent image. Group archives and optimistic uploads are excluded.
  const photos = useMemo(() => new Map(messages.filter(m => m.requestId && m.role === "user" && m.imageUrl &&
    m.author?.id === me?.id && !m.id.startsWith(LOCAL_MESSAGE_PREFIX)).map(m => [m.requestId, m])), [messages, me?.id]);
  const receipts = useChatReceipts(tripId, bootstrap, messages.findLast(m =>
    m.role === "assistant" && m.photoReview?.kind === "receipt" && photos.has(m.requestId))?.id);
  const selectedPhoto = photoPreview || manualTicket ? Array.from(photos.values()).find(m => m.id === (photoPreview?.id ?? manualTicket)) : undefined;
  const selectedDraft = selectedPhoto && messages.find(m => m.role === "assistant" && m.requestId === selectedPhoto.requestId)?.ticketDraft;
  function ticketSaved(id: string) {
    setManualTicket(undefined);
    setMessages(prev => prev.map(m => m.id === id ? { ...m, ticketSaved: true } : m));
    showToast("Ticket saved in Wallet");
    void refresh();
  }
  const canClearChat = messages.some((m) => !m.id.startsWith(LOCAL_MESSAGE_PREFIX));
  const tripDateText = (trip: { startDate?: string | null; endDate?: string | null; month?: number | null }) => {
    if (trip.startDate) {
      const formatted = formatDateRange(trip.startDate, trip.endDate ?? trip.startDate);
      if (formatted) return formatted.replace("–", " – ");
    }
    if (trip.month) {
      return monthLabel(trip.month) ?? null;
    }
    return null;
  };
  const currentTripDate = currentTrip ? tripDateText(currentTrip) : null;
  const isCurrentTripPast = currentTrip ? isTripChatArchived(currentTrip, today) : false;
  const canSwitchTrips = activeTrips.length + pastTrips.length > 1;

  const toggleArchive = async () => {
    if (archiveVisible) {
      setArchiveVisible(false);
      return;
    }
    if (archiveMessages.length === 0) {
      setArchiveLoading(true);
      try {
        const res = await apiJson<ChatApiResult>("/api/messages?archive=1");
        setArchiveMessages(res.messages);
        setArchiveVisible(true);
      } catch (err) {
        showToast(err instanceof Error ? err.message : "Could not load earlier group archive.", {
          tone: "error",
        });
      } finally {
        setArchiveLoading(false);
      }
      return;
    }
    setArchiveVisible(true);
  };

  const handleClearChat = async () => {
    if (clearingChat) return;
    setClearingChat(true);
    try {
      await apiJson<ChatApiResult>("/api/messages", { method: "DELETE" });
      generation.current++;
      loadingRef.current = false;
      setLoading(false);
      setMessages([]);
      setArchiveMessages([]);
      setArchiveVisible(false);
      lastIdRef.current = null;
      localSendRef.current = false;
      setWaiting(false);
      setClearConfirmOpen(false);
      showToast("Chat cleared");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Could not clear chat.", {
        tone: "error",
      });
    } finally {
      setClearingChat(false);
    }
  };

  return (
    <div className="chat-layout flex flex-1 flex-col">
      {currentTrip ? (
        <div
          ref={switcherRef}
          className="sticky z-30 border-b border-[var(--border)] bg-[var(--bg)]/95 backdrop-blur-md"
          style={{ top: "calc(var(--app-header-h) + var(--app-toast-h))" }}
        >
          <div className="relative mx-auto max-w-lg safe-x py-2">
            <div className="flex items-center justify-between gap-1.5 rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-2 py-1.5">
              <div className="flex min-w-0 items-center gap-2.5">
                <BotAvatar size={32} className="max-[359px]:hidden ring-2 ring-[var(--tokyo)]/40" />
                <div className="min-w-0 leading-tight">
                  <p className="flex items-center gap-1.5 truncate text-sm font-bold text-[var(--ink)]">
                    <span className="truncate">{currentTrip.name} chat</span>
                    {isCurrentTripPast ? (
                      <span className="shrink-0 rounded-full border border-[var(--border)] bg-[var(--surface-elevated)] px-2 py-0.5 text-[10px] font-semibold text-[var(--ink-muted)]">
                        Archived
                      </span>
                    ) : null}
                  </p>
                  {currentTripDate ? (
                    <p className="mt-0.5 truncate text-[11.5px] tabular-nums text-[var(--ink-muted)]">
                      {currentTripDate}
                    </p>
                  ) : null}
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                {canSwitchTrips ? (
                  <button
                    type="button"
                    aria-expanded={tripSwitcherOpen}
                    aria-haspopup="menu"
                    onClick={() => {
                      setClearConfirmOpen(false);
                      setPastTripsOpen(false);
                      setTripSwitcherOpen((prev) => !prev);
                    }}
                    className="inline-flex min-h-11 shrink-0 items-center gap-1 rounded-full border border-[var(--border)] bg-[var(--surface-elevated)] px-3 text-xs font-semibold text-[var(--ink)] transition active:scale-95"
                  >
                    <span>Switch</span>
                    <svg
                      viewBox="0 0 24 24"
                      className={`h-3.5 w-3.5 text-[var(--ink-muted)] transition-transform ${tripSwitcherOpen ? "rotate-180" : ""}`}
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.4"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <path d="m6 9 6 6 6-6" />
                    </svg>
                  </button>
                ) : null}
                <button
                  type="button"
                  disabled={clearingChat || !canClearChat || awaitingReply}
                  aria-label="Clear my chat"
                  aria-expanded={clearConfirmOpen}
                  title="Clear my chat"
                  onClick={() => {
                    setTripSwitcherOpen(false);
                    setPastTripsOpen(false);
                    setClearConfirmOpen((prev) => !prev);
                  }}
                  className="inline-flex size-11 shrink-0 items-center justify-center rounded-full border border-[var(--border)] bg-[var(--surface-elevated)] text-[var(--ink-muted)] transition hover:text-[var(--danger)] active:scale-95 disabled:opacity-40"
                >
                  <svg
                    viewBox="0 0 24 24"
                    className="h-4 w-4"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <path d="M3 6h18" />
                    <path d="M8 6V4h8v2" />
                    <path d="M19 6l-1 14H6L5 6" />
                  </svg>
                </button>
              </div>
            </div>

            {clearConfirmOpen ? (
              <div
                role="alertdialog"
                aria-label="Clear my chat"
                className="sheet-panel mt-2 rounded-2xl border border-[var(--danger)]/35 bg-[var(--surface)] p-3.5 shadow-lg"
              >
                <p className="text-xs leading-relaxed text-[var(--ink)]">
                  Clear your <strong>{currentTrip.name}</strong> chat? Your messages, private chat photos and summary will be deleted. Saved Wallet tickets, Trip Preferences, the trip plan and other members’ chats stay intact.
                </p>
                <div className="mt-3 flex items-center justify-end gap-2">
                  <button
                    type="button"
                    disabled={clearingChat || awaitingReply}
                    onClick={() => setClearConfirmOpen(false)}
                    className="min-h-[38px] rounded-xl border border-[var(--border)] bg-[var(--surface-elevated)] px-3.5 text-xs font-semibold text-[var(--ink)] active:scale-95 disabled:opacity-50"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={clearingChat || awaitingReply}
                    onClick={() => void handleClearChat()}
                    className="min-h-[38px] rounded-xl bg-[var(--danger)] px-3.5 text-xs font-bold text-white active:scale-95 disabled:opacity-50"
                  >
                    {clearingChat ? "Clearing…" : "Clear chat"}
                  </button>
                </div>
              </div>
            ) : null}

            {canSwitchTrips && tripSwitcherOpen ? (
              <div
                role="menu"
                aria-label="Switch trip chat"
                className="sheet-panel absolute inset-x-4 top-full z-40 mt-1.5 overflow-hidden rounded-2xl border border-[var(--border-strong)] bg-[var(--surface)] shadow-xl"
              >
                <div className="divide-y divide-[var(--border)]">
                  {activeTrips.length > 0 ? (
                    activeTrips.map((item) => {
                      const isCurrent = item.id === tripId;
                      const dateStr = tripDateText(item);
                      return (
                        <Link
                          key={item.id}
                          href={`/trips/${item.id}/chat`}
                          role="menuitem"
                          onClick={() => {
                            setTripSwitcherOpen(false);
                            setPastTripsOpen(false);
                          }}
                          className={`flex min-h-[50px] items-center justify-between gap-3 px-3.5 py-2.5 text-left transition active:bg-[var(--surface-elevated)] ${
                            isCurrent ? "bg-[var(--surface-elevated)]/60" : "hover:bg-[var(--surface-elevated)]/40"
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
                              aria-label="Current chat"
                            >
                              <path d="M20 6 9 17l-5-5" />
                            </svg>
                          ) : null}
                        </Link>
                      );
                    })
                  ) : (
                    <p className="px-3.5 py-3 text-xs text-[var(--ink-muted)]">No active trips</p>
                  )}
                </div>

                {pastTrips.length > 0 ? (
                  <div className="border-t border-[var(--border)] bg-[var(--surface-elevated)]/30">
                    <button
                      type="button"
                      aria-expanded={pastTripsOpen}
                      onClick={() => setPastTripsOpen((prev) => !prev)}
                      className="flex min-h-[44px] w-full items-center justify-between gap-2 px-3.5 py-2 text-left text-xs font-semibold text-[var(--ink-muted)] transition hover:bg-[var(--surface-elevated)]/60 hover:text-[var(--ink)]"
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
                          className={`h-3.5 w-3.5 transition-transform ${pastTripsOpen ? "rotate-180" : ""}`}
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

                    {pastTripsOpen ? (
                      <div className="divide-y divide-[var(--border)] border-t border-[var(--border)] bg-[var(--surface)]">
                        {pastTrips.map((item) => {
                          const isCurrent = item.id === tripId;
                          const dateStr = tripDateText(item);
                          return (
                            <Link
                              key={item.id}
                              href={`/trips/${item.id}/chat`}
                              role="menuitem"
                              onClick={() => {
                                setTripSwitcherOpen(false);
                                setPastTripsOpen(false);
                              }}
                              className={`flex min-h-[50px] items-center justify-between gap-3 px-3.5 py-2.5 text-left transition active:bg-[var(--surface-elevated)] ${
                                isCurrent ? "bg-[var(--surface-elevated)]/60" : "hover:bg-[var(--surface-elevated)]/40"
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
                                  aria-label="Current chat"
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
            ) : null}
          </div>
        </div>
      ) : null}

      <main ref={historyRef} className="chat-content flex flex-1 flex-col safe-x pt-3">

        {bootstrap?.status.llm === "demo" ? (
          <p className="mb-2 truncate text-xs text-[var(--ink-muted)]">
            <span className="font-bold text-[var(--ink)]">Demo assistant</span> · Ask about the trip or update the plan.
          </p>
        ) : null}

        {hasArchive ? (
          <div className="mb-3 flex justify-center">
            <button
              type="button"
              disabled={archiveLoading}
              onClick={() => void toggleArchive()}
              className="min-h-[36px] rounded-full border border-[var(--border)] bg-[var(--surface)] px-3.5 text-xs font-semibold text-[var(--ink-muted)] transition hover:text-[var(--ink)] active:scale-95 disabled:opacity-50"
            >
              {archiveLoading
                ? "Loading archive…"
                : archiveVisible
                  ? "Hide earlier group archive"
                  : "Show earlier group archive"}
            </button>
          </div>
        ) : null}

        {loading && messages.length === 0 ? (
          <div className="space-y-4 py-4" aria-busy="true">
            <div className="flex justify-center">
              <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-4 py-3">
                <WavingNekoLoader label="Opening chat…" sublabel="いらっしゃいませ" size={38} />
              </div>
            </div>
            <div className="space-y-3">
              <div className="h-14 w-3/4 animate-pulse rounded-2xl bg-[var(--surface)]" />
              <div className="ml-auto h-14 w-2/3 animate-pulse rounded-2xl bg-[var(--surface)]" />
            </div>
          </div>
        ) : error && messages.length === 0 ? (
          <div
            role="alert"
            className="rounded-2xl border border-[var(--danger)]/30 bg-[var(--danger-bg)] p-4 text-sm text-[var(--danger)]"
          >
            <p className="font-bold">Could not load chat</p>
            <p className="mt-1 text-xs">{error}</p>
            <button
              type="button"
              onClick={() => {
                setLoading(true);
                void loadMessages(false);
              }}
              className="mt-3 min-h-[44px] rounded-xl border border-[var(--danger)]/40 px-4 text-xs font-bold"
            >
              Retry
            </button>
          </div>
        ) : visibleMessages.length === 0 ? (
          <div className="my-auto flex flex-col items-center rounded-3xl border border-dashed border-[var(--border-strong)] bg-[var(--surface)] px-5 py-8 text-center">
            <WavingNekoIcon size={46} />
            <p className="mt-2.5 text-base font-bold text-[var(--ink)]">
              Private chat
            </p>
            <p className="mt-1 text-sm text-[var(--ink-muted)]">
              Ask about a booking or translate a menu. Trip edits are shared with your group.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {visibleMessages.map((msg) => {
              const isUser = msg.role === "user";
              const isMine = isUser && me && msg.author?.id === me.id;
              const linkedExpense = msg.expenseId ? expenseById.get(msg.expenseId) : undefined;
              const reviewPhoto = msg.photoReview && !isUser ? photos.get(msg.requestId) : undefined;
              const ticketPhoto = msg.ticketDraft && !isUser ? photos.get(msg.requestId) : undefined;

              return (
                <div
                  key={msg.id}
                  className={`flex flex-col ${isMine ? "items-end" : "items-start"}`}
                >
                  <div className="mb-1 flex items-center gap-1.5 px-1 text-[11px] font-semibold text-[var(--ink-muted)]">
                    {isUser ? (
                      <MemberAvatar id={msg.author?.id} name={msg.author?.name} photoUrl={msg.author?.photoUrl} size={18} />
                    ) : (
                      <BotAvatar size={20} />
                    )}
                    <span>
                      {isUser ? msg.author?.name ?? "Group member" : "Nippon HQ"}
                    </span>
                    {msg.isDemo && !isUser ? (
                      <span className="rounded-full border border-[var(--border)] bg-[var(--surface)] px-1.5 py-0.2 text-[10px] font-bold">
                        Demo
                      </span>
                    ) : null}
                    <span className="tabular-nums opacity-75">
                      {formatMessageTime(msg.createdAt)}
                    </span>
                  </div>

                  <div
                    className={`max-w-[92%] rounded-2xl px-3.5 py-2.5 text-[15px] leading-relaxed shadow-xs ${
                      isMine
                        ? "rounded-tr-md bg-[var(--ink)] text-[var(--bg)]"
                        : isUser
                          ? "rounded-tl-md border border-[var(--border)] bg-[var(--surface-elevated)] text-[var(--ink)]"
                          : "rounded-tl-md border border-[var(--border)] bg-[var(--surface)] text-[var(--ink)]"
                    }`}
                  >
                    {msg.imageUrl ? (
                      <button
                        type="button"
                        onClick={(event) => {
                          if (msg.imageUrl) setPhotoPreview({ url: msg.imageUrl, id: msg.id, opener: event.currentTarget });
                        }}
                        className="mb-2 block aspect-[4/3] w-[260px] max-w-[65vw] overflow-hidden rounded-xl border border-black/10 bg-[var(--surface-elevated)]"
                        aria-label="View full photo"
                        aria-haspopup="dialog"
                      >
                        <LazyThumb
                          src={msg.imageUrl}
                          alt="Uploaded trip photo"
                          width={260}
                          height={195}
                        />
                      </button>
                    ) : null}

                    {reviewPhoto && bootstrap && msg.photoReview?.kind === "bookings" &&
                      msg.photoReview.items.map((booking, i) => <ChatBookingReview key={i} booking={booking} data={bootstrap} />)}
                    {reviewPhoto && bootstrap && msg.photoReview?.kind === "receipt" &&
                      <ChatReceiptReview trip={tripId} photo={reviewPhoto} review={msg.photoReview} inventory={receipts} />}
                    {msg.text && !reviewPhoto && !ticketPhoto?.ticketSaved ? <ChatMarkdown text={msg.text} /> : null}
                    {bootstrap && msg.role === "assistant" && msg.placeReview &&
                      <ChatPlaceReview review={msg.placeReview} days={reviewDays} confirm={async choice => {
                        try {
                          const result = await apiJson<{ receipt: string }>("/api/messages/confirm", {
                            method: "POST", body: JSON.stringify({ messageId: msg.id, ...choice }),
                          });
                          void refresh();
                          return result.receipt;
                        } finally { void loadMessages(false); }
                      }} />}
                    {reviewPhoto && msg.ticketDraft?.live && <p className="text-sm">Use the issuer’s app for this live code.</p>}
                    {ticketPhoto && bootstrap && <ChatTicketCard data={bootstrap} trip={tripId} photo={ticketPhoto}
                      draft={msg.ticketDraft} onSaved={() => ticketSaved(ticketPhoto.id)} />}

                    {msg.replyFailure ? <p role="alert" className="mt-2 text-sm">{msg.replyFailure}</p> : null}
                    {msg.actions.length > 0 ? (
                      <div className="mt-2.5 flex flex-wrap gap-2">
                        {msg.actions.map((action) => {
                          const key = `${action.kind}:${action.itemId}`;
                          const done = doneActions[key];
                          if (action.kind === "field-guide") {
                            const target = guideDestination(action.itemId, tripId, true);
                            if (msg.role !== "assistant" || (!target && action.itemId !== "index")) return null;
                            const style = "inline-flex min-h-11 items-center rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3.5 text-sm font-semibold";
                            return (
                              <div key={key} className="flex flex-wrap gap-2">
                                {target && action.itemId !== "chat" &&
                                  <a className={style} href={target.href}>{target.label}</a>}
                                <a className={style} href={guideHref(tripId, action.itemId)}>Field Guide</a>
                              </div>
                            );
                          }
                          if (action.kind === "confirm-change") return (
                            <div key={key} className="w-full min-w-0 rounded-xl border border-[var(--border)] bg-[var(--bg)] p-3">
                              <p className="whitespace-pre-line break-words text-sm text-[var(--ink)]">{action.label}</p>
                              <button type="button" disabled={Boolean(done)} onClick={() => void runAction(action, msg.id)}
                                className="mt-2 min-h-11 rounded-xl bg-[var(--tokyo)] px-3 text-sm font-bold text-white disabled:opacity-50">
                                {done ?? "Confirm trip change"}
                              </button>
                            </div>
                          );
                          return (
                            <button
                              key={key}
                              type="button"
                              disabled={Boolean(done)}
                              onClick={() => void runAction(action, msg.id)}
                              className="min-h-[44px] rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3.5 text-xs font-bold text-[var(--ink)] disabled:opacity-50"
                            >
                              {done ?? action.label}
                            </button>
                          );
                        })}
                      </div>
                    ) : null}
                  </div>

                  {msg.expenseId ? (
                    <LegacyExpenseChip
                      expenseId={msg.expenseId}
                      expense={linkedExpense}
                      tripId={tripId}
                    />
                  ) : null}
                </div>
              );
            })}
          </div>
        )}
        {/* Announce the wait once, without reading every stage or streamed fragment. */}
        <span className="sr-only" role="status">{awaitingReply && !preview?.text ? "Waiting for a reply" : ""}</span>
        {awaitingReply ? (
          <div className="mt-3 flex flex-col items-start">
            <div className="mb-1 flex items-center gap-1.5 px-1 text-[11px] font-semibold text-[var(--ink-muted)]">
              <BotAvatar size={20} />
              <span>Nippon HQ</span>
            </div>
            {preview?.text ? (
              <div data-chat-preview className="min-w-0 max-w-[92%] rounded-2xl rounded-tl-md border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2.5 text-[15px] leading-relaxed text-[var(--ink)] shadow-xs [overflow-wrap:anywhere]">
                <ChatMarkdown text={preview.text} preview />
              </div>
            ) : (
              <div className="flex max-w-[92%] items-center gap-2.5 rounded-2xl rounded-tl-md border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2.5 text-[15px] text-[var(--ink)] shadow-xs">
                <ChatWaiting stage={preview?.label ?? null} progress={progress} />
              </div>
            )}
          </div>
        ) : null}
      </main>

      <div
        ref={composerRef}
        className="chat-composer fixed inset-x-0 z-30 border-t border-[var(--border)] bg-[var(--bg)]/95 backdrop-blur-md"
      >
        <ChatComposer
          placeholder={isCurrentTripPast ? "Ask about this archived trip" : "Ask about this trip"}
          key={tripId}
          waiting={awaitingReply || clearingChat || clearConfirmOpen}
          onMeasure={(requestId, start) => {
            if (activeRequestIdRef.current === requestId) measurement.current = { requestId, start, first: false };
          }}
          onSendStart={(draft) => {
            measurement.current = null;
            waitLoop.current = true;
            followReply.current = true;
            if (!loading) {
              generation.current++;
              loadingRef.current = false;
            }
            const local: ChatMessage = {
              id: `${LOCAL_MESSAGE_PREFIX}${draft.requestId}`,
              requestId: draft.requestId,
              author: me ? { id: me.id, name: me.name, photoUrl: me.photoUrl } : null,
              role: "user",
              text: draft.text,
              imageUrl: draft.imageUrl,
              expenseId: null,
              actions: [],
              isDemo: false,
              createdAt: new Date().toISOString(),
            };
            setMessages((prev) => [...prev.filter((message) => !message.id.startsWith(LOCAL_MESSAGE_PREFIX)), local]);
            activeRequestIdRef.current = draft.requestId;
            lastProgressPollAtRef.current = 0;
            setProgress(null);
            localSendRef.current = true;
            setWaiting(true);
          }}
          onAccepted={(accepted) => {
            localSendRef.current = false;
            applyMessages(accepted, true, true);
          }}
          onPreview={(id, value) => {
            if (id !== activeRequestIdRef.current || !awaitingReplyRef.current) return;
            nextPreview.current = value;
            if (frame.current === null) {
              frame.current = requestAnimationFrame(() => {
                frame.current = null;
                if (activeRequestIdRef.current === id) setPreview(nextPreview.current);
              });
            }
          }}
          onProgress={(nextProgress, startedAt) => {
            if (awaitingReplyRef.current) {
              updateProgress(nextProgress, startedAt ?? Date.now());
            }
          }}
          onSent={(sent) => {
            waitLoop.current = false;
            localSendRef.current = false;
            setMessages((prev) => prev.filter((message) => !message.id.startsWith(LOCAL_MESSAGE_PREFIX)));
            applyMessages(sent, sent.length > 0, false, null);
            // A typed acceptance can consume the preceding preview button.
            const reviewed = messages.slice(-3).some(m => m.actions.some(a => a.kind === "confirm-change")) &&
              sent.some(m => m.actions.some(a => a.kind === "undo-change"));
            void loadMessages(!reviewed);
          }}
          onSendFailed={() => {
            measurement.current = null;
            waitLoop.current = false;
            localSendRef.current = false;
            setMessages((prev) => prev.filter((message) => !message.id.startsWith(LOCAL_MESSAGE_PREFIX)));
            setWaiting(false);
          }}
        />

      </div>

      {manualTicket && selectedPhoto && bootstrap && <ChatTicketCard data={bootstrap} trip={tripId} photo={selectedPhoto}
        draft={selectedDraft || undefined} onSaved={() => ticketSaved(selectedPhoto.id)} onClose={() => setManualTicket(undefined)} />}
      {photoPreview ? (
        <DocumentViewer
          onAddTicket={selectedPhoto && !selectedPhoto.ticketSaved && !selectedDraft?.live ? () => {
            setManualTicket(selectedPhoto.id);
            setPhotoPreview(null);
          } : undefined}
          documents={[
            {
              id: photoPreview.url,
              name: "Chat photo",
              mime: "image/jpeg",
              url: photoPreview.url,
            },
          ]}
          opener={photoPreview.opener}
          onClose={() => setPhotoPreview(null)}
        />
      ) : null}
    </div>
  );
}

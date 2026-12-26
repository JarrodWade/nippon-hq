"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import type { ChatAction, ChatMessage, Expense } from "@/lib/contract";
import { apiJson } from "./api";
import { ChatComposer } from "./ChatComposer";
import type { ChatApiResult, TripMemoryFact } from "./chat-wait";
import { DocumentViewer } from "./DocumentViewer";
import { LazyThumb } from "./LazyThumb";
import { DarumaLoader, WavingNekoIcon, WavingNekoLoader } from "./icons/JapanUIElements";
import { MemberAvatar } from "./MemberAvatar";
import { SafeLinkedText } from "./StationBadge";
import { preferredScrollBehavior } from "./scroll-behavior";
import { useTrip } from "./TripProvider";

const CHAT_POLL_MS = 4000;
const CHAT_PENDING_POLL_MS = 1000;
const LOCAL_MESSAGE_PREFIX = "local-";

function formatMessageTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return new Intl.DateTimeFormat("en-US", {
    hour: "numeric",
    minute: "2-digit",
  }).format(d);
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

function scrollToLatest(behavior: ScrollBehavior) {
  window.scrollTo({ top: document.documentElement.scrollHeight, behavior });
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
  const amount =
    expense && expense.payload.totalJpy > 0
      ? `¥${Math.trunc(expense.payload.totalJpy).toLocaleString("en-US")}`
      : null;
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

export function ChatView({
  initialMessages,
}: {
  initialMessages?: ChatMessage[];
}) {
  const { bootstrap, expenses, refresh, showToast, undoChange } = useTrip();
  const { tripId } = useParams<{ tripId: string }>();
  const [messages, setMessages] = useState<ChatMessage[]>(() => initialMessages ?? []);
  const [loading, setLoading] = useState(!initialMessages);
  const [error, setError] = useState<string | null>(null);
  const [doneActions, setDoneActions] = useState<Record<string, string>>({});
  const [photoPreview, setPhotoPreview] = useState<{ url: string; opener: HTMLElement } | null>(null);
  const [keyboardOffset, setKeyboardOffset] = useState(0);
  const [composerHeight, setComposerHeight] = useState(65);
  const [awaitingReply, setAwaitingReply] = useState(false);
  const [memory, setMemory] = useState<TripMemoryFact[]>([]);
  const [hasArchive, setHasArchive] = useState(false);
  const [archiveMessages, setArchiveMessages] = useState<ChatMessage[]>([]);
  const lastIdRef = useRef<string | null>(null);
  const composerRef = useRef<HTMLDivElement | null>(null);
  const viewportInsetRef = useRef<number | null>(null);
  const initialScrolledRef = useRef(false);
  const awaitingReplyRef = useRef(false);
  const localSendRef = useRef(false);

  useLayoutEffect(() => {
    const composer = composerRef.current;
    if (!composer) return;
    const measure = () => setComposerHeight(composer.offsetHeight);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(composer);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    const update = () => {
      const offset = window.innerHeight - viewport.height - viewport.offsetTop;
      setKeyboardOffset(viewport.scale === 1 && offset > 40 ? offset : 0);
    };
    update();
    viewport.addEventListener("resize", update);
    viewport.addEventListener("scroll", update);
    return () => {
      viewport.removeEventListener("resize", update);
      viewport.removeEventListener("scroll", update);
    };
  }, []);

  useLayoutEffect(() => {
    const composer = composerRef.current;
    if (!composer) return;
    const inset = composerHeight + (keyboardOffset || parseFloat(getComputedStyle(composer).bottom));
    const previousInset = viewportInsetRef.current;
    viewportInsetRef.current = inset;
    if (previousInset === null || inset <= previousInset) return;

    const previousScrollEnd = document.documentElement.scrollHeight - window.innerHeight - (inset - previousInset);
    if (window.scrollY >= previousScrollEnd - 24) scrollToLatest("instant");
  }, [composerHeight, keyboardOffset]);

  const setWaiting = useCallback((pending: boolean) => {
    awaitingReplyRef.current = pending;
    setAwaitingReply(pending);
  }, []);

  useEffect(() => {
    if (!awaitingReply) return;
    // A disconnected tab may never see the server expire the turn.
    const timer = setTimeout(() => setWaiting(false), 180_000);
    return () => clearTimeout(timer);
  }, [awaitingReply, setWaiting]);

  const applyMessages = useCallback((incoming: ChatMessage[], incremental: boolean, pending?: boolean) => {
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
    } else if (pending === false && !localSendRef.current) {
      setWaiting(false);
    }
  }, [setWaiting]);

  const loadMessages = useCallback(async (incremental: boolean) => {
    try {
      const after = incremental && lastIdRef.current ? `?after=${encodeURIComponent(lastIdRef.current)}` : "";
      const res = await apiJson<ChatApiResult>(`/api/messages${after}`);
      applyMessages(res.messages, incremental, res.pending);
      if (res.memory) setMemory(res.memory);
      if (typeof res.hasArchive === "boolean") setHasArchive(res.hasArchive);
      setError(null);
    } catch (err) {
      if (!incremental) {
        setError(err instanceof Error ? err.message : "Could not load chat.");
      }
    } finally {
      setLoading(false);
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
      scrollToLatest("instant");
    }
  }, [loading, messages.length, archiveMessages.length]);

  const runAction = async (action: ChatAction) => {
    const key = `${action.kind}:${action.itemId}`;
    try {
      if (action.kind === "undo-change") {
        const changeId = Number(action.itemId);
        if (!Number.isSafeInteger(changeId) || changeId < 1) {
          throw new Error("That change is no longer available.");
        }
        await undoChange(changeId);
        setDoneActions((prev) => ({ ...prev, [key]: "Undone" }));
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
  const visibleMessages = mergeMessages(archiveMessages, messages);

  useEffect(() => {
    if (!hasArchive) return;
    void apiJson<ChatApiResult>("/api/messages?archive=1")
      .then((res) => setArchiveMessages(res.messages))
      .catch(() => undefined);
  }, [hasArchive]);

  return (
    <div
      className="chat-layout flex flex-1 flex-col"
      data-keyboard-open={keyboardOffset > 0 ? true : undefined}
      style={{
        "--chat-composer-h": `${composerHeight}px`,
        "--chat-keyboard-offset": `${keyboardOffset}px`,
      } as CSSProperties}
    >
      <main className="chat-content flex flex-1 flex-col safe-x pt-3">
        {bootstrap?.status.llm === "demo" ? (
          <p className="mb-2 truncate text-xs text-[var(--ink-muted)]">
            <span className="font-bold text-[var(--ink)]">Demo assistant</span> · Ask about the trip or update the plan.
          </p>
        ) : null}

        {memory.length > 0 ? (
          <section className="mb-3 rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-3.5 py-3">
            <p className="text-xs font-bold text-[var(--ink)]">Trip memory</p>
            <ul className="mt-1.5 space-y-1">
              {memory.map((row) => (
                <li key={row.id} className="text-sm text-[var(--ink)]">
                  {row.fact}
                  <span className="text-[var(--ink-muted)]"> · {row.saidBy}</span>
                </li>
              ))}
            </ul>
          </section>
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
            <p className="mt-2.5 text-base font-bold text-[var(--ink)]">Start a conversation</p>
            <p className="mt-1 text-sm text-[var(--ink-muted)]">
              Ask about a city, translate a menu, or update the plan.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {visibleMessages.map((msg) => {
              const isUser = msg.role === "user";
              const isMine = isUser && me && msg.author?.id === me.id;
              const linkedExpense = msg.expenseId ? expenseById.get(msg.expenseId) : undefined;

              return (
                <div
                  key={msg.id}
                  className={`flex flex-col ${isMine ? "items-end" : "items-start"}`}
                >
                  <div className="mb-1 flex items-center gap-1.5 px-1 text-[11px] font-semibold text-[var(--ink-muted)]">
                    {isUser ? <MemberAvatar id={msg.author?.id} name={msg.author?.name} photoUrl={msg.author?.photoUrl} size={18} /> : null}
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
                          if (msg.imageUrl) setPhotoPreview({ url: msg.imageUrl, opener: event.currentTarget });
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

                    {msg.text ? (
                      <p className="whitespace-pre-wrap break-words">
                        <SafeLinkedText text={msg.text} />
                      </p>
                    ) : null}

                    {msg.replyFailure ? <p role="alert" className="mt-2 text-sm">{msg.replyFailure}</p> : null}
                    {msg.actions.length > 0 ? (
                      <div className="mt-2.5 flex flex-wrap gap-2">
                        {msg.actions.map((action) => {
                          const key = `${action.kind}:${action.itemId}`;
                          const done = doneActions[key];
                          return (
                            <button
                              key={key}
                              type="button"
                              disabled={Boolean(done)}
                              onClick={() => void runAction(action)}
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
            {awaitingReply ? (
              <div className="flex flex-col items-start" aria-live="polite" aria-busy="true">
                <div className="mb-1 flex items-center gap-1.5 px-1 text-[11px] font-semibold text-[var(--ink-muted)]">
                  <span>Nippon HQ</span>
                </div>
                <div className="flex max-w-[92%] items-center gap-2.5 rounded-2xl rounded-tl-md border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2.5 text-[15px] text-[var(--ink)] shadow-xs">
                  <DarumaLoader label="Thinking…" sublabel="考え中…" size={28} />
                </div>
              </div>
            ) : null}
          </div>
        )}
        {awaitingReply && (loading || messages.length === 0 || error) ? (
          <div className="mt-3 flex items-center gap-2.5 rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2.5 text-sm text-[var(--ink)]" aria-live="polite" aria-busy="true">
            <DarumaLoader label="Thinking…" sublabel="考え中…" size={26} />
          </div>
        ) : null}
      </main>

      <div
        ref={composerRef}
        className="chat-composer fixed inset-x-0 z-30 border-t border-[var(--border)] bg-[var(--bg)]/95 backdrop-blur-md"
      >
        <ChatComposer
          waiting={awaitingReply}
          onSendStart={(draft) => {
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
            localSendRef.current = true;
            setWaiting(true);
            setTimeout(() => {
              scrollToLatest(preferredScrollBehavior());
            }, 60);
          }}
          onAccepted={(accepted) => {
            localSendRef.current = false;
            applyMessages(accepted, true, true);
          }}
          onSent={(sent) => {
            localSendRef.current = false;
            setMessages((prev) => prev.filter((message) => !message.id.startsWith(LOCAL_MESSAGE_PREFIX)));
            applyMessages(sent, true, false);
            void loadMessages(true);
            setTimeout(() => {
              scrollToLatest(preferredScrollBehavior());
            }, 60);
          }}
          onSendFailed={() => {
            localSendRef.current = false;
            setMessages((prev) => prev.filter((message) => !message.id.startsWith(LOCAL_MESSAGE_PREFIX)));
            setWaiting(false);
          }}
        />

      </div>

      {photoPreview ? (
        <DocumentViewer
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

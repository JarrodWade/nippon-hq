"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { ChatAction, ChatMessage } from "@/lib/contract";
import { apiJson } from "./api";
import { ChatComposer } from "./ChatComposer";
import type { ChatApiResult, TripMemoryFact } from "./chat-wait";
import { ExpenseCard } from "./ExpenseCard";
import { MemberAvatar } from "./MemberAvatar";
import { SafeLinkedText } from "./StationBadge";
import { useTrip } from "./TripProvider";
import { WorkingSpinner } from "./WorkingSpinner";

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

export function ChatView() {
  const { bootstrap, expenses, refresh, showToast, undoChange } = useTrip();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [doneActions, setDoneActions] = useState<Record<string, string>>({});
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);
  const [awaitingReply, setAwaitingReply] = useState(false);
  const [memory, setMemory] = useState<TripMemoryFact[]>([]);
  const [hasArchive, setHasArchive] = useState(false);
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [archiveMessages, setArchiveMessages] = useState<ChatMessage[]>([]);
  const lastIdRef = useRef<string | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const initialScrolledRef = useRef(false);
  const awaitingReplyRef = useRef(false);
  const localSendRef = useRef(false);

  const setWaiting = useCallback((pending: boolean) => {
    awaitingReplyRef.current = pending;
    setAwaitingReply(pending);
  }, []);

  const applyMessages = useCallback((incoming: ChatMessage[], incremental: boolean, pending?: boolean) => {
    setMessages((prev) => {
      const incomingHasUser = incoming.some((message) => message.role === "user");
      const kept = incremental
        ? prev.filter((message) => !message.id.startsWith(LOCAL_MESSAGE_PREFIX) || !incomingHasUser)
        : [];
      const next = incremental ? mergeMessages(kept, incoming) : incoming;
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
    if (!loading && messages.length > 0 && !initialScrolledRef.current) {
      initialScrolledRef.current = true;
      bottomRef.current?.scrollIntoView({ behavior: "instant" });
    }
  }, [loading, messages.length]);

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
  const visibleMessages = archiveOpen ? archiveMessages : messages;

  const openArchive = async () => {
    try {
      const res = await apiJson<ChatApiResult>("/api/messages?archive=1");
      setArchiveMessages(res.messages);
      setArchiveOpen(true);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Could not load the earlier group chat.", { tone: "error" });
    }
  };

  return (
    <>
      <main className="flex flex-1 flex-col safe-x pt-3 pb-28">
        {bootstrap?.status.llm === "demo" ? (
          <p className="mb-2 truncate text-xs text-[var(--ink-muted)]">
            <span className="font-bold text-[var(--ink)]">Demo assistant</span> · Ask about the trip or draft an expense.
          </p>
        ) : null}

        <div className="mb-3 flex flex-wrap items-center gap-2">
          <p className="text-xs text-[var(--ink-muted)]">
            {archiveOpen ? "Earlier group chat · read only" : "Your private chat on this trip"}
          </p>
          {hasArchive ? (
            <button
              type="button"
              onClick={() => {
                if (archiveOpen) setArchiveOpen(false);
                else void openArchive();
              }}
              className="min-h-[44px] rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 text-xs font-bold text-[var(--ink)]"
            >
              {archiveOpen ? "Back to my chat" : "Earlier group chat"}
            </button>
          ) : null}
        </div>

        {!archiveOpen && memory.length > 0 ? (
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
          <div className="space-y-3" aria-busy="true">
            {Array.from({ length: 3 }).map((_, i) => (
              <div
                key={i}
                className={`h-16 w-4/5 animate-pulse rounded-2xl bg-[var(--surface)] ${
                  i % 2 === 1 ? "ml-auto" : ""
                }`}
              />
            ))}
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
          <div className="my-auto rounded-3xl border border-dashed border-[var(--border-strong)] bg-[var(--surface)] px-5 py-8 text-center">
            <p className="text-base font-bold text-[var(--ink)]">{archiveOpen ? "No earlier group chat" : "No messages yet"}</p>
            <p className="mt-1 text-sm text-[var(--ink-muted)]">
              {archiveOpen
                ? "This trip has no saved group chat from before private chats."
                : "Ask about a city, add an activity, or log an expense below."}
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
                        onClick={() => setLightboxUrl(msg.imageUrl)}
                        className="mb-2 block overflow-hidden rounded-xl border border-black/10"
                        aria-label="View full photo"
                      >
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={msg.imageUrl}
                          alt="Uploaded receipt or trip photo"
                          className="max-h-64 w-full max-w-[260px] object-cover"
                        />
                      </button>
                    ) : null}

                    {msg.text ? (
                      <p className="whitespace-pre-wrap break-words">
                        <SafeLinkedText text={msg.text} />
                      </p>
                    ) : null}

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
                    <div className="mt-2 w-full">
                      <ExpenseCard expense={linkedExpense} expenseId={msg.expenseId} />
                    </div>
                  ) : null}
                </div>
              );
            })}
            {!archiveOpen && awaitingReply ? (
              <div className="flex flex-col items-start" aria-live="polite" aria-busy="true">
                <div className="mb-1 flex items-center gap-1.5 px-1 text-[11px] font-semibold text-[var(--ink-muted)]">
                  <span>Nippon HQ</span>
                </div>
                <div className="flex max-w-[92%] items-center gap-2.5 rounded-2xl rounded-tl-md border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2.5 text-[15px] text-[var(--ink)] shadow-xs">
                  <WorkingSpinner className="h-4 w-4 shrink-0 rounded-full border-2 border-[var(--tokyo)] border-t-transparent" />
                  <span>Thinking…</span>
                </div>
              </div>
            ) : null}
            <div ref={bottomRef} />
          </div>
        )}
        {!archiveOpen && awaitingReply && (loading || messages.length === 0 || error) ? (
          <div className="mt-3 flex items-center gap-2.5 rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2.5 text-sm text-[var(--ink)]" aria-live="polite" aria-busy="true">
            <WorkingSpinner className="h-4 w-4 shrink-0 rounded-full border-2 border-[var(--tokyo)] border-t-transparent" />
            <span>Thinking…</span>
          </div>
        ) : null}
      </main>

      {archiveOpen ? null : (
      <ChatComposer
        waiting={awaitingReply}
        onSendStart={(draft) => {
          const local: ChatMessage = {
            id: `${LOCAL_MESSAGE_PREFIX}${Date.now()}`,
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
            bottomRef.current?.scrollIntoView({ behavior: "smooth" });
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
            bottomRef.current?.scrollIntoView({ behavior: "smooth" });
          }, 60);
        }}
        onSendFailed={() => {
          localSendRef.current = false;
          setMessages((prev) => prev.filter((message) => !message.id.startsWith(LOCAL_MESSAGE_PREFIX)));
          setWaiting(false);
        }}
      />
      )}

      {lightboxUrl ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Photo preview"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/90 p-4"
          onClick={() => setLightboxUrl(null)}
        >
          <button
            type="button"
            onClick={() => setLightboxUrl(null)}
            aria-label="Close photo preview"
            className="fixed right-4 inline-flex h-11 w-11 items-center justify-center rounded-full bg-white/15 text-xl font-bold text-white"
            style={{ top: "calc(1rem + var(--app-safe-top))" }}
          >
            ×
          </button>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={lightboxUrl}
            alt="Full size uploaded photo"
            className="max-h-[85dvh] max-w-full rounded-2xl object-contain"
            onClick={(e) => e.stopPropagation()}
          />
        </div>
      ) : null}
    </>
  );
}

"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { ChatAction, ChatMessage } from "@/lib/contract";
import { apiJson } from "./api";
import { ChatComposer } from "./ChatComposer";
import { ExpenseCard } from "./ExpenseCard";
import { MemberAvatar } from "./MemberAvatar";
import { SafeLinkedText } from "./StationBadge";
import { useTrip } from "./TripProvider";

const CHAT_POLL_MS = 4000;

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
  const { bootstrap, expenses, refresh, showToast, openFindPlaces, requireMember, undoChange } = useTrip();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [doneActions, setDoneActions] = useState<Record<string, string>>({});
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);
  const lastIdRef = useRef<string | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const initialScrolledRef = useRef(false);

  const loadMessages = useCallback(async (incremental: boolean) => {
    try {
      const after = incremental && lastIdRef.current ? `?after=${encodeURIComponent(lastIdRef.current)}` : "";
      const res = await apiJson<{ messages: ChatMessage[] }>(`/api/messages${after}`);
      setMessages((prev) => {
        const next = incremental ? mergeMessages(prev, res.messages) : res.messages;
        lastIdRef.current = next[next.length - 1]?.id ?? null;
        return next;
      });
      setError(null);
    } catch (err) {
      if (!incremental) {
        setError(err instanceof Error ? err.message : "Could not load chat.");
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadMessages(false);

    let timer: ReturnType<typeof setInterval> | null = null;
    const start = () => {
      if (timer) return;
      timer = setInterval(() => {
        if (document.visibilityState === "visible") {
          void loadMessages(true);
        }
      }, CHAT_POLL_MS);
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
  }, [loadMessages]);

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

  return (
    <>
      <main className="flex flex-1 flex-col safe-x pt-3 pb-28">
        <div className="mb-3 flex items-center justify-between gap-2">
          {bootstrap?.status.llm === "demo" ? (
            <div className="min-w-0 flex-1 rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2 text-xs text-[var(--ink-muted)]">
              <span className="font-bold text-[var(--ink)]">Demo assistant</span> · Answers questions about cities, adds ideas, and drafts expenses from notes. Photos open a blank draft.
            </div>
          ) : (
            <span />
          )}
          <button
            type="button"
            onClick={() => {
              if (!requireMember()) return;
              openFindPlaces(bootstrap?.cities[0]?.id ?? null);
            }}
            className="inline-flex min-h-[44px] shrink-0 items-center rounded-full border border-[var(--border)] px-3 text-xs font-semibold text-[var(--ink)]"
          >
            Find places
          </button>
        </div>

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
        ) : messages.length === 0 ? (
          <div className="my-auto rounded-3xl border border-dashed border-[var(--border-strong)] bg-[var(--surface)] px-5 py-8 text-center">
            <p className="text-base font-bold text-[var(--ink)]">No messages yet</p>
            <p className="mt-1 text-sm text-[var(--ink-muted)]">
              Ask about a city, add an idea, or log an expense below.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {messages.map((msg) => {
              const isUser = msg.role === "user";
              const isMine = isUser && me && msg.author?.id === me.id;
              const linkedExpense = msg.expenseId ? expenseById.get(msg.expenseId) : undefined;

              return (
                <div
                  key={msg.id}
                  className={`flex flex-col ${isMine ? "items-end" : "items-start"}`}
                >
                  <div className="mb-1 flex items-center gap-1.5 px-1 text-[11px] font-semibold text-[var(--ink-muted)]">
                    {isUser ? <MemberAvatar name={msg.author?.name} size={18} /> : null}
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
                              className="min-h-[40px] rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3.5 text-xs font-bold text-[var(--ink)] disabled:opacity-50"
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
            <div ref={bottomRef} />
          </div>
        )}
      </main>

      <ChatComposer
        onSent={(sent) => {
          setMessages((prev) => {
            const next = mergeMessages(prev, sent);
            lastIdRef.current = next[next.length - 1]?.id ?? null;
            return next;
          });
          setTimeout(() => {
            bottomRef.current?.scrollIntoView({ behavior: "smooth" });
          }, 60);
        }}
      />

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
            className="fixed top-4 right-4 inline-flex h-11 w-11 items-center justify-center rounded-full bg-white/15 text-xl font-bold text-white safe-top"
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

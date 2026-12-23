"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { MESSAGE_TEXT_MAX, type ChatMessage } from "@/lib/contract";
import { apiJson } from "./api";
import { requestRoundedLocation } from "./location";
import { prepareReceiptPhoto } from "./photo";
import { useTrip } from "./TripProvider";

type PhotoDraft = {
  file: File;
  previewUrl: string;
};

export function ChatComposer({
  placeholder = "Ask or log an expense",
  onSent,
}: {
  placeholder?: string;
  onSent?: (messages: ChatMessage[]) => void;
}) {
  const { requireMember, refresh, refreshExpenses } = useTrip();
  const [text, setText] = useState("");
  const [photo, setPhoto] = useState<PhotoDraft | null>(null);
  const [preparingPhoto, setPreparingPhoto] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [keyboardOffset, setKeyboardOffset] = useState(0);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const update = () => {
      const offset = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
      setKeyboardOffset(offset > 40 ? offset : 0);
    };
    update();
    vv.addEventListener("resize", update);
    vv.addEventListener("scroll", update);
    return () => {
      vv.removeEventListener("resize", update);
      vv.removeEventListener("scroll", update);
    };
  }, []);

  useEffect(() => {
    return () => {
      if (photo?.previewUrl) URL.revokeObjectURL(photo.previewUrl);
    };
  }, [photo]);

  const resizeTextarea = (el: HTMLTextAreaElement | null) => {
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 120)}px`;
  };

  const handleFileChange = async (file: File | null) => {
    if (!file) return;
    setError(null);
    setPreparingPhoto(true);
    try {
      const prepared = await prepareReceiptPhoto(file);
      const previewUrl = URL.createObjectURL(prepared);
      setPhoto((prev) => {
        if (prev?.previewUrl) URL.revokeObjectURL(prev.previewUrl);
        return { file: prepared, previewUrl };
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not process that photo.");
    } finally {
      setPreparingPhoto(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const clearPhoto = () => {
    setPhoto((prev) => {
      if (prev?.previewUrl) URL.revokeObjectURL(prev.previewUrl);
      return null;
    });
  };

  const handleSubmit = async (e?: FormEvent) => {
    if (e) e.preventDefault();
    if (sending || preparingPhoto) return;
    if (!requireMember()) return;

    const trimmed = text.trim();
    if (!trimmed && !photo) return;
    if (trimmed.length > MESSAGE_TEXT_MAX) {
      setError(`Message is too long (${trimmed.length.toLocaleString("en-US")} / ${MESSAGE_TEXT_MAX.toLocaleString("en-US")} characters).`);
      return;
    }

    setSending(true);
    setError(null);
    try {
      const form = new FormData();
      if (trimmed) form.append("text", trimmed);
      if (photo) form.append("image", photo.file, photo.file.name);
      form.append("timeZone", Intl.DateTimeFormat().resolvedOptions().timeZone);
      try {
        const here = await requestRoundedLocation(5000, 120000);
        form.append("latitude", String(here.latitude));
        form.append("longitude", String(here.longitude));
      } catch {
        // Chat still goes out when location is off. The assistant is told none was shared.
      }

      const res = await apiJson<{ messages: ChatMessage[] }>("/api/messages", {
        method: "POST",
        body: form,
      });

      setText("");
      clearPhoto();
      if (textareaRef.current) {
        textareaRef.current.style.height = "auto";
      }
      onSent?.(res.messages);
      void refresh();
      void refreshExpenses();
    } catch (err) {
      // Preserve user's text and photo so they can retry without retyping/re-selecting.
      setError(err instanceof Error ? err.message : "Failed to send message. Try again.");
    } finally {
      setSending(false);
    }
  };

  const trimmedLen = text.trim().length;
  const overLimit = trimmedLen > MESSAGE_TEXT_MAX;
  const canSend =
    (trimmedLen > 0 || Boolean(photo)) &&
    !overLimit &&
    !sending &&
    !preparingPhoto;

  return (
    <div
      className="fixed right-0 bottom-0 left-0 z-30 border-t border-[var(--border)] bg-[var(--bg)]/95 backdrop-blur-md transition-[bottom] duration-150 safe-bottom"
      style={{ bottom: keyboardOffset }}
    >
      <div className="mx-auto max-w-lg safe-x py-2.5">
        {trimmedLen >= MESSAGE_TEXT_MAX - 400 ? (
          <div className="mb-1.5 flex justify-end">
            <span
              className={`text-[11px] font-semibold tabular-nums ${
                overLimit ? "text-[var(--danger)]" : "text-[var(--ink-muted)]"
              }`}
            >
              {trimmedLen.toLocaleString("en-US")} / {MESSAGE_TEXT_MAX.toLocaleString("en-US")}
            </span>
          </div>
        ) : null}
        {error ? (
          <div
            role="alert"
            className="mb-2 flex items-center justify-between gap-2 rounded-xl border border-[var(--danger)]/30 bg-[var(--danger-bg)] px-3 py-2 text-xs font-medium text-[var(--danger)]"
          >
            <span className="min-w-0 flex-1 break-words">{error}</span>
            <button
              type="button"
              onClick={() => setError(null)}
              aria-label="Dismiss send error"
              className="inline-flex h-11 w-11 shrink-0 items-center justify-center font-bold"
            >
              ×
            </button>
          </div>
        ) : null}

        {photo ? (
          <div className="mb-2 flex items-center gap-2.5 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-2">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={photo.previewUrl}
              alt="Selected receipt preview"
              className="h-12 w-12 shrink-0 rounded-xl object-cover"
            />
            <div className="min-w-0 flex-1">
              <p className="truncate text-xs font-semibold text-[var(--ink)]">{photo.file.name}</p>
              <p className="text-[11px] tabular-nums text-[var(--ink-muted)]">
                JPEG · {Math.max(1, Math.round(photo.file.size / 1024))} KB
              </p>
            </div>
            <button
              type="button"
              onClick={clearPhoto}
              disabled={sending}
              aria-label="Remove selected photo"
              className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-[var(--ink-muted)] hover:bg-[var(--bg)]"
            >
              <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
                <path d="M6 6l12 12M18 6L6 18" />
              </svg>
            </button>
          </div>
        ) : null}

        <p className="mb-1.5 px-1 text-[11px] leading-snug text-[var(--ink-muted)]">
          Sending shares your rounded location with Grok for that message. It isn&apos;t saved or shown to the group.
        </p>
        <form onSubmit={(e) => void handleSubmit(e)} className="flex items-end gap-2">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => void handleFileChange(e.target.files?.[0] ?? null)}
          />
          <button
            type="button"
            disabled={sending || preparingPhoto}
            onClick={() => fileInputRef.current?.click()}
            aria-label="Attach photo or receipt"
            className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] active:scale-95 disabled:opacity-50"
          >
            {preparingPhoto ? (
              <span className="h-4 w-4 animate-spin rounded-full border-2 border-[var(--ink-muted)] border-t-transparent" />
            ) : (
              <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" />
                <circle cx="12" cy="13" r="4" />
              </svg>
            )}
          </button>

          <textarea
            ref={textareaRef}
            rows={1}
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              resizeTextarea(e.target);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                void handleSubmit();
              }
            }}
            placeholder={placeholder}
            aria-label="Chat message"
            className="max-h-[120px] min-h-[44px] flex-1 resize-none overflow-y-auto rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2.5 text-base leading-snug text-[var(--ink)] placeholder:text-[var(--ink-muted)] focus:border-[var(--tokyo)] focus:outline-none no-scrollbar"
          />

          <button
            type="submit"
            disabled={!canSend}
            aria-label="Send message"
            className="inline-flex h-11 min-w-[44px] shrink-0 items-center justify-center rounded-full bg-[var(--tokyo)] px-3.5 text-sm font-bold text-white transition active:scale-95 disabled:opacity-40"
          >
            {sending ? (
              <span className="h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent" />
            ) : (
              <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round">
                <path d="M12 19V5M5 12l7-7 7 7" />
              </svg>
            )}
          </button>
        </form>
      </div>
    </div>
  );
}

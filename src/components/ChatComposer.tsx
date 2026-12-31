"use client";

import { lazy, Suspense, useEffect, useRef, useState, type FormEvent } from "react";
import { MESSAGE_TEXT_MAX, type ChatMessage } from "@/lib/contract";
import type { Preview } from "./chat-stream-reader";
import { sendChatTurn, type ChatProgress } from "./chat-wait";
import { tripIdFromPath } from "./api";
import { nearbyRequest } from "@/lib/chat-location";
import { requestRoundedLocation } from "./location";
import { prepareReceiptPhoto } from "./photo";
import { useTrip } from "./TripProvider";
import { WorkingSpinner } from "./WorkingSpinner";

const ImportSheet = lazy(() => import("./ImportSheet").then(module => ({ default: module.ImportSheet })));

type PhotoDraft = {
  file: File;
  previewUrl: string;
};

type FailedDraft = { id: string; text: string; file?: File; tripId: string | null };

export function ChatComposer({
  placeholder = "Ask or update the trip",
  waiting = false,
  onSendStart,
  onAccepted,
  onProgress,
  onPreview,
  onMeasure,
  onSent,
  onSendFailed,
}: {
  placeholder?: string;
  waiting?: boolean;
  onSendStart?: (draft: { requestId: string; text: string; imageUrl: string | null }) => void;
  onAccepted?: (messages: ChatMessage[]) => void;
  onProgress?: (progress: ChatProgress | null, startedAt?: number) => void;
  onMeasure?: (requestId: string, start: number) => void;
  onPreview?: (id: string, frame: Preview | null) => void;
  onSent?: (messages: ChatMessage[]) => void;
  onSendFailed?: () => void;
}) {
  const { bootstrap, requireMember, refresh } = useTrip();
  const [text, setText] = useState("");
  const [documentFile, setDocumentFile] = useState<File>();
  const [photo, setPhoto] = useState<PhotoDraft | null>(null);
  const [preparingPhoto, setPreparingPhoto] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [failed, setFailed] = useState<FailedDraft | null>(null);
  const [shareLocation, setShareLocation] = useState(false);
  const delivery = useRef<AbortController | null>(null);
  useEffect(() => () => delivery.current?.abort(), []);
  const composing = useRef(false);
  const draftVersion = useRef(0);
  const retry = useRef<FailedDraft | null>(null);
  const busy = sending || waiting;
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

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
      // Preserve fine QR edges on screenshots. Larger images and camera
      // photos still use the normal resize and metadata stripping path.
      const prepared = file.type === "image/png" && file.size <= 3 * 1024 * 1024
        ? file : await prepareReceiptPhoto(file);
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

  const handleSubmit = async (e?: FormEvent, resend?: FailedDraft) => {
    if (e) e.preventDefault();
    if (busy || preparingPhoto || composing.current || (failed && !resend)) return;
    if (!requireMember()) return;

    const trimmed = resend?.text ?? text.trim();
    const file = resend ? resend.file : photo?.file;
    if (!trimmed && !file) return;
    if (trimmed.length > MESSAGE_TEXT_MAX) {
      setError(`Message is too long (${trimmed.length.toLocaleString("en-US")} / ${MESSAGE_TEXT_MAX.toLocaleString("en-US")} characters).`);
      return;
    }

    if (delivery.current) return;
    const start = performance.now();
    const controller = new AbortController();
    delivery.current = controller;
    setSending(true);
    setError(null);
    const version = draftVersion.current;
    const previous = resend ?? retry.current;
    const tripId = tripIdFromPath();
    const requestId = previous?.text === trimmed && previous.file === file && previous.tripId === tripId
      ? previous.id : crypto.randomUUID();
    const draft = { id: requestId, text: trimmed, file, tripId };
    if (!resend) {
      setText("");
      setShareLocation(false);
      if (textareaRef.current) textareaRef.current.style.height = "auto";
    }
    onSendStart?.({ requestId, text: trimmed, imageUrl: resend ? null : photo?.previewUrl ?? null });

    try {
      const form = new FormData();
      if (trimmed) form.append("text", trimmed);
      if (file) form.append("image", file, file.name);
      form.append("timeZone", Intl.DateTimeFormat().resolvedOptions().timeZone);
      if (!resend && shareLocation && nearbyRequest(trimmed)) {
        try {
          const here = await requestRoundedLocation(2500, 120000);
          form.append("shareLocation", "1");
          form.append("latitude", String(here.latitude));
          form.append("longitude", String(here.longitude));
        } catch {
          // Send without coordinates when unavailable.
        }
      }

      const waited = await sendChatTurn(
        form,
        requestId,
        (messages) => {
          retry.current = null;
          setFailed(null);
          if (!resend) clearPhoto();
          onAccepted?.(messages);
        },
        onProgress,
        tripId,
        {
          signal: controller.signal,
          preview: frame => onPreview?.(requestId, frame),
          measure: () => onMeasure?.(requestId, start),
        },
      );
      if (controller.signal.aborted) return;
      if (waited.pending) setError("Message sent. Check chat for the reply before sending again.");
      onSent?.(waited.messages);
      void refresh();
    } catch (err) {
      if (controller.signal.aborted) return;
      onSendFailed?.();
      if (!resend && draftVersion.current === version && !composing.current) {
        retry.current = draft;
        setText(trimmed);
        requestAnimationFrame(() => resizeTextarea(textareaRef.current));
      } else {
        // Preserve newer typing, including an in-progress IME composition.
        setFailed(draft);
        if (!resend) clearPhoto();
      }
      setError(err instanceof Error ? err.message : "Failed to send message. Try again.");
    } finally {
      delivery.current = null;
      setSending(false);
    }
  };

  const trimmedLen = text.trim().length;
  const overLimit = trimmedLen > MESSAGE_TEXT_MAX;
  const canSend =
    (trimmedLen > 0 || Boolean(photo)) &&
    !failed &&
    !overLimit &&
    !busy &&
    !preparingPhoto;

  return (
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

      {failed ? (
        <div className="mb-1 flex items-center gap-2 text-xs text-[var(--ink)]">
          <span className="min-w-0 flex-1 truncate">Unsent · {failed.text || failed.file?.name}</span>
          <button type="button" disabled={busy} className="min-h-11 px-2 font-bold text-[var(--tokyo)]"
            onClick={() => void handleSubmit(undefined, failed)}>Retry</button>
          <button type="button" disabled={busy} className="min-h-11 px-2"
            onClick={() => { setError(null); setFailed(null); }}>Discard</button>
        </div>
      ) : null}
      {bootstrap?.status.llm === "live" && nearbyRequest(text) ? (
        <label className="flex min-h-11 items-center gap-2 text-xs text-[var(--ink)]">
          <input type="checkbox" checked={shareLocation} onChange={e => setShareLocation(e.target.checked)} />
          Share approximate location with Grok for this message
        </label>
      ) : null}

      {photo ? (
        <div className="mb-2 flex items-center gap-2.5 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-2">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={photo.previewUrl}
            alt="Selected photo preview"
            className="h-12 w-12 shrink-0 rounded-xl object-cover"
          />
          <div className="min-w-0 flex-1">
            <p className="truncate text-xs font-semibold text-[var(--ink)]">{photo.file.name}</p>
            <p className="text-[11px] tabular-nums text-[var(--ink-muted)]">
              {photo.file.type === "image/png" ? "PNG" : "JPEG"} · {Math.max(1, Math.round(photo.file.size / 1024))} KB
            </p>
          </div>
          <button
            type="button"
            onClick={clearPhoto}
            disabled={busy}
            aria-label="Remove selected photo"
            className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-[var(--ink-muted)] hover:bg-[var(--bg)]"
          >
            <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </div>
      ) : null}

      {documentFile && bootstrap && <Suspense fallback={<p role="status">Opening document review…</p>}>
        <ImportSheet open cities={bootstrap.cities} initialFile={documentFile} onClose={() => setDocumentFile(undefined)} />
      </Suspense>}
      <form onSubmit={(e) => void handleSubmit(e)} className="flex items-end gap-2">
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*,.pdf,.xlsx,.docx"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file && /\.(pdf|xlsx|docx)$/i.test(file.name)) {
              e.target.value = "";
              setDocumentFile(file);
            } else void handleFileChange(file ?? null);
          }}
        />
        <button
          type="button"
          disabled={busy || preparingPhoto}
          onClick={() => fileInputRef.current?.click()}
          aria-label="Attach a photo or trip document"
          className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] active:scale-95 disabled:opacity-50"
        >
          {preparingPhoto ? (
            <WorkingSpinner className="h-4 w-4 rounded-full border-2 border-[var(--ink-muted)] border-t-transparent" />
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
            draftVersion.current++;
            if (!nearbyRequest(e.target.value)) setShareLocation(false);
            setText(e.target.value);
            resizeTextarea(e.target);
          }}
          onCompositionStart={() => { composing.current = true; draftVersion.current++; }}
          onCompositionEnd={() => { composing.current = false; }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && e.keyCode !== 229) {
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
          {busy ? (
            <WorkingSpinner className="h-4 w-4 rounded-full border-2 border-white border-t-transparent" />
          ) : (
            <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round">
              <path d="M12 19V5M5 12l7-7 7 7" />
            </svg>
          )}
        </button>
      </form>
    </div>
  );
}

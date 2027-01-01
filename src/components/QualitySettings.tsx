import { useCallback, useEffect, useRef, useState } from "react";
import type { QualityResponse } from "@/lib/quality-types";
import { apiJson } from "./api";
import { QualityDashboard } from "./QualityDashboard";

type Status = "loading" | "ready" | "saving" | "error";

export function QualitySettings({ owner }: { owner: boolean }) {
  const [data, setData] = useState<QualityResponse>();
  const [status, setStatus] = useState<Status>("loading");
  const request = useRef<AbortController | null>(null);

  const update = useCallback(async (consent?: boolean) => {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    const { signal } = controller;
    setStatus(consent == null ? "loading" : "saving");
    try {
      if (consent != null) {
        const saved = await apiJson<{ consent: boolean }>("/api/quality", {
          method: "POST", body: JSON.stringify({ consent }), signal,
        });
        if (signal.aborted) return;
        if (saved.consent !== consent) throw new Error("Unconfirmed preference");
      }
      // Opting out can remove scores from the owner's report. Refresh both together.
      const result = await apiJson<QualityResponse>("/api/quality", { cache: "no-store", signal });
      if (signal.aborted) return;
      if (typeof result.consent !== "boolean") throw new Error("Missing preference");
      setData(result);
      setStatus("ready");
    } catch {
      if (signal.aborted) return;
      // A lost response can still mean a completed write. Don't show a stale switch.
      setData(undefined);
      setStatus("error");
    }
  }, []);

  useEffect(() => {
    void update();
    return () => request.current?.abort();
  }, [update]);

  return <QualityPanel owner={owner} data={data} status={status} update={update} />;
}

export function QualityPanel({ owner, data, status, update }: {
  owner: boolean;
  data?: QualityResponse;
  status: Status;
  update: (consent?: boolean) => void;
}) {
  return (
    <div className="rounded-[20px] border border-[var(--border)] bg-[var(--surface)] px-4 py-3 text-[13px] leading-relaxed text-[var(--ink-secondary)]">
      <p>
        The app owner sees your name, last activity, features used and call counts. Usage reports exclude chat text and uploads.
      </p>
      <div className="mt-3 border-t border-[var(--border)] pt-1">
        {data ? (
          <button
            type="button"
            role="switch"
            aria-checked={data.consent}
            aria-describedby="chat-review-info"
            disabled={status !== "ready"}
            className="flex min-h-11 w-full items-center justify-between gap-3 text-left text-[15px] font-semibold text-[var(--ink)] disabled:opacity-60"
            onClick={() => update(!data.consent)}
          >
            Allow AI chat review
            <span aria-hidden="true" className={`flex h-7 w-12 shrink-0 items-center rounded-full p-1 ${data.consent ? "justify-end bg-[var(--tokyo)]" : "bg-[var(--ink-muted)]"}`}>
              <span className="size-5 rounded-full bg-white shadow" />
            </span>
          </button>
        ) : status === "error" ? (
          <p role="alert" className="py-1">
            Couldn’t confirm your chat review setting.{" "}
            <button type="button" className="min-h-11 font-semibold underline" onClick={() => update()}>Check again</button>
          </p>
        ) : <p role="status" className="py-3">Checking chat review setting…</p>}
        <p role="status" className="sr-only">{status === "saving" && "Saving chat review setting…"}</p>
        <p id="chat-review-info">
          {data?.consent && (owner ? "Enabled for your account at your request. " : "Review is on. ")}
          {data && !data.consent && (owner ? "Review is off. " : "Off by default. ")}
          If enabled, we send samples of future text-only chats to OpenAI via Vercel AI Gateway for review.
          We filter sensitive details but may miss some. Reviews include action details and counts, never uploads.
        </p>
        <details className="mt-1">
          <summary className="min-h-11 cursor-pointer py-3 font-semibold text-[var(--ink)]">
            What’s saved and how to opt out
          </summary>
          <p className="pb-3">
            Each sample includes your message and the reply, and may include the previous reply for context.
            We keep review scores and flags for 14 days. The owner sees summaries without chat text.
            Turn this off anytime to remove your scores and stop new reviews. A review in progress may finish.
          </p>
        </details>
      </div>
      {owner && data && (data.report ? <QualityDashboard report={data.report} /> : (
        <p role="status" className="border-t border-[var(--border)]">
          Owner dashboard unavailable.{" "}
          <button type="button" disabled={status !== "ready"} className="min-h-11 font-semibold underline" onClick={() => update()}>
            {status === "loading" ? "Checking…" : "Try again"}
          </button>
        </p>
      ))}
    </div>
  );
}

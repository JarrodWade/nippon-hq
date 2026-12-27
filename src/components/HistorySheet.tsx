"use client";

import { useParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Change, ChangesResponse, RestorePreview } from "@/lib/contract";
import { apiJson, ApiClientError } from "./api";
import { formatHistoryDate, formatWhen } from "./city-theme";
import { ModalSheet } from "./StationBadge";
import { useTrip } from "./TripProvider";

export function HistorySheet() {
  const tripId = useParams<{ tripId: string }>().tripId;
  const { historyOpen, setHistoryOpen, requireMember, refresh, toastUndo, showToast, undoChange } = useTrip();
  const [changes, setChanges] = useState<Change[]>([]);
  const [nextBefore, setNextBefore] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showVotes, setShowVotes] = useState(false);
  const [expandedId, setExpandedId] = useState<number | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [restoreFor, setRestoreFor] = useState<Change | null>(null);
  const previewRequest = useRef(0);
  const [preview, setPreview] = useState<RestorePreview | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [restoring, setRestoring] = useState(false);

  const load = useCallback(async (before?: number | null) => {
    const older = Boolean(before);
    if (older) setLoadingMore(true);
    else setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (before) params.set("before", String(before));
      params.set("limit", "50");
      const data = await apiJson<ChangesResponse>(`/api/changes?${params.toString()}`);
      setChanges((prev) => (older ? [...prev, ...data.changes] : data.changes));
      setNextBefore(data.nextBefore);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load history.");
    } finally {
      setLoading(false);
      setLoadingMore(false);
    }
  }, []);

  useEffect(() => {
    if (!historyOpen) return;
    setShowVotes(false);
    setExpandedId(null);
    setRestoreFor(null);
    setPreview(null);
    void load();
  }, [historyOpen, load]);

  const visible = useMemo(
    () => (showVotes ? changes : changes.filter((row) => row.kind !== "vote")),
    [changes, showVotes],
  );

  const groups = useMemo(() => {
    const map = new Map<string, Change[]>();
    for (const row of visible) {
      const key = formatHistoryDate(row.at);
      const list = map.get(key) ?? [];
      list.push(row);
      map.set(key, list);
    }
    return Array.from(map.entries());
  }, [visible]);

  const handleUndo = async (row: Change) => {
    if (!requireMember()) return;
    setBusyId(row.id);
    try {
      await undoChange(row.id);
      await load();
    } finally {
      setBusyId(null);
    }
  };

  const openRestore = async (row: Change) => {
    if (!requireMember()) return;
    const request = ++previewRequest.current;
    setRestoreFor(row);
    setPreview(null);
    setPreviewError(null);
    try {
      const data = await apiJson<{ preview: RestorePreview }>(
        `/api/changes/restore?to=${encodeURIComponent(String(row.id))}`,
      );
      if (request === previewRequest.current) setPreview(data.preview);
    } catch (err) {
      if (request !== previewRequest.current) return;
      setPreviewError(err instanceof Error ? err.message : "Could not load the restore preview.");
    }
  };

  const confirmRestore = async () => {
    if (!restoreFor || restoring || preview?.to !== restoreFor.id) return;
    setRestoring(true);
    try {
      const res = await apiJson<{ changeId: number | null }>("/api/changes/restore", {
        method: "POST",
        body: JSON.stringify({ to: preview.to, revision: preview.revision }),
      });
      setRestoreFor(null);
      setPreview(null);
      await refresh();
      await load();
      toastUndo("Restored to that point", res.changeId);
    } catch (err) {
      if (err instanceof ApiClientError && err.status === 409) await openRestore(restoreFor);
      showToast(err instanceof Error ? err.message : "Could not restore.", { tone: "error" });
    } finally {
      setRestoring(false);
    }
  };

  return (
    <>
      <ModalSheet open={historyOpen} title="History" onClose={() => setHistoryOpen(false)}>
        <div className="mb-3 flex items-center justify-between gap-2">
          <a
            href={`/api/export?trip=${encodeURIComponent(tripId ?? "")}`}
            className="inline-flex min-h-[44px] items-center text-sm font-semibold text-[var(--osaka)]"
          >
            Download a copy
          </a>
          <button
            type="button"
            onClick={() => setShowVotes((v) => !v)}
            className="inline-flex min-h-[44px] items-center rounded-full border border-[var(--border)] px-3 text-xs font-semibold text-[var(--ink-muted)]"
          >
            {showVotes ? "Hide votes" : "Show votes"}
          </button>
        </div>

        {loading ? (
          <div className="space-y-2" aria-busy="true">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="h-14 animate-pulse rounded-2xl bg-[var(--surface)]" />
            ))}
          </div>
        ) : error ? (
          <div role="alert" className="rounded-2xl border border-[var(--danger)]/30 bg-[var(--danger-bg)] p-3.5 text-sm text-[var(--danger)]">
            <p>{error}</p>
            <button
              type="button"
              onClick={() => void load()}
              className="mt-3 min-h-[44px] rounded-xl border border-[var(--danger)]/40 px-3 text-xs font-semibold"
            >
              Retry
            </button>
          </div>
        ) : visible.length === 0 ? (
          <p className="py-6 text-center text-sm text-[var(--ink-muted)]">No changes yet.</p>
        ) : (
          <div className="space-y-5">
            {groups.map(([date, rows]) => (
              <section key={date}>
                <h3 className="mb-2 text-xs font-semibold text-[var(--ink-muted)]">{date}</h3>
                <ul className="space-y-2">
                  {rows.map((row) => {
                    const open = expandedId === row.id;
                    const undone = row.undoneBy !== null;
                    return (
                      <li key={row.id} className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-3">
                        <button
                          type="button"
                          onClick={() => setExpandedId(open ? null : row.id)}
                          className="flex min-h-[44px] w-full items-start justify-between gap-2 text-left"
                        >
                          <span className="min-w-0">
                            <span className="block text-sm font-semibold text-[var(--ink)]">{row.summary}</span>
                            <span className="mt-0.5 block text-xs text-[var(--ink-muted)]">
                              {row.actor ?? "Someone"} · {formatWhen(row.at)}
                              {undone ? " · Undone" : ""}
                            </span>
                          </span>
                          <span className="shrink-0 text-xs font-semibold text-[var(--ink-muted)]">
                            {open ? "Hide" : "Details"}
                          </span>
                        </button>
                        {open ? (
                          <div className="mt-2 border-t border-[var(--border)] pt-2">
                            {row.details.length > 0 ? (
                              <ul className="space-y-1 text-xs text-[var(--ink-muted)]">
                                {row.details.map((line, i) => (
                                  <li key={i}>{line}</li>
                                ))}
                              </ul>
                            ) : (
                              <p className="text-xs text-[var(--ink-muted)]">No extra details.</p>
                            )}
                            <div className="mt-2 flex flex-wrap gap-2">
                              {row.undoable && !undone ? (
                                <button
                                  type="button"
                                  disabled={busyId === row.id}
                                  onClick={() => void handleUndo(row)}
                                  className="min-h-[44px] rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 text-sm font-semibold text-[var(--ink)] disabled:opacity-50"
                                >
                                  {busyId === row.id ? "Undoing..." : "Undo"}
                                </button>
                              ) : null}
                              {undone ? (
                                <span className="inline-flex min-h-[44px] items-center text-sm font-semibold text-[var(--ink-muted)]">
                                  Undone
                                </span>
                              ) : null}
                              <button
                                type="button"
                                onClick={() => void openRestore(row)}
                                className="min-h-[44px] rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 text-sm font-semibold text-[var(--ink)]"
                              >
                                Restore to here
                              </button>
                            </div>
                          </div>
                        ) : null}
                      </li>
                    );
                  })}
                </ul>
              </section>
            ))}
            {nextBefore ? (
              <button
                type="button"
                disabled={loadingMore}
                onClick={() => void load(nextBefore)}
                className="min-h-[44px] w-full rounded-xl border border-[var(--border)] text-sm font-semibold text-[var(--ink)] disabled:opacity-50"
              >
                {loadingMore ? "Loading..." : "Load older"}
              </button>
            ) : null}
          </div>
        )}
      </ModalSheet>

      <ModalSheet
        open={Boolean(restoreFor)}
        title="Restore to here"
        onClose={() => {
          if (!restoring) {
            setRestoreFor(null);
            setPreview(null);
          }
        }}
      >
        {previewError ? (
          <p role="alert" className="text-sm text-[var(--danger)]">
            {previewError}
          </p>
        ) : !preview ? (
          <p className="text-sm text-[var(--ink-muted)]">Checking what would change...</p>
        ) : (
          <div className="space-y-3">
            <p className="text-sm text-[var(--ink)]">
              {preview.changeCount === 0
                ? "Nothing later to revert."
                : preview.changeCount === 1
                  ? "This will revert 1 later change."
                  : `This will revert ${preview.changeCount} later changes.`}
            </p>
            {preview.summaries.length > 0 ? (
              <ul className="space-y-1 text-xs text-[var(--ink-muted)]">
                {preview.summaries.slice(0, 8).map((line, i) => (
                  <li key={i}>{line}</li>
                ))}
              </ul>
            ) : null}
            <div className="flex gap-2 pt-1">
              <button
                type="button"
                disabled={restoring}
                onClick={() => {
                  setRestoreFor(null);
                  setPreview(null);
                }}
                className="min-h-[48px] flex-1 rounded-xl border border-[var(--border)] text-sm font-semibold"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={restoring || preview.changeCount === 0 || preview.to !== restoreFor?.id}
                onClick={() => void confirmRestore()}
                className="min-h-[48px] flex-1 rounded-xl bg-[var(--tokyo)] text-sm font-semibold text-white disabled:opacity-50"
              >
                {restoring ? "Restoring..." : "Restore"}
              </button>
            </div>
          </div>
        )}
      </ModalSheet>
    </>
  );
}

"use client";

import { RenderObservation } from "./RenderObservation";
import { useParams } from "next/navigation";
import { useMemo, useState } from "react";
import type { Train } from "@/lib/contract";
import { RAIL_APPS, railAppForTrain } from "@/lib/rail-apps";
import { formatTrainLeg, overnightArriveDate } from "@/lib/train-display";
import { BackButton } from "./BackButton";
import { DocumentThumbs } from "./DocumentAttach";
import { ShinkansenProgressBar } from "./icons/JapanUIElements";
import { safeHttpUrl } from "./safe-url";
import { TrainEditor, type TrainEditorState } from "./TrainEditor";
import { PlusIcon, ShinkansenAssetIcon } from "./TripIcons";
import { useTrip } from "./TripProvider";

function sortTrains(trains: Train[]): Train[] {
  return [...trains].sort((a, b) => {
    if (a.date && b.date && a.date !== b.date) return a.date.localeCompare(b.date);
    if (a.date && !b.date) return -1;
    if (!a.date && b.date) return 1;
    return (a.departTime ?? "").localeCompare(b.departTime ?? "") || a.id.localeCompare(b.id);
  });
}

export function TrainsView() {
  const tripId = useParams<{ tripId: string }>().tripId;
  const { bootstrap, loading, error, refresh, requireMember, showToast } = useTrip();
  const trains = useMemo(() => sortTrains(bootstrap?.trains ?? []), [bootstrap?.trains]);
  const [trainEditor, setTrainEditor] = useState<TrainEditorState>({ open: false });

  return (
    <main className="flex-1 safe-x pt-4 pb-10">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <BackButton href={`/trips/${tripId}/`} label="Trip" />
          <h1 className="mt-2 text-2xl font-extrabold tracking-tight text-[var(--ink)]">Trains</h1>
        </div>
        <button
          type="button"
          aria-label="Add train"
          onClick={() => {
            if (!requireMember()) return;
            setTrainEditor({ open: true });
          }}
          className="inline-flex h-12 w-12 items-center justify-center rounded-full bg-[var(--tokyo)] text-white"
        >
          <PlusIcon className="h-6 w-6" />
        </button>
      </div>

      {/* Rail apps quick links */}
      <div className="mt-3 flex flex-wrap gap-2" aria-label="Rail apps">
        {RAIL_APPS.map((app) => (
          <a
            key={app.id}
            href={app.url}
            target="_blank"
            rel="noopener noreferrer"
            title={app.regions}
            className="inline-flex min-h-[36px] items-center gap-1 rounded-full border border-[var(--border)] bg-[var(--surface)] px-3 text-xs font-semibold text-[var(--ink)] transition-colors hover:border-[var(--border-strong)] active:scale-95"
          >
            <span>{app.name}</span>
            <span className="text-[var(--ink-muted)]" aria-hidden="true">↗</span>
          </a>
        ))}
      </div>

      {loading && !bootstrap ? (
        <div className="mt-4 space-y-3" aria-busy="true">
          <ShinkansenProgressBar label="Loading trains…" />
          <div className="h-36 animate-pulse rounded-3xl border border-[var(--border)] bg-[var(--surface)]" />
        </div>
      ) : error && !bootstrap ? (
        <div role="alert" className="mt-4 rounded-2xl border border-[var(--danger)]/30 bg-[var(--danger-bg)] p-4 text-sm text-[var(--danger)]">
          <p className="font-semibold">Could not load trains</p>
          <p className="mt-1 text-xs">{error}</p>
          <button type="button" onClick={() => void refresh()} className="mt-3 min-h-[44px] rounded-xl border border-[var(--danger)]/40 px-4 text-xs font-semibold">
            Retry
          </button>
        </div>
      ) : trains.length === 0 ? (
        <div className="mt-5 rounded-3xl border border-dashed border-[var(--border-strong)] bg-[var(--surface)] px-5 py-8 text-center">
          <p className="text-base font-bold text-[var(--ink)]">No pre-booked trains yet</p>
          <p className="mt-1 text-sm text-[var(--ink-muted)]">
            Save Shinkansen or JR tickets here for quick reference at the gate.
          </p>
        </div>
      ) : (
        <div className="mt-4 space-y-2.5">
          {trains.map((train) => {
            const arrival = train.arriveDate ?? overnightArriveDate(train.date, train.departTime, train.arriveTime);
            const ticketHref = safeHttpUrl(train.confirmationUrl);
            const railApp = railAppForTrain(train);
            const title = [train.trainName, train.trainNumber].filter(Boolean).join(" ") || "Train";
            return (
              <div
                key={train.id}
                className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-3.5"
              >
                <RenderObservation surface="train" id={train.id} />
                <button
                  type="button"
                  onClick={() => {
                    if (!requireMember()) return;
                    setTrainEditor({ open: true, train });
                  }}
                  className="w-full text-left"
                >
                  <p className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-[var(--ink-muted)]">
                    <ShinkansenAssetIcon className="h-3.5 w-6" />
                    <span>{title}</span>
                  </p>
                  <p className="mt-0.5 text-[15px] font-bold text-[var(--ink)]">{formatTrainLeg(train)}</p>
                  <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs text-[var(--ink-muted)]">
                    {train.date && <span className="tabular-nums">{train.date}</span>}
                    {arrival && arrival !== train.date && <span className="tabular-nums">Arrives {arrival}</span>}
                    {train.car ? (
                      <span className="rounded-md border border-[var(--border)] bg-[var(--surface-elevated)] px-1.5 py-0.5 text-[11px] font-semibold text-[var(--ink)]">
                        Car {train.car}
                      </span>
                    ) : null}
                    {train.seat ? (
                      <span className="rounded-md border border-[var(--border)] bg-[var(--surface-elevated)] px-1.5 py-0.5 text-[11px] font-semibold text-[var(--ink)]">
                        Seat {train.seat}
                      </span>
                    ) : null}
                  </div>
                </button>

                <div className="mt-2.5 flex flex-wrap items-center gap-2 border-t border-[var(--border)] pt-2.5">
                  {train.confirmation ? (
                    <button
                      type="button"
                      onClick={() => {
                        void navigator.clipboard
                          ?.writeText(train.confirmation)
                          .then(() => showToast(`Copied ${train.confirmation}`))
                          .catch(() => showToast("Could not copy code", { tone: "error" }));
                      }}
                      className="inline-flex min-h-[34px] items-center rounded-full border border-[var(--border-strong)] bg-[var(--surface-elevated)] px-2.5 font-mono text-[11px] font-bold text-[var(--ink)] active:scale-95"
                    >
                      {train.confirmation}
                    </button>
                  ) : null}
                  {ticketHref ? (
                    <a
                      href={ticketHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="ml-auto inline-flex min-h-[34px] items-center gap-1 rounded-full bg-[var(--tokyo)]/12 px-3 text-xs font-bold text-[var(--tokyo)]"
                    >
                      <span>Ticket</span>
                      <span aria-hidden="true">↗</span>
                    </a>
                  ) : (
                    <a
                      href={railApp.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="ml-auto inline-flex min-h-[34px] items-center gap-1 rounded-full border border-[var(--border)] px-3 text-xs font-semibold text-[var(--ink-muted)] hover:text-[var(--ink)]"
                    >
                      <span>{railApp.name}</span>
                      <span aria-hidden="true">↗</span>
                    </a>
                  )}
                </div>
                <DocumentThumbs documents={train.documents ?? []} />
              </div>
            );
          })}
        </div>
      )}

      <TrainEditor state={trainEditor} onClose={() => setTrainEditor({ open: false })} />
    </main>
  );
}

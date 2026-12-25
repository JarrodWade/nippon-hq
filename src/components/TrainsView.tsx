"use client";

import { useParams } from "next/navigation";
import { useMemo, useState } from "react";
import type { Train } from "@/lib/contract";
import { formatTrainLeg } from "@/lib/train-display";
import { BackButton } from "./BackButton";
import { DocumentThumbs } from "./DocumentAttach";
import { ShinkansenProgressBar } from "./icons/JapanUIElements";
import { TrainEditor, type TrainEditorState } from "./TrainEditor";
import { PlusIcon, TrainIcon } from "./TripIcons";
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
  const { bootstrap, loading, error, refresh, requireMember } = useTrip();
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
        <p className="mt-6 text-sm text-[var(--ink-muted)]">No trains yet</p>
      ) : (
        <div className="mt-4 space-y-2">
          {trains.map((train) => (
            <button
              key={train.id}
              type="button"
              onClick={() => {
                if (!requireMember()) return;
                setTrainEditor({ open: true, train });
              }}
              className="w-full rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-3 text-left"
            >
              <p className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-[var(--ink-muted)]">
                <TrainIcon className="h-3.5 w-3.5" />
                {[train.trainName, train.trainNumber].filter(Boolean).join(" ") || "Train"}
              </p>
              <p className="mt-0.5 text-sm font-bold text-[var(--ink)]">{formatTrainLeg(train)}</p>
              <p className="mt-0.5 text-xs text-[var(--ink-muted)]">
                {[train.date, train.car ? `Car ${train.car}` : "", train.confirmation].filter(Boolean).join(" · ")}
              </p>
              <DocumentThumbs documents={train.documents ?? []} />
            </button>
          ))}
        </div>
      )}

      <TrainEditor state={trainEditor} onClose={() => setTrainEditor({ open: false })} />
    </main>
  );
}

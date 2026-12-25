"use client";

import { useParams } from "next/navigation";
import { useMemo, useState } from "react";
import type { Stay } from "@/lib/contract";
import { formatDayClock } from "@/lib/day-items";
import { BackButton } from "./BackButton";
import { cityPickerLabel, formatDateWithWeekday } from "./city-theme";
import { DocumentThumbs } from "./DocumentAttach";
import { ShinkansenProgressBar } from "./icons/JapanUIElements";
import { safeHttpUrl } from "./safe-url";
import { StayEditor, type StayEditorState } from "./StayEditor";
import { TaxiCardSheet, type TaxiTarget } from "./TaxiCardSheet";
import { BedIcon, PlusIcon } from "./TripIcons";
import { useTrip } from "./TripProvider";

function sortStays(stays: Stay[]): Stay[] {
  return [...stays].sort((a, b) => {
    if (a.checkIn && b.checkIn && a.checkIn !== b.checkIn) return a.checkIn.localeCompare(b.checkIn);
    if (a.checkIn && !b.checkIn) return -1;
    if (!a.checkIn && b.checkIn) return 1;
    return a.name.localeCompare(b.name) || a.id.localeCompare(b.id);
  });
}

export function StaysView() {
  const tripId = useParams<{ tripId: string }>().tripId;
  const { bootstrap, loading, error, refresh, requireMember } = useTrip();
  const cities = bootstrap?.cities ?? [];
  const stays = useMemo(() => sortStays(bootstrap?.stays ?? []), [bootstrap?.stays]);
  const [stayEditor, setStayEditor] = useState<StayEditorState>({ open: false });
  const [taxiTarget, setTaxiTarget] = useState<TaxiTarget | null>(null);

  return (
    <main className="flex-1 safe-x pt-4 pb-10">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <BackButton href={`/trips/${tripId}/`} label="Trip" />
          <h1 className="mt-2 text-2xl font-extrabold tracking-tight text-[var(--ink)]">Stays</h1>
        </div>
        <button
          type="button"
          aria-label="Add hotel"
          onClick={() => {
            if (!requireMember()) return;
            setStayEditor({ open: true, mode: "create", city: cities[0] ?? null });
          }}
          className="inline-flex h-12 w-12 items-center justify-center rounded-full bg-[var(--tokyo)] text-white"
        >
          <PlusIcon className="h-6 w-6" />
        </button>
      </div>

      {loading && !bootstrap ? (
        <div className="mt-4 space-y-3" aria-busy="true">
          <ShinkansenProgressBar label="Loading stays…" />
          <div className="h-36 animate-pulse rounded-3xl border border-[var(--border)] bg-[var(--surface)]" />
        </div>
      ) : error && !bootstrap ? (
        <div role="alert" className="mt-4 rounded-2xl border border-[var(--danger)]/30 bg-[var(--danger-bg)] p-4 text-sm text-[var(--danger)]">
          <p className="font-semibold">Could not load stays</p>
          <p className="mt-1 text-xs">{error}</p>
          <button type="button" onClick={() => void refresh()} className="mt-3 min-h-[44px] rounded-xl border border-[var(--danger)]/40 px-4 text-xs font-semibold">
            Retry
          </button>
        </div>
      ) : stays.length === 0 ? (
        <p className="mt-6 text-sm text-[var(--ink-muted)]">No hotels yet</p>
      ) : (
        <div className="mt-4 space-y-2">
          {stays.map((stay) => {
            const city = cities.find((row) => row.id === stay.cityId);
            const mapsHref =
              safeHttpUrl(stay.mapUrl) ??
              `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(stay.name)}`;
            const checkIn = [formatDateWithWeekday(stay.checkIn), formatDayClock(stay.checkInTime)].filter(Boolean).join(" · ");
            const checkOut = [formatDateWithWeekday(stay.checkOut), formatDayClock(stay.checkOutTime)]
              .filter(Boolean)
              .join(" · ");
            return (
              <div key={stay.id} className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2.5">
                <button
                  type="button"
                  onClick={() => {
                    if (!requireMember()) return;
                    const targetCity = city ?? cities[0] ?? null;
                    setStayEditor({ open: true, mode: "edit", city: targetCity, stay });
                  }}
                  className="flex min-h-[44px] w-full items-start gap-3 text-left"
                >
                  <span className="mt-1 inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--bg)] text-[var(--ink)]">
                    <BedIcon className="h-5 w-5" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-bold text-[var(--ink)]">{stay.name}</span>
                    <span className="block text-xs text-[var(--ink-muted)]">{city ? cityPickerLabel(city, cities) : "City not set"}</span>
                    <span className="mt-1 block text-xs font-semibold text-[var(--ink)]">
                      {checkIn || checkOut ? `${checkIn ?? "Check-in not set"} → ${checkOut ?? "Check-out not set"}` : "Stay dates not set"}
                    </span>
                  </span>
                </button>
                <div className="mt-1 flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      setTaxiTarget({
                        name: stay.name,
                        subtitle: city ? city.name : undefined,
                        notes: stay.notes || undefined,
                        mapUrl: stay.mapUrl,
                      })
                    }
                    className="inline-flex min-h-[44px] items-center justify-center rounded-full border border-[var(--border)] px-3 text-xs font-semibold text-[var(--ink)]"
                  >
                    🚕 Taxi
                  </button>
                  <a
                    href={mapsHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center text-xs font-semibold text-[var(--osaka)]"
                  >
                    Map
                  </a>
                </div>
                <DocumentThumbs documents={stay.documents ?? []} compact />
              </div>
            );
          })}
        </div>
      )}

      <StayEditor state={stayEditor} onClose={() => setStayEditor({ open: false })} />
      <TaxiCardSheet open={Boolean(taxiTarget)} target={taxiTarget} onClose={() => setTaxiTarget(null)} />
    </main>
  );
}

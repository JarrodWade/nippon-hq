"use client";

import { includesJapan } from "@/lib/destination";
import { DepartureReminders } from "./DepartureReminders";
import Link from "next/link";
import { bookingLinks } from "../../public/field-guide.js";
import { useParams, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import type { Idea, IdeaPatch } from "@/lib/contract";
import { buildJourney, type Booking } from "@/lib/journey";
import { journeyChecks } from "@/lib/journey-checks";
import { addDays } from "@/lib/dates";
import { apiJson } from "./api";
import { formatDateWithWeekday, cityPickerLabel } from "./city-theme";
import { CityEditor, type CityEditorState } from "./CityEditor";
import { CityWeather, DayWeather } from "./CityWeather";
import { useJourneyWeather } from "./useJourneyWeather";
import { DateStrip, jumpTo } from "./DateStrip";
import { DaySection, type Actions } from "./JourneyCards";
import { JourneyToday, useJourneyToday, type JourneyJump } from "./JourneyToday";
import { JourneyBacklog } from "./JourneyBacklog";
import { IdeaEditor, type IdeaEditorState } from "./IdeaEditor";
import { CityPhoto } from "./CityPhoto";
import { DocumentsFolder } from "./DocumentsFolder";
import { FlightEditor, type FlightEditorState } from "./FlightEditor";
import { TrainEditor, type TrainEditorState } from "./TrainEditor";
import { MemberAvatar } from "./MemberAvatar";
import { ImportSheet } from "./ImportSheet";
import { DarumaIcon, ShinkansenProgressBar } from "./icons/JapanUIElements";
import { ModalSheet, SafeLinkedText } from "./StationBadge";
import { BedIcon, PinIcon, FlightIcon, FolderIcon, PlusIcon, TrainIcon } from "./TripIcons";
import { StayEditor, type StayEditorState } from "./StayEditor";
import type { VisitJapanPassSummary } from "@/lib/visit-japan-prep";
import { PendingMailSheet, type PendingMailTripChoice } from "./PendingMailSheet";
import { SafariHomeScreenHint } from "./TripShell";
import { TransitContext } from "./JourneyTransfer";
import { useTrip } from "./TripProvider";

export function TripView() {
  const { tripId } = useParams<{ tripId: string }>();
  const searchParams = useSearchParams();
  const {
    bootstrap, loading, error, refresh, reorder, savingOrder, setEstimateLocal, requireMember,
    toastUndo, showToast, dismissToast, setNamePickerOpen, setTripEditorOpen, setHistoryOpen,
  } = useTrip();
  const { days, review, backlog } = useMemo(() => bootstrap ? buildJourney(bootstrap) : { days: [], review: [], backlog: [] }, [bootstrap]);
  const { cities = [], members = [], documents = [] } = bootstrap ?? {};
  const waitingDocuments = documents.filter(doc => doc.status === "waiting");
  const [cityId, setCityId] = useState<string | null>(null);
  const city = cities.find(c => c.id === cityId);
  const [showCities, setShowCities] = useState(false);
  const [showTools, setShowTools] = useState(false);
  const [showEarlier, setShowEarlier] = useState(false);
  const { summary, now } = useJourneyToday(days, cities, bootstrap);
  const weather = useJourneyWeather(tripId, bootstrap, days, now);
  const checks = useMemo(() => bootstrap?.me ? journeyChecks(days, bootstrap) : undefined, [days, bootstrap]);
  const earlier = summary ? days.findIndex(day => day.date === summary.today) : 0;
  const foldEarlier = earlier >= 2 && !showEarlier;
  const [busy, setBusy] = useState(false);
  const [journeyJump, setJourneyJump] = useState<JourneyJump | null>(null);
  const [schedule, setSchedule] = useState<Idea | null>(null);
  const [addChoiceOpen, setAddChoiceOpen] = useState(false);
  const [cityEditor, setCityEditor] = useState<CityEditorState>({ open: false });
  const [stayEditor, setStayEditor] = useState<StayEditorState>({ open: false });
  const [ideaEditor, setIdeaEditor] = useState<IdeaEditorState>({ open: false });
  const [flightEditor, setFlightEditor] = useState<FlightEditorState>({ open: false });
  const [trainEditor, setTrainEditor] = useState<TrainEditorState>({ open: false });
  const pendingMail = bootstrap?.pendingMail ?? [];
  const [hasEntryQr, setHasEntryQr] = useState(false);

  const japan = !!bootstrap && includesJapan(bootstrap.trip, cities, bootstrap.flights);
  useEffect(() => {
    if (!japan) return;
    let active = true;
    apiJson<VisitJapanPassSummary>("/api/visit-japan")
      .then((summary) => {
        if (active) setHasEntryQr(Boolean(summary.hasEntryQr));
      })
      .catch(() => {
        // Non-blocking background check
      });
    return () => {
      active = false;
    };
  }, [tripId, japan]);
  const [pendingOpen, setPendingOpen] = useState(false);
  const [tripChoices, setTripChoices] = useState<PendingMailTripChoice[]>([]);
  const extractionKickRef = useRef<string>("");
  const [reviewOpen, setReviewOpen] = useState(false);
  const reviewPrompted = useRef(false);
  const jump = searchParams.get("jump");
  const requestedPanel = searchParams.get("panel");
  const panel = requestedPanel && ["history", "settings", "members", "import", "add"].includes(requestedPanel)
    ? requestedPanel : null;

  useEffect(() => {
    if (!bootstrap || reviewPrompted.current || waitingDocuments.length === 0) return;
    reviewPrompted.current = true;
    if (!panel && jump !== "backlog") setReviewOpen(true);
  }, [bootstrap, waitingDocuments.length, panel, jump]);

  // Recover any queued/idle waiting documents in the background when opening the trip.
  useEffect(() => {
    if (!bootstrap) return;
    const queuedIds = waitingDocuments
      .filter((doc) => {
        const s = doc.extractionStatus ?? "idle";
        return s === "idle" || s === "queued";
      })
      .map((doc) => doc.id);
    if (queuedIds.length === 0) return;
    const sig = queuedIds.join(",");
    if (extractionKickRef.current === sig) return;
    extractionKickRef.current = sig;
    void apiJson("/api/documents/extract", {
      method: "POST",
      body: JSON.stringify({ documentIds: queuedIds, background: true }),
    }).catch(() => {
      // Recovery will retry when opening Review.
    });
  }, [bootstrap, waitingDocuments]);

  useEffect(() => {
    if (!pendingOpen) return;
    void apiJson<{ trips: PendingMailTripChoice[] }>("/api/trips")
      .then((data) => setTripChoices(data.trips))
      .catch(() => setTripChoices(bootstrap?.trip ? [{ id: tripId, name: bootstrap.trip.name }] : []));
  }, [pendingOpen, tripId, bootstrap?.trip]);

  function goTo(target: JourneyJump) {
    if (summary && target.date < summary.today) setShowEarlier(true);
    setJourneyJump(target);
  }

  const ready = !!bootstrap && summary !== undefined;
  // One navigation hint per arrival, after membership and trip data are loaded.
  const opened = useRef<string | null>(null);
  useEffect(() => {
    if (!panel) { opened.current = null; return; }
    if (!bootstrap?.me || opened.current === panel) return;
    opened.current = panel;
    if (panel === "history") setHistoryOpen(true);
    if (panel === "settings") setTripEditorOpen(true);
    if (panel === "members") setNamePickerOpen(true);
    if (panel === "import") setReviewOpen(true);
    if (panel === "add") setAddChoiceOpen(true);
  }, [panel, bootstrap?.me, setTripEditorOpen, setNamePickerOpen, setHistoryOpen]);

  const dateParam = searchParams.get("date");
  const earlierTarget = !!(dateParam && summary && dateParam < summary.today);
  useEffect(() => {
    if (!ready) return;
    if (dateParam) {
      if (earlierTarget) setShowEarlier(true);
      setJourneyJump({ date: dateParam });
    } else if (jump === "places" || jump === "backlog") {
      jumpTo("backlog");
    } else if (jump === "days") {
      setShowEarlier(true);
      jumpTo("days-section");
    }
  }, [ready, jump, dateParam, earlierTarget]);

  const edit = (value: Idea | Booking) => {
    if (!requireMember()) return;
    if ("title" in value) setIdeaEditor({ open: true, idea: value });
    else if ("fromPlace" in value) setFlightEditor({ open: true, flight: value });
    else if ("origin" in value) setTrainEditor({ open: true, train: value });
    else setStayEditor({ open: true, mode: "edit", stay: value, city: cities.find(c => c.id === value.cityId) ?? null });
  };

  const move = async (idea: Idea, patch: IdeaPatch) => {
    if (busy || savingOrder || !requireMember()) return;
    setBusy(true);
    try {
      const res = await apiJson<{ changeId: number | null }>(`/api/ideas/${encodeURIComponent(idea.id)}`, {
        method: "PATCH", body: JSON.stringify(patch),
      });
      setSchedule(null);
      await refresh();
      toastUndo(patch.scheduledDate
        ? "Scheduled for " + formatDateWithWeekday(patch.scheduledDate) : "Moved to backlog", res.changeId);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Could not move activity.", { tone: "error" });
    } finally {
      setBusy(false);
    }
  };
  const actions: Actions = {
    mode: bootstrap?.trip.transportMode, country: bootstrap?.trip.destinationCountry,
    cities, edit, move, busy, savingOrder, schedule: setSchedule,
    addStay: night => requireMember() && setStayEditor({ open: true, mode: "create", night }),
    reorder: (day, id, index) => {
      if (busy || !requireMember()) return;
      // Retire the prior Undo before this slot starts changing again.
      dismissToast();
      reorder(day, id, index);
    },
  };

  return (
    <main id="journey" className="flex-1 safe-x pt-3 pb-10">
      <SafariHomeScreenHint />

      {loading && !bootstrap ? (
        <div className="space-y-3" aria-busy="true">
          <ShinkansenProgressBar label="Loading itinerary…" className="py-1" />
          <div className="h-11 animate-pulse rounded-full bg-[var(--surface)]" />
          <div className="h-40 animate-pulse rounded-3xl border border-[var(--border)] bg-[var(--surface)]" />
        </div>
      ) : error && !bootstrap ? (
        <div role="alert" className="rounded-2xl border border-[var(--danger)]/30 bg-[var(--danger-bg)] p-4 text-sm text-[var(--danger)]">
          <p className="font-semibold">Could not load the trip</p>
          <p className="mt-1 text-xs">{error}</p>
          <button type="button" onClick={() => void refresh()} className="mt-3 min-h-[44px] rounded-xl border border-[var(--danger)]/40 px-4 text-xs font-semibold">
            Retry
          </button>
        </div>
      ) : (
        <>
          <div className="flex items-center gap-1 min-[360px]:gap-2">
            <h1 tabIndex={-1} className="flex flex-1 items-center gap-1.5 text-xl min-[360px]:text-2xl font-extrabold tracking-tight"><DarumaIcon size={34} />Journey</h1>
            <button className="flex min-h-11 items-center -space-x-1" aria-label="Trip members" onClick={() => setNamePickerOpen(true)}>
              {members.slice(0,3).map(m => <MemberAvatar key={m.id} id={m.id} name={m.name} photoUrl={m.photoUrl} size={26} />)}
              {members.length > 3 && <span className="text-xs">+{members.length-3}</span>}
            </button>
            <button className="flex min-h-11 items-center gap-1 rounded-full bg-[var(--tokyo)] px-3 text-sm font-bold text-black" onClick={() => setAddChoiceOpen(true)}>
              <PlusIcon className="size-4" /> Add
            </button>
          </div>
          <JourneyToday mode={actions.mode} summary={summary} onJump={goTo} />
          <div className="journey-tools flex min-h-12 flex-wrap items-center justify-between pr-[84px] min-[360px]:pr-[104px] sm:justify-start sm:gap-x-5">
            <button className="journey-action" aria-expanded={showTools} aria-controls="journey-tools" aria-label="Trip tools" onClick={() => setShowTools(!showTools)}>
              Tools {showTools ? "▴" : "▾"}
            </button>
            {japan && <Link href={`/trips/${tripId}/entry`} className="journey-action relative">
              <svg
                viewBox="0 0 24 24"
                className="hidden min-[390px]:block h-4 w-4 shrink-0 text-[var(--ink-secondary)]"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <rect x="3" y="3" width="7" height="7" rx="1" />
                <rect x="14" y="3" width="7" height="7" rx="1" />
                <rect x="3" y="14" width="7" height="7" rx="1" />
                <path d="M14 14h3v3h-3z" fill="currentColor" stroke="none" />
                <path d="M19 14h2v2h-2zM14 19h2v2h-2zM18 18h3v3h-3z" fill="currentColor" stroke="none" />
              </svg>
              <span>Entry QR</span>
              {hasEntryQr ? (
                <span
                  className="absolute right-0 top-1 h-2 w-2 rounded-full bg-[var(--rail-green)]"
                  aria-hidden="true"
                />
              ) : null}
            </Link>}
            <a className="journey-action" aria-label="Offline essentials" href={`/offline.html?trip=${encodeURIComponent(tripId)}`}>
              Offline
            </a>
            <button className="journey-action" aria-label="Settings, edit dates and preferences" onClick={() => setTripEditorOpen(true)}>
              Settings
            </button>
          </div>
          <DocumentsFolder
            compact
            documents={documents}
            tripId={tripId}
            onReview={() => setReviewOpen(true)}
            onOpenPendingMail={() => setPendingOpen(true)}
          />
          <div hidden={!showTools} id="journey-tools">
            {showTools && <DepartureReminders key={tripId} tripId={tripId} />}
            <button className="mt-2 flex min-h-11 w-full items-center justify-between rounded-2xl bg-[var(--surface)] px-3 text-sm font-bold"
              onClick={() => { setCityId(cityId ?? cities[0]?.id ?? null); setShowCities(!showCities); }} aria-expanded={showCities}>
              Cities <span aria-hidden="true">{showCities ? "▴" : "▾"}</span>
            </button>
            {showCities && <section className="mt-2 rounded-2xl bg-[var(--surface)] p-3">
              <div className="flex flex-wrap items-center gap-2">
                {cities.map(c => <button key={c.id} className="flex min-h-11 items-center gap-1 rounded-xl border border-[var(--border)] px-1.5 text-xs aria-pressed:border-[var(--tokyo)]" aria-pressed={c.id === cityId} onClick={() => setCityId(c.id)}>
                  <CityPhoto name={c.name} size={24}/>{cityPickerLabel(c, cities)}
                </button>)}
                <button className="journey-action" onClick={() => requireMember() && setCityEditor({ open: true, mode: "create" })}>+ City</button>
              </div>
              {city && <>
                <button className="journey-action" onClick={() => requireMember() && setCityEditor({ open: true, mode: "edit", city })}>Edit {city.name}</button>
                {!city.timeZone && <p className="py-2 text-xs text-[var(--ink-secondary)]">Local time unverified. Edit this city and select a result for its time zone and weather.</p>}
                <SafeLinkedText text={city.notes} />
              </>}
              <button type="button" className="journey-action" aria-haspopup="dialog" onClick={() => weather.open(null, city?.id)}>Weather</button>
            </section>}
          </div>
          {review.length > 0 && <details className="mt-2 rounded-xl bg-[var(--amber-bg)] px-3">
            <summary className="cursor-pointer py-3 text-sm font-bold">Review incomplete bookings ({review.length})</summary>
            {review.map(value => <button key={value.id} className="block min-h-11 text-left text-sm" onClick={() => edit(value)}>
              {"name" in value ? value.name : "origin" in value ? value.origin + " → " + value.destination : value.fromPlace + " → " + value.toPlace} · Edit
            </button>)}
          </details>}
          <nav aria-label="Bookings" className="mt-2 grid grid-cols-3 rounded-2xl bg-[var(--surface)]">
            {bookingLinks(tripId).map(({ kind, label, href }) => (
              <Link key={kind} href={href}
                className="relative flex min-h-11 items-center justify-center gap-1 rounded-2xl text-xs font-bold text-[var(--ink)] before:absolute before:inset-y-3 before:left-0 before:w-px before:bg-[var(--border)] first:before:hidden active:bg-[var(--border)] focus-visible:outline-2 focus-visible:-outline-offset-2 min-[360px]:gap-1.5 min-[360px]:text-sm">
                <span className="dark-asset-blend relative flex size-5 items-center overflow-hidden min-[360px]:size-6">
                  {/* Frame the Shinkansen nose so the long train stays recognizable at icon size. */}
                  <img src={`/images/icon-${kind}.png`} alt=""
                    className={kind === "trains" ? "absolute -left-[45%] w-[400%] max-w-none" : "size-full object-contain"} />
                </span>
                {label}
              </Link>
            ))}
          </nav>
          <DateStrip days={days} today={summary?.today} count={backlog.length} onJump={goTo} folded={foldEarlier} />
          <div id="days-section">
            {earlier >= 2 && <button className="journey-action" aria-expanded={showEarlier} onClick={() => {
              setJourneyJump(null);
              setShowEarlier(!showEarlier);
            }}>{showEarlier ? "Hide" : "Show"} {earlier} earlier days {showEarlier ? "▴" : "▾"}</button>}
            <TransitContext.Provider value={bootstrap?.me && bootstrap.transit ? {
              scope: JSON.stringify([tripId, bootstrap.me.id]), ...bootstrap.transit, now, checks,
              saved: (key, value) => {
                setEstimateLocal(key, value);
                showToast(value ? "Estimate saved for you" : "Estimate reset");
              },
            } : null}>
              {days.map((day, i) => foldEarlier && i < earlier ? null : <DaySection key={day.date} day={day} number={i + 1} actions={actions}
                weather={weather.enabled && now && (cities.length > 0 || i === (foldEarlier ? earlier : 0)) ?
                  <DayWeather weather={weather} date={day.date} now={now} /> : null}
                jump={journeyJump?.date === day.date ? journeyJump : null}
                nextMorning={days[i + 1]?.date === addDays(day.date, 1) ? days[i + 1].items[0] : undefined}
                add={() => requireMember() && setIdeaEditor({ open: true, create: true, cityId: null, date: day.date })} />)}
            </TransitContext.Provider>
            {!days.length && <div className="mt-4 rounded-2xl border border-dashed border-[var(--border-strong)] p-4">
              <h2 className="font-bold">Start your journey</h2>
              <p className="mt-1 text-sm text-[var(--ink-muted)]">Set trip dates or add a dated booking or activity. Save undecided plans below.</p>
              <button className="journey-action" onClick={() => setTripEditorOpen(true)}>Set trip dates</button>
            </div>}
          </div>
          <JourneyBacklog backlog={backlog} actions={actions} />
        </>
      )}

      {weather.selection && now && <CityWeather key={weather.scope} weather={weather} cities={cities} now={now} />}
      <ModalSheet open={!!schedule} title="Schedule activity" subtitle={schedule?.title} onClose={() => setSchedule(null)}>
        {schedule && <>
          <form className="mb-2 flex gap-2" onSubmit={e => {
            e.preventDefault();
            void move(schedule, { scheduledDate: String(new FormData(e.currentTarget).get("date")) });
          }}>
            <input type="date" aria-label="Activity date" name="date" required className="min-w-0 flex-1 rounded-xl bg-[var(--surface)] px-3" />
            <button disabled={busy || savingOrder} className="journey-action">Schedule</button>
          </form>
          {days.map(day => <button key={day.date} disabled={busy || savingOrder} className="block min-h-12 w-full border-b border-[var(--border)] text-left text-sm font-semibold"
            onClick={() => void move(schedule, { scheduledDate: day.date })}>{formatDateWithWeekday(day.date)} · {day.date.slice(0,4)}</button>)}
        </>}
      </ModalSheet>
      <CityEditor
        state={cityEditor}
        onClose={() => setCityEditor({ open: false })}
        onSaved={(city) => setCityId(city.id)}
      />
      <StayEditor state={stayEditor} onClose={() => setStayEditor({ open: false })} />
      <IdeaEditor state={ideaEditor} cities={cities} onClose={() => setIdeaEditor({ open: false })} />
      <FlightEditor state={flightEditor} onClose={() => setFlightEditor({ open: false })} />
      <TrainEditor state={trainEditor} onClose={() => setTrainEditor({ open: false })} />
      <PendingMailSheet
        open={pendingOpen}
        pendingMail={pendingMail}
        trips={tripChoices}
        defaultTripId={tripId}
        onClose={() => setPendingOpen(false)}
        onChanged={async () => {
          await refresh();
          reviewPrompted.current = false;
        }}
        onApproved={(notice) => {
          showToast(
            `Reading ${notice.count} ${notice.count === 1 ? "document" : "documents"} in the background…`,
          );
        }}
      />
      <ImportSheet
        open={reviewOpen}
        cities={cities}
        waitingDocuments={waitingDocuments}
        onClose={() => setReviewOpen(false)}
      />
      <ModalSheet
        open={addChoiceOpen}
        title="Add"
        icon={<PlusIcon className="h-5 w-5 text-[var(--ink)]" />}
        onClose={() => setAddChoiceOpen(false)}
      >
        <div className="grid gap-2">
          <button
            type="button"
            onClick={() => {
              if (!requireMember()) return;
              setAddChoiceOpen(false);
              setReviewOpen(true);
            }}
            className="flex min-h-12 items-center gap-3 rounded-2xl bg-[var(--surface)] px-4 text-sm font-semibold"
          >
            <FolderIcon className="size-4" />
            {waitingDocuments.length ? "Review documents" : "Import bookings"}
          </button>
          <button
            type="button"
            onClick={() => {
              if (!requireMember()) return;
              setAddChoiceOpen(false);
              setFlightEditor({ open: true });
            }}
            className="flex min-h-[48px] items-center gap-3 rounded-2xl bg-[var(--surface)] px-4 text-left text-sm font-semibold text-[var(--ink)]"
          >
            <FlightIcon className="h-4 w-4" />
            Flight
          </button>
          <button
            type="button"
            onClick={() => {
              if (!requireMember()) return;
              setAddChoiceOpen(false);
              setTrainEditor({ open: true });
            }}
            className="flex min-h-[48px] items-center gap-3 rounded-2xl bg-[var(--surface)] px-4 text-left text-sm font-semibold text-[var(--ink)]"
          >
            <TrainIcon className="h-4 w-4" />
            Train
          </button>
          <button
            type="button"
            onClick={() => {
              if (!requireMember()) return;
              setAddChoiceOpen(false);
              setStayEditor({ open: true, mode: "create", city: null });
            }}
            className="flex min-h-[48px] items-center gap-3 rounded-2xl bg-[var(--surface)] px-4 text-left text-sm font-semibold text-[var(--ink)]"
          >
            <BedIcon className="h-4 w-4" />
            Hotel
          </button>
          <button
            type="button"
            onClick={() => {
              if (!requireMember()) return;
              setAddChoiceOpen(false);
              setIdeaEditor({ open: true, create: true, cityId: null });
            }}
            className="flex min-h-[48px] items-center gap-3 rounded-2xl bg-[var(--surface)] px-4 text-left text-sm font-semibold text-[var(--ink)]"
          >
            <PinIcon className="h-4 w-4" />
            Activity
          </button>
        </div>
      </ModalSheet>
    </main>
  );
}

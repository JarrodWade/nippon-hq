"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import type { City, Idea, IdeaCategory, TripDocument, PhotoBooking } from "@/lib/contract";
import { googleMapsSearchUrl } from "@/lib/places/links";
import { BookingFields, SchedulePicker } from "./BookingFields";
import { useBooking } from "./booking-form";
import { apiJson } from "./api";
import type { JourneyDay } from "@/lib/journey";
import { activityDayContext } from "@/lib/activity-day";
import { ActivityDayPicker } from "./ActivityDayPicker";
import { IDEA_CATEGORIES, cityPickerLabel, formatDateWithWeekday } from "./city-theme";
import { DocumentAttach, firstImageId } from "./DocumentAttach";
import { FormActions, FormGroup, FormInput, FormRow, FormSelect, FormStack, FormTextarea, iosField } from "./FormBits";
import { PlaceSuggest } from "./PlaceSuggest";
import { safeHttpUrl } from "./safe-url";
import { CityLineMark, ModalSheet } from "./StationBadge";
import { CategoryIcon, PinIcon } from "./TripIcons";
import { directions, travelRoute } from "@/lib/journey-places";
import { useTrip } from "./TripProvider";

export type IdeaEditorState =
  | { open: false }
  | { open: true; idea: Idea }
  | { open: true; create: true; cityId: string | null; date?: string };

function optionalUrl(label: string, value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const safe = safeHttpUrl(trimmed);
  if (!safe) throw new Error(`${label} must start with http:// or https://`);
  return safe;
}

function isCreate(state: IdeaEditorState): state is { open: true; create: true; cityId: string | null; date?: string } {
  return state.open && "create" in state;
}

export function IdeaEditor({
  state,
  days = [],
  cities,
  ticket,
  photo,
  onClose,
}: {
  state: IdeaEditorState;
  days?: JourneyDay[];
  cities: City[];
  photo?: PhotoBooking;
  ticket?: { title: string; time: string; onCreated: (idea: Idea) => void };
  onClose: () => void;
}) {
  const { bootstrap, requireMember, upsertIdeaLocal, removeIdeaLocal, toastUndo, refresh } = useTrip();
  const idea = state.open && "idea" in state ? state.idea : null;
  const creating = isCreate(state);
  const [title, setTitle] = useState("");
  const [titleEdited, setTitleEdited] = useState(false);
  const [category, setCategory] = useState<IdeaCategory>("food");
  const transport = category === "travel";
  const booking = useBooking("travel", state.open, idea);
  const [cityId, setCityId] = useState<string | null>(null);
  const [area, setArea] = useState("");
  const [notes, setNotes] = useState("");
  const [origin, setOrigin] = useState("");
  const [destination, setDestination] = useState("");
  const [routeEdited, setRouteEdited] = useState(false);
  const [url, setUrl] = useState("");
  const [mapUrl, setMapUrl] = useState("");
  const [reservationUrl, setReservationUrl] = useState("");
  const [ticketUrl, setTicketUrl] = useState("");
  const [documents, setDocuments] = useState<TripDocument[]>([]);
  const [startTime, setStartTime] = useState("");
  const [choosing, setChoosing] = useState(false);
  const [date, setDate] = useState("");
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const seededRef = useRef<string | null>(null);

  useEffect(() => {
    if (!state.open) {
      setChoosing(false);
      seededRef.current = null;
      return;
    }
    const seedKey = creating ? `create:${state.cityId ?? "whole"}` : idea?.id ?? null;
    if (!seedKey || seededRef.current === seedKey) return;
    seededRef.current = seedKey;
    setSaving(false);
    setDeleting(false);
    setTitleEdited(false);
    const route = idea?.mapUrl?.includes("travelmode=driving") ? travelRoute(idea) : null;
    setOrigin(route?.from ?? "");
    setDestination(route?.to ?? "");
    setRouteEdited(false);
    setErr(null);
    if (idea) {
      setTitle(idea.title);
      setCategory(idea.category);
      setCityId(idea.cityId);
      setArea(idea.area);
      setNotes(idea.category === "travel" ? "" : idea.notes);
      setUrl(idea.category === "travel" ? "" : idea.url ?? "");
      setMapUrl(idea.mapUrl ?? "");
      setReservationUrl(idea.category === "travel" ? "" : idea.reservationUrl ?? "");
      setTicketUrl(idea.category === "travel" ? "" : idea.ticketUrl ?? "");
      setDocuments(idea.category === "travel" ? [] : idea.documents?.filter(d => !d.original) ?? []);
      setStartTime(photo?.time ?? idea.startTime ?? "");
      setDate(photo?.date ?? idea.scheduledDate ?? "");
    } else {
      setTitle(photo?.name ?? ticket?.title ?? "");
      setCategory(photo && (photo.kind === "coffee" || photo.kind === "sites" || photo.kind === "events") ? photo.kind : ticket ? "events" : "food");
      setCityId(creating ? state.cityId : null);
      setArea("");
      setNotes("");
      setUrl("");
      setMapUrl("");
      setReservationUrl("");
      setTicketUrl("");
      setDocuments([]);
      setStartTime(photo?.time ?? ticket?.time ?? "");
      setDate(creating ? state.date ?? "" : "");
    }
  }, [state, creating, idea, ticket, photo]);

  if (!state.open) return null;
  if (!creating && !idea) return null;

  const selected = date && days.find(day => day.date === date);
  const context = selected ? activityDayContext(selected, cities) : null;
  const city = cities.find((c) => c.id === cityId) ?? null;

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    if (!requireMember() || saving || booking.uploading) return;
    const trimmed = title.trim();
    if (!trimmed) {
      setErr("Title is required.");
      return;
    }
    let safeLink: string | null;
    let safeMap: string | null;
    let safeRes: string | null;
    let safeTicket: string | null;
    try {
      safeLink = optionalUrl("Link", url);
      if (category === "travel" && routeEdited && Boolean(origin.trim()) !== Boolean(destination.trim())) {
        setErr("Enter both ends of the drive, or clear both fields.");
        return;
      }
      safeMap = category === "travel" && routeEdited && origin.trim()
        ? directions(destination.trim(), origin.trim(), null, null, "driving")
        : optionalUrl(
        "Map link",
        ((category !== "travel" || !routeEdited) && mapUrl.trim()) || googleMapsSearchUrl(trimmed, [area, city?.name ?? ""].filter(Boolean).join(" ")),
      );
      safeRes = optionalUrl("Reservation link", reservationUrl);
      safeTicket = optionalUrl("Ticket link", ticketUrl);
    } catch (urlErr) {
      setErr(urlErr instanceof Error ? urlErr.message : "Invalid link.");
      return;
    }
    const time = startTime.trim();
    if (time && !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) {
      setErr("Time must be HH:MM.");
      return;
    }
    setSaving(true);
    setErr(null);
    try {
      const plan = {
        title: trimmed,
        category,
        cityId,
        area: area.trim(),
        mapUrl: transport && idea && !routeEdited && mapUrl === (idea.mapUrl ?? "") ? idea.mapUrl : safeMap,
        startTime: time || null,
        // Preserve an undated legacy day when editing unrelated fields.
        scheduledDate: !date && idea?.day && !idea.scheduledDate ? undefined : date || null,
      };
      const sharedDocuments = documents.filter(d => !d.original);
      const body = transport ? booking.payload(plan) : {
        ...plan, notes: notes.trim(), url: safeLink, reservationUrl: safeRes, ticketUrl: safeTicket,
        confirmationImageId: firstImageId(sharedDocuments), documents: sharedDocuments,
      };
      if (idea) {
        const res = await apiJson<{ idea: Idea; changeId: number | null }>(
          `/api/ideas/${encodeURIComponent(idea.id)}`,
          { method: "PATCH", body: JSON.stringify(body) },
        );
        upsertIdeaLocal(res.idea);
        toastUndo("Activity updated", booking.privateEdit ? null : res.changeId);
      } else {
        const res = await apiJson<{ idea: Idea; changeId: number | null }>("/api/ideas", {
          method: "POST",
          body: JSON.stringify(body),
        });
        upsertIdeaLocal(res.idea);
        toastUndo(`Added ${res.idea.title}`, booking.privateEdit ? null : res.changeId);
        ticket?.onCreated(res.idea);
      }
      onClose();
      void refresh();
    } catch (error) {
      setErr(error instanceof Error ? error.message : "Could not save activity.");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!idea || deleting || (idea.category === "travel" && !booking.confirmDelete())) return;
    setDeleting(true);
    try {
      const res = await apiJson<{ ok: boolean; changeId: number | null }>(
        `/api/ideas/${encodeURIComponent(idea.id)}`,
        { method: "DELETE" },
      );
      removeIdeaLocal(idea.id);
      onClose();
      toastUndo(`Removed ${idea.title}`, res.changeId);
      void refresh();
    } catch (error) {
      setErr(error instanceof Error ? error.message : "Could not remove activity.");
    } finally {
      setDeleting(false);
    }
  };

  return (
    <>
    <ModalSheet
      open={state.open}
      title={creating ? "Add an activity" : "Activity"}
      subtitle={ticket ? "This activity is shared with your trip. Your ticket photo stays private." : undefined}
      icon={
        city ? (
          <CityLineMark name={city.name} size={28} />
        ) : (
          <PinIcon className="h-5 w-5 text-[var(--ink)]" />
        )
      }
      dismissible={!saving && !booking.uploading}
      onClose={() => { if (booking.allowClose()) onClose(); }}
    >
      <form onSubmit={(e) => void handleSave(e)} className="space-y-4">

        <FormGroup
          title="Activity"
          icon={<PinIcon className="h-3.5 w-3.5" />}
          mark={city ? <CityLineMark name={city.name} /> : undefined}
        >
          <div>
            <FormRow label="Title" htmlFor="idea-title">
              <FormInput
                id="idea-title"
                {...iosField.words}
                required
                value={title}
                onChange={(e) => {
                  setTitle(e.target.value);
                  setTitleEdited(true);
                }}
              />
            </FormRow>
            <div className="px-3.5 pb-2">
              <PlaceSuggest
                query={titleEdited ? title : ""}
                city={city?.name}
                onPick={(hit) => {
                  setTitle(hit.name);
                  if (hit.area) setArea(hit.area);
                  setMapUrl(hit.mapsUrl);
                }}
              />
            </div>
          </div>
          <FormRow label="City" htmlFor="idea-city">
            <FormSelect
              id="idea-city"
              value={cityId ?? ""}
              onChange={(e) => {
                const next = e.target.value || null;
                setCityId(next);
              }}
            >
              <option value="">Optional</option>
              {cities.map((c) => (
                <option key={c.id} value={c.id}>
                  {cityPickerLabel(c, cities)}
                </option>
              ))}
            </FormSelect>
          </FormRow>
          <FormRow label="Area" htmlFor="idea-area">
            <FormInput id="idea-area" {...iosField.words} value={area} onChange={(e) => setArea(e.target.value)} />
          </FormRow>
          <div className="flex min-h-12 items-center gap-2 px-3.5">
            {days.length ? (
              <button type="button" aria-haspopup="dialog" disabled={saving || deleting}
                className="flex min-h-12 min-w-0 flex-1 items-center gap-2 py-2 text-left" onClick={() => setChoosing(true)}>
                <span className="text-[15px]">Date</span>
                <span className="min-w-0 flex-1 text-right text-sm font-semibold [overflow-wrap:anywhere]">
                  {date ? formatDateWithWeekday(date) + ", " + date.slice(0, 4) : "Choose a trip day"}
                  {context?.place && <span className="block text-xs text-[var(--ink-secondary)]">{context.place}</span>}
                </span>
                <span aria-hidden="true" className="text-lg text-[var(--ink-muted)]">›</span>
              </button>
            ) : <>
              <label htmlFor="idea-date" className="text-[15px]">Date</label>
              <FormInput id="idea-date" type="date" className="min-w-0 flex-1" value={date} onChange={e => setDate(e.target.value)} />
            </>}
            {date && <button type="button" onClick={() => setDate("")} className="journey-action min-w-11 justify-center">Clear</button>}
          </div>
          <p className="px-3.5 py-2 text-xs text-[var(--ink-muted)]">{date ? "Leave time empty to move this activity between bookings." : "No date saves this activity to the backlog."}</p>
          <FormRow label="Time" htmlFor="idea-time">
            <FormInput id="idea-time" {...iosField.time} value={startTime} onChange={(e) => setStartTime(e.target.value)} />
          </FormRow>
        </FormGroup>

        <div>
          <span className="mb-1.5 flex items-center gap-1.5 px-1 text-[11px] font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
            <CategoryIcon category={category} className="h-3.5 w-3.5 text-[var(--ink)]" />
            Category
          </span>
          {idea?.needsTypeReview ? (
            <p className="mb-1.5 px-1 text-xs text-[var(--ink-muted)]">This type needs a review. Pick Food, Coffee, Sites, Events, or Travel.</p>
          ) : null}
          <div className="flex flex-wrap gap-1.5">
            {IDEA_CATEGORIES.map((cat) => (
              <button
                key={cat.value}
                type="button"
                aria-pressed={category === cat.value}
                onClick={() => {
                  if (cat.value === category) return;
                  if (transport && (booking.draft || booking.reservations.length || booking.uploading)) {
                    setErr("Keep this plan in Travel while it has reservations.");
                    return;
                  }
                  if (cat.value === "travel" && (booking.uploading || url || notes || documents.length || reservationUrl || ticketUrl)) {
                    setErr("Move shared links, notes and files out of this activity before changing it to Travel.");
                    return;
                  }
                  setErr(null);
                  setCategory(cat.value);
                }}
                className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-full border px-3 text-xs font-semibold ${
                  category === cat.value
                    ? "border-transparent bg-[var(--ink)] text-[var(--bg)]"
                    : "border-[var(--border)] bg-[var(--surface)] text-[var(--ink)]"
                }`}
              >
                <CategoryIcon category={cat.value} className="h-3.5 w-3.5" />
                {cat.label}
              </button>
            ))}
          </div>
        </div>

        {transport && <SchedulePicker form={booking} />}
        {category === "travel" && (bootstrap?.trip.transportMode === "driving" || mapUrl.includes("travelmode=driving")) &&
          <FormGroup title="Drive · optional">
            <FormRow label="From" htmlFor="drive-origin">
              <FormInput id="drive-origin" {...iosField.words} value={origin} maxLength={160}
                onChange={e => { setRouteEdited(true); setOrigin(e.target.value); }} />
            </FormRow>
            <FormRow label="To" htmlFor="drive-destination">
              <FormInput id="drive-destination" {...iosField.words} value={destination} maxLength={160}
                onChange={e => { setRouteEdited(true); setDestination(e.target.value); }} />
            </FormRow>
            <p className="px-3.5 py-2 text-xs text-[var(--ink-muted)]">Use the departure city and its local date and time above. Each driving day can have its own activity. Editing endpoints replaces the Map link.</p>
          </FormGroup>}
        <FormGroup title="Links" icon={<PinIcon className="h-3.5 w-3.5" />}>
          {!transport && <FormRow label="Link" htmlFor="idea-url">
            <FormInput id="idea-url" {...iosField.url} value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://" />
          </FormRow>}
          <FormRow label="Map" htmlFor="idea-map">
            <FormInput id="idea-map" {...iosField.url} disabled={category === "travel" && routeEdited} value={category === "travel" && routeEdited ? (origin.trim() && destination.trim() ? directions(destination.trim(), origin.trim(), null, null, "driving") : "") : mapUrl} onChange={(e) => setMapUrl(e.target.value)} placeholder="https://" />
          </FormRow>
          {!transport && <>
          <FormRow label="Reserve" htmlFor="idea-res">
            <FormInput
              id="idea-res"
              {...iosField.url}
              value={reservationUrl}
              onChange={(e) => setReservationUrl(e.target.value)}
              placeholder="https://"
            />
          </FormRow>
          <FormRow label="Ticket" htmlFor="idea-ticket">
            <FormInput id="idea-ticket" {...iosField.url} value={ticketUrl} onChange={(e) => setTicketUrl(e.target.value)} placeholder="https://" />
          </FormRow>
          <FormStack label="Notes" htmlFor="idea-notes">
            <FormTextarea id="idea-notes" {...iosField.sentences} rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} />
          </FormStack>
          </>}
        </FormGroup>
        {transport ? <BookingFields form={booking} /> : <>
          <DocumentAttach documents={documents} onChange={setDocuments} onError={setErr}
            onUploading={booking.setUploading} linkFieldId="idea-res" />
        </>}

        {err ? (
          <div role="alert" className="rounded-xl border border-[var(--danger)]/30 bg-[var(--danger-bg)] px-3.5 py-2.5 text-sm text-[var(--danger)]">
            {err}
          </div>
        ) : null}
        <FormActions
          saving={saving || booking.uploading}
          deleting={deleting}
          onDelete={idea && (idea.category !== "travel" || (booking.canDelete && !booking.draft)) ? () => void handleDelete() : undefined}
        />
      </form>
    </ModalSheet>
    {choosing && <ActivityDayPicker days={days} cities={cities} subtitle={title.trim()} selected={date}
      busy={saving || deleting} onClose={() => setChoosing(false)}
      onPick={next => { setDate(next); setChoosing(false); }} />}
    </>
  );
}

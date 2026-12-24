"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import type { City, Idea, IdeaCategory, TripDocument } from "@/lib/contract";
import { googleMapsSearchUrl } from "@/lib/places/links";
import { apiJson } from "./api";
import { IDEA_CATEGORIES, cityPickerLabel, formatDayHeading, getCityTheme } from "./city-theme";
import { DocumentAttach, firstImageId } from "./DocumentAttach";
import { FormActions, FormGroup, FormInput, FormRow, FormSelect, FormStack, FormTextarea, iosField } from "./FormBits";
import { PlaceSuggest } from "./PlaceSuggest";
import { safeHttpUrl } from "./safe-url";
import { CityLineMark, DayStationBadge, ModalSheet } from "./StationBadge";
import { CategoryIcon, PinIcon } from "./TripIcons";
import { useTrip } from "./TripProvider";

export type IdeaEditorState =
  | { open: false }
  | { open: true; idea: Idea }
  | { open: true; create: true; cityId: string | null };

function optionalUrl(label: string, value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const safe = safeHttpUrl(trimmed);
  if (!safe) throw new Error(`${label} must start with http:// or https://`);
  return safe;
}

function isCreate(state: IdeaEditorState): state is { open: true; create: true; cityId: string | null } {
  return state.open && "create" in state;
}

export function IdeaEditor({
  state,
  cities,
  onClose,
}: {
  state: IdeaEditorState;
  cities: City[];
  onClose: () => void;
}) {
  const { requireMember, upsertIdeaLocal, removeIdeaLocal, toastUndo, refresh } = useTrip();
  const idea = state.open && "idea" in state ? state.idea : null;
  const creating = isCreate(state);
  const [title, setTitle] = useState("");
  const [titleEdited, setTitleEdited] = useState(false);
  const [category, setCategory] = useState<IdeaCategory>("food");
  const [cityId, setCityId] = useState<string | null>(null);
  const [area, setArea] = useState("");
  const [notes, setNotes] = useState("");
  const [url, setUrl] = useState("");
  const [mapUrl, setMapUrl] = useState("");
  const [reservationUrl, setReservationUrl] = useState("");
  const [ticketUrl, setTicketUrl] = useState("");
  const [documents, setDocuments] = useState<TripDocument[]>([]);
  const [startTime, setStartTime] = useState("");
  const [day, setDay] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const seededRef = useRef<string | null>(null);

  useEffect(() => {
    if (!state.open) {
      seededRef.current = null;
      return;
    }
    const seedKey = creating ? `create:${state.cityId ?? "whole"}` : idea?.id ?? null;
    if (!seedKey || seededRef.current === seedKey) return;
    seededRef.current = seedKey;
    setSaving(false);
    setDeleting(false);
    setTitleEdited(false);
    setErr(null);
    if (idea) {
      setTitle(idea.title);
      setCategory(idea.category);
      setCityId(idea.cityId);
      setArea(idea.area);
      setNotes(idea.notes);
      setUrl(idea.url ?? "");
      setMapUrl(idea.mapUrl ?? "");
      setReservationUrl(idea.reservationUrl ?? "");
      setTicketUrl(idea.ticketUrl ?? "");
      setDocuments(idea.documents ?? []);
      setStartTime(idea.startTime ?? "");
      setDay(idea.day);
    } else {
      setTitle("");
      setCategory("food");
      setCityId(creating ? state.cityId : null);
      setArea("");
      setNotes("");
      setUrl("");
      setMapUrl("");
      setReservationUrl("");
      setTicketUrl("");
      setDocuments([]);
      setStartTime("");
      setDay(null);
    }
  }, [state, creating, idea]);

  if (!state.open) return null;
  if (!creating && !idea) return null;

  const city = cities.find((c) => c.id === cityId) ?? null;
  const cityTheme = city ? getCityTheme(city.name) : null;

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    if (!requireMember()) return;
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
      safeMap = optionalUrl(
        "Map link",
        mapUrl.trim() || googleMapsSearchUrl(trimmed, [area, city?.name ?? ""].filter(Boolean).join(" ")),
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
      const body = {
        title: trimmed,
        category,
        cityId,
        area: area.trim(),
        notes: notes.trim(),
        url: safeLink,
        mapUrl: safeMap,
        reservationUrl: safeRes,
        ticketUrl: safeTicket,
        confirmationImageId: firstImageId(documents),
        documents,
        startTime: time || null,
        day: cityId ? day : null,
      };
      if (idea) {
        const res = await apiJson<{ idea: Idea; changeId: number | null }>(
          `/api/ideas/${encodeURIComponent(idea.id)}`,
          { method: "PATCH", body: JSON.stringify(body) },
        );
        upsertIdeaLocal(res.idea);
        toastUndo("Activity updated", res.changeId);
      } else {
        const res = await apiJson<{ idea: Idea; changeId: number | null }>("/api/ideas", {
          method: "POST",
          body: JSON.stringify(body),
        });
        upsertIdeaLocal(res.idea);
        toastUndo(`Added ${res.idea.title}`, res.changeId);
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
    if (!idea || deleting) return;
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
    <ModalSheet
      open={state.open}
      title={creating ? "Add an activity" : "Activity"}
      icon={
        city && cityTheme && day != null ? (
          <DayStationBadge dayNumber={day} cityCode={cityTheme.code} colorVar={cityTheme.cssVar} size={36} />
        ) : city ? (
          <CityLineMark name={city.name} size={28} />
        ) : (
          <PinIcon className="h-5 w-5 text-[var(--ink)]" />
        )
      }
      onClose={onClose}
    >
      <form onSubmit={(e) => void handleSave(e)} className="space-y-4">
        {err ? (
          <div role="alert" className="rounded-xl border border-[var(--danger)]/30 bg-[var(--danger-bg)] px-3.5 py-2.5 text-sm text-[var(--danger)]">
            {err}
          </div>
        ) : null}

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
                if (!next) setDay(null);
              }}
            >
              <option value="">Whole trip</option>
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
                onClick={() => setCategory(cat.value)}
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

        {city && city.dayCount > 0 ? (
          <div>
            <span className="mb-1.5 flex items-center gap-1.5 px-1 text-[11px] font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
              {day != null && cityTheme ? (
                <DayStationBadge dayNumber={day} cityCode={cityTheme.code} colorVar={cityTheme.cssVar} size={32} />
              ) : (
                <CityLineMark name={city.name} size={18} />
              )}
              Day
            </span>
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => setDay(null)}
                className={`min-h-[44px] rounded-full border px-3 text-xs font-semibold ${
                  day === null ? "border-transparent bg-[var(--ink)] text-[var(--bg)]" : "border-[var(--border)] bg-[var(--surface)]"
                }`}
              >
                Backlog
              </button>
              {Array.from({ length: city.dayCount }, (_, i) => i + 1).map((n) => {
                const heading = formatDayHeading(n, city.startDate);
                return (
                  <button
                    key={n}
                    type="button"
                    onClick={() => setDay(n)}
                    className={`min-h-[44px] rounded-full border px-3 text-xs font-semibold ${
                      day === n ? "border-transparent bg-[var(--ink)] text-[var(--bg)]" : "border-[var(--border)] bg-[var(--surface)]"
                    }`}
                  >
                    {heading.dateLabel ? `${heading.primary} · ${heading.dateLabel}` : heading.primary}
                  </button>
                );
              })}
            </div>
          </div>
        ) : null}

        <FormGroup title="Links" icon={<PinIcon className="h-3.5 w-3.5" />}>
          <FormRow label="Link" htmlFor="idea-url">
            <FormInput id="idea-url" {...iosField.url} value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://" />
          </FormRow>
          <FormRow label="Map" htmlFor="idea-map">
            <FormInput id="idea-map" {...iosField.url} value={mapUrl} onChange={(e) => setMapUrl(e.target.value)} placeholder="https://" />
          </FormRow>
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
        </FormGroup>
        <DocumentAttach documents={documents} onChange={setDocuments} onError={setErr} linkFieldId="idea-res" />

        <FormActions
          saving={saving}
          deleting={deleting}
          onDelete={idea ? () => void handleDelete() : undefined}
        />
      </form>
    </ModalSheet>
  );
}

"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import type { City, Idea, IdeaCategory } from "@/lib/contract";
import { googleMapsSearchUrl } from "@/lib/places/links";
import { apiJson } from "./api";
import { IDEA_CATEGORIES, formatDayHeading } from "./city-theme";
import { PlaceSuggest } from "./PlaceSuggest";
import { safeHttpUrl } from "./safe-url";
import { ModalSheet } from "./StationBadge";
import { CategoryIcon } from "./TripIcons";
import { useTrip } from "./TripProvider";

export type IdeaEditorState =
  | { open: false }
  | { open: true; idea: Idea };

function optionalUrl(label: string, value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const safe = safeHttpUrl(trimmed);
  if (!safe) throw new Error(`${label} must start with http:// or https://`);
  return safe;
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
  const idea = state.open ? state.idea : null;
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
  const [confirmationImageId, setConfirmationImageId] = useState<string | null>(null);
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
    if (seededRef.current === state.idea.id) return;
    seededRef.current = state.idea.id;
    const row = state.idea;
    setSaving(false);
    setDeleting(false);
    setTitle(row.title);
    setTitleEdited(false);
    setCategory(row.category);
    setCityId(row.cityId);
    setArea(row.area);
    setNotes(row.notes);
    setUrl(row.url ?? "");
    setMapUrl(row.mapUrl ?? "");
    setReservationUrl(row.reservationUrl ?? "");
    setTicketUrl(row.ticketUrl ?? "");
    setConfirmationImageId(row.confirmationImageId);
    setStartTime(row.startTime ?? "");
    setDay(row.day);
    setErr(null);
  }, [state]);

  if (!state.open || !idea) return null;

  const city = cities.find((c) => c.id === cityId) ?? null;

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
      const res = await apiJson<{ idea: Idea; changeId: number | null }>(
        `/api/ideas/${encodeURIComponent(idea.id)}`,
        {
          method: "PATCH",
          body: JSON.stringify({
            title: trimmed,
            category,
            cityId,
            area: area.trim(),
            notes: notes.trim(),
            url: safeLink,
            mapUrl: safeMap,
            reservationUrl: safeRes,
            ticketUrl: safeTicket,
            confirmationImageId,
            startTime: time || null,
            day: cityId ? day : null,
          }),
        },
      );
      upsertIdeaLocal(res.idea);
      toastUndo("Idea updated", res.changeId);
      onClose();
      void refresh();
    } catch (error) {
      setErr(error instanceof Error ? error.message : "Could not save idea.");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (deleting) return;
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
      setErr(error instanceof Error ? error.message : "Could not remove idea.");
    } finally {
      setDeleting(false);
    }
  };

  return (
    <ModalSheet open={state.open} title="Idea" onClose={onClose}>
      <form onSubmit={(e) => void handleSave(e)} className="space-y-4">
        {err ? (
          <div role="alert" className="rounded-xl border border-[var(--danger)]/30 bg-[var(--danger-bg)] px-3.5 py-2.5 text-sm text-[var(--danger)]">
            {err}
          </div>
        ) : null}

        <div>
          <label htmlFor="idea-title" className="block text-xs font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
            Title
          </label>
          <input
            id="idea-title"
            type="text"
            required
            value={title}
            onChange={(e) => {
              setTitle(e.target.value);
              setTitleEdited(true);
            }}
            autoComplete="off"
            className="mt-1.5 min-h-[46px] w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3.5 text-base text-[var(--ink)]"
          />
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

        <div>
          <span className="block text-xs font-semibold uppercase tracking-wider text-[var(--ink-muted)]">Category</span>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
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

        <div>
          <label htmlFor="idea-city" className="block text-xs font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
            City
          </label>
          <select
            id="idea-city"
            value={cityId ?? ""}
            onChange={(e) => {
              const next = e.target.value || null;
              setCityId(next);
              if (!next) setDay(null);
            }}
            className="mt-1.5 min-h-[46px] w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3.5 text-base text-[var(--ink)]"
          >
            <option value="">Whole trip</option>
            {cities.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </div>

        {city && city.dayCount > 0 ? (
          <div>
            <span className="block text-xs font-semibold uppercase tracking-wider text-[var(--ink-muted)]">Day</span>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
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

        <div>
          <label htmlFor="idea-area" className="block text-xs font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
            Area
          </label>
          <input
            id="idea-area"
            type="text"
            value={area}
            onChange={(e) => setArea(e.target.value)}
            className="mt-1.5 min-h-[46px] w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3.5 text-base text-[var(--ink)]"
          />
        </div>

        <div>
          <label htmlFor="idea-time" className="block text-xs font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
            Time
          </label>
          <input
            id="idea-time"
            type="text"
            value={startTime}
            onChange={(e) => setStartTime(e.target.value)}
            placeholder="09:30"
            className="mt-1.5 min-h-[46px] w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3.5 text-base text-[var(--ink)]"
          />
        </div>

        <div>
          <label htmlFor="idea-notes" className="block text-xs font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
            Notes
          </label>
          <textarea
            id="idea-notes"
            rows={3}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            className="mt-1.5 w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2.5 text-base text-[var(--ink)]"
          />
        </div>

        <div>
          <label htmlFor="idea-url" className="block text-xs font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
            Link
          </label>
          <input
            id="idea-url"
            type="url"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            className="mt-1.5 min-h-[46px] w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3.5 text-base text-[var(--ink)]"
          />
        </div>
        <div>
          <label htmlFor="idea-map" className="block text-xs font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
            Map link
          </label>
          <input
            id="idea-map"
            type="url"
            value={mapUrl}
            onChange={(e) => setMapUrl(e.target.value)}
            className="mt-1.5 min-h-[46px] w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3.5 text-base text-[var(--ink)]"
          />
        </div>
        <div>
          <label htmlFor="idea-res" className="block text-xs font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
            Reservation link
          </label>
          <input
            id="idea-res"
            type="url"
            value={reservationUrl}
            onChange={(e) => setReservationUrl(e.target.value)}
            className="mt-1.5 min-h-[46px] w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3.5 text-base text-[var(--ink)]"
          />
        </div>
        <div>
          <label htmlFor="idea-ticket" className="block text-xs font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
            Ticket link
          </label>
          <input
            id="idea-ticket"
            type="url"
            value={ticketUrl}
            onChange={(e) => setTicketUrl(e.target.value)}
            className="mt-1.5 min-h-[46px] w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3.5 text-base text-[var(--ink)]"
          />
        </div>
        <div>
          <label htmlFor="idea-confirm-photo" className="block text-xs font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
            Confirmation photo
          </label>
          <label className="mt-1.5 flex min-h-[46px] cursor-pointer items-center justify-center rounded-xl border border-[var(--border)] bg-[var(--surface)] text-sm font-semibold text-[var(--ink)]">
            {confirmationImageId ? "Replace confirmation photo" : "Add a confirmation photo"}
            <input
              id="idea-confirm-photo"
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="sr-only"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                const form = new FormData();
                form.set("image", file, file.name);
                void apiJson<{ id: string }>("/api/images", { method: "POST", body: form })
                  .then((res) => setConfirmationImageId(res.id))
                  .catch((error: unknown) => setErr(error instanceof Error ? error.message : "Could not save photo."));
              }}
            />
          </label>
          {confirmationImageId ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={`/api/images/${encodeURIComponent(confirmationImageId)}`} alt="" className="mt-2 max-h-32 max-w-full rounded-xl object-contain" />
          ) : null}
        </div>

        <div className="flex gap-2.5 pt-1">
          <button
            type="button"
            disabled={saving || deleting}
            onClick={() => void handleDelete()}
            className="min-h-[48px] rounded-xl border border-[var(--danger)]/40 bg-[var(--danger-bg)] px-4 text-sm font-semibold text-[var(--danger)] disabled:opacity-50"
          >
            {deleting ? "..." : "Delete"}
          </button>
          <button
            type="submit"
            disabled={saving || deleting}
            className="min-h-[48px] flex-1 rounded-xl bg-[var(--tokyo)] text-sm font-semibold text-white disabled:opacity-50"
          >
            {saving ? "Saving..." : "Save"}
          </button>
        </div>
      </form>
    </ModalSheet>
  );
}

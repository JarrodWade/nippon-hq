"use client";

import { useMemo, useState, type FormEvent } from "react";
import type { ItemCategory, ItineraryItem } from "@/lib/contract";
import { apiJson } from "./api";
import { formatDayHeading, getCityTheme, PRIMARY_CITIES } from "./city-theme";
import { safeHttpUrl } from "./safe-url";
import { DayStationBadge, ModalSheet, SafeLinkedText } from "./StationBadge";
import { useTrip } from "./TripProvider";

const CATEGORIES: { value: ItemCategory; label: string }[] = [
  { value: "food", label: "Food" },
  { value: "sight", label: "Sight" },
  { value: "travel", label: "Travel" },
  { value: "stay", label: "Stay" },
  { value: "activity", label: "Activity" },
];

type EditorState =
  | { open: false }
  | { open: true; mode: "create"; defaultDay: number; defaultCity: string }
  | { open: true; mode: "edit"; item: ItineraryItem };

function ItemEditorSheet({
  state,
  onClose,
}: {
  state: EditorState;
  onClose: () => void;
}) {
  const { upsertItemLocal, removeItemLocal, showToast, refresh } = useTrip();
  const initialItem = state.open && state.mode === "edit" ? state.item : null;

  const [dayNumber, setDayNumber] = useState(() =>
    initialItem
      ? String(initialItem.dayNumber)
      : state.open && state.mode === "create"
        ? String(state.defaultDay)
        : "1",
  );
  const [city, setCity] = useState(() =>
    initialItem
      ? initialItem.city
      : state.open && state.mode === "create"
        ? state.defaultCity
        : "Tokyo",
  );
  const [startTime, setStartTime] = useState(() => initialItem?.startTime ?? "");
  const [title, setTitle] = useState(() => initialItem?.title ?? "");
  const [category, setCategory] = useState<ItemCategory>(() => initialItem?.category ?? "activity");
  const [notes, setNotes] = useState(() => initialItem?.notes ?? "");
  const [mapUrl, setMapUrl] = useState(() => initialItem?.mapUrl ?? "");
  const [reservationUrl, setReservationUrl] = useState(() => initialItem?.reservationUrl ?? "");
  const [ticketUrl, setTicketUrl] = useState(() => initialItem?.ticketUrl ?? "");
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  if (!state.open) return null;

  const validateOptionalUrl = (label: string, value: string): string | null | undefined => {
    const trimmed = value.trim();
    if (!trimmed) return null;
    const safe = safeHttpUrl(trimmed);
    if (!safe) {
      throw new Error(`${label} must start with http:// or https://`);
    }
    return safe;
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    const parsedDay = Math.trunc(Number(dayNumber));
    if (!Number.isFinite(parsedDay) || parsedDay < 1) {
      setErr("Day number must be 1 or higher.");
      return;
    }
    const cleanCity = city.trim();
    const cleanTitle = title.trim();
    if (!cleanCity) {
      setErr("City is required.");
      return;
    }
    if (!cleanTitle) {
      setErr("Title is required.");
      return;
    }

    let safeMap: string | null | undefined;
    let safeRes: string | null | undefined;
    let safeTicket: string | null | undefined;
    try {
      safeMap = validateOptionalUrl("Map URL", mapUrl);
      safeRes = validateOptionalUrl("Reservation URL", reservationUrl);
      safeTicket = validateOptionalUrl("Ticket URL", ticketUrl);
    } catch (urlErr) {
      setErr(urlErr instanceof Error ? urlErr.message : "Invalid URL.");
      return;
    }

    setSaving(true);
    setErr(null);
    try {
      const payload = {
        dayNumber: parsedDay,
        city: cleanCity,
        startTime: startTime.trim() || null,
        title: cleanTitle,
        notes: notes.trim(),
        category,
        mapUrl: safeMap,
        reservationUrl: safeRes,
        ticketUrl: safeTicket,
      };
      if (state.mode === "edit") {
        const res = await apiJson<{ item: ItineraryItem }>(
          `/api/items/${encodeURIComponent(state.item.id)}`,
          { method: "PATCH", body: JSON.stringify(payload) },
        );
        upsertItemLocal(res.item);
        showToast("Stop updated");
      } else {
        const res = await apiJson<{ item: ItineraryItem }>("/api/items", {
          method: "POST",
          body: JSON.stringify(payload),
        });
        upsertItemLocal(res.item);
        showToast(`Added to Day ${res.item.dayNumber}`);
      }
      onClose();
      void refresh();
    } catch (error) {
      setErr(error instanceof Error ? error.message : "Could not save stop.");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (state.mode !== "edit" || deleting) return;
    const target = state.item;
    setDeleting(true);
    setErr(null);
    try {
      await apiJson<{ ok: boolean }>(`/api/items/${encodeURIComponent(target.id)}`, {
        method: "DELETE",
      });
      removeItemLocal(target.id);
      onClose();
      showToast(`Removed "${target.title}"`, {
        action: {
          label: "Undo",
          onAction: async () => {
            try {
              const restored = await apiJson<{ item: ItineraryItem }>(
                `/api/items/${encodeURIComponent(target.id)}/restore`,
                { method: "POST" },
              );
              upsertItemLocal(restored.item);
              showToast(`Restored "${restored.item.title}"`);
            } catch (e) {
              showToast(e instanceof Error ? e.message : "Could not restore stop.", {
                tone: "error",
              });
            }
          },
        },
      });
      void refresh();
    } catch (error) {
      setErr(error instanceof Error ? error.message : "Could not remove stop.");
      setDeleting(false);
    }
  };

  return (
    <ModalSheet
      open={state.open}
      title={state.mode === "edit" ? "Edit stop" : "Add stop"}
      subtitle={
        state.mode === "edit" && state.item.isSample
          ? "Saving your edits clears the Sample tag."
          : undefined
      }
      onClose={onClose}
    >
      <form onSubmit={(e) => void handleSave(e)} className="space-y-4">
        {err ? (
          <div
            role="alert"
            className="rounded-xl border border-[var(--danger)]/30 bg-[var(--danger-bg)] px-3.5 py-2.5 text-sm text-[var(--danger)]"
          >
            {err}
          </div>
        ) : null}

        <div className="grid grid-cols-[96px_1fr] gap-2.5">
          <div>
            <label htmlFor="item-day" className="block text-xs font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
              Day
            </label>
            <input
              id="item-day"
              type="number"
              inputMode="numeric"
              min={1}
              required
              value={dayNumber}
              onChange={(e) => setDayNumber(e.target.value)}
              className="mt-1.5 min-h-[46px] w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 text-base tabular-nums text-[var(--ink)]"
            />
          </div>
          <div>
            <label htmlFor="item-time" className="block text-xs font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
              Time (optional)
            </label>
            <input
              id="item-time"
              type="text"
              value={startTime}
              onChange={(e) => setStartTime(e.target.value)}
              placeholder="09:30 or Evening"
              className="mt-1.5 min-h-[46px] w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 text-base text-[var(--ink)]"
            />
          </div>
        </div>

        <div>
          <label htmlFor="item-city" className="block text-xs font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
            City
          </label>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {PRIMARY_CITIES.map((c) => {
              const t = getCityTheme(c);
              const active = city.trim().toLowerCase() === c.toLowerCase();
              return (
                <button
                  key={c}
                  type="button"
                  onClick={() => setCity(c)}
                  className={`min-h-[38px] rounded-full border px-3 text-xs font-bold ${
                    active
                      ? "border-transparent text-white"
                      : "border-[var(--border)] bg-[var(--surface)] text-[var(--ink)]"
                  }`}
                  style={active ? { background: t.cssVar } : undefined}
                >
                  {c}
                </button>
              );
            })}
          </div>
          <input
            id="item-city"
            type="text"
            required
            value={city}
            onChange={(e) => setCity(e.target.value)}
            placeholder="Tokyo, Kyoto, Osaka, Hakone..."
            className="mt-2 min-h-[46px] w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3.5 text-base text-[var(--ink)]"
          />
        </div>

        <div>
          <label htmlFor="item-title" className="block text-xs font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
            Title
          </label>
          <input
            id="item-title"
            type="text"
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="e.g. Tsukiji Outer Market breakfast"
            className="mt-1.5 min-h-[46px] w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3.5 text-base text-[var(--ink)]"
          />
        </div>

        <div>
          <span className="block text-xs font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
            Category
          </span>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {CATEGORIES.map((cat) => (
              <button
                key={cat.value}
                type="button"
                onClick={() => setCategory(cat.value)}
                className={`min-h-[38px] rounded-full border px-3 text-xs font-bold ${
                  category === cat.value
                    ? "border-transparent bg-[var(--ink)] text-[var(--bg)]"
                    : "border-[var(--border)] bg-[var(--surface)] text-[var(--ink)]"
                }`}
              >
                {cat.label}
              </button>
            ))}
          </div>
        </div>

        <div>
          <label htmlFor="item-notes" className="block text-xs font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
            Notes
          </label>
          <textarea
            id="item-notes"
            rows={3}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Transit tip, meeting spot, booking window..."
            className="mt-1.5 w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2.5 text-base text-[var(--ink)]"
          />
        </div>

        <div className="space-y-3 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-3.5">
          <p className="text-xs font-bold uppercase tracking-wider text-[var(--ink-muted)]">
            Links (http / https)
          </p>
          <div>
            <label htmlFor="item-map-url" className="block text-xs font-medium text-[var(--ink-muted)]">
              Map link
            </label>
            <input
              id="item-map-url"
              type="url"
              value={mapUrl}
              onChange={(e) => setMapUrl(e.target.value)}
              placeholder="https://maps.google.com/..."
              className="mt-1 min-h-[44px] w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 text-base text-[var(--ink)]"
            />
          </div>
          <div>
            <label htmlFor="item-res-url" className="block text-xs font-medium text-[var(--ink-muted)]">
              Reservation link
            </label>
            <input
              id="item-res-url"
              type="url"
              value={reservationUrl}
              onChange={(e) => setReservationUrl(e.target.value)}
              placeholder="https://..."
              className="mt-1 min-h-[44px] w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 text-base text-[var(--ink)]"
            />
          </div>
          <div>
            <label htmlFor="item-ticket-url" className="block text-xs font-medium text-[var(--ink-muted)]">
              Ticket link
            </label>
            <input
              id="item-ticket-url"
              type="url"
              value={ticketUrl}
              onChange={(e) => setTicketUrl(e.target.value)}
              placeholder="https://..."
              className="mt-1 min-h-[44px] w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 text-base text-[var(--ink)]"
            />
          </div>
        </div>

        <div className="flex gap-2.5 pt-1">
          {state.mode === "edit" ? (
            <button
              type="button"
              disabled={saving || deleting}
              onClick={() => void handleDelete()}
              className="min-h-[48px] rounded-xl border border-[var(--danger)]/40 bg-[var(--danger-bg)] px-4 text-sm font-bold text-[var(--danger)] disabled:opacity-50"
            >
              {deleting ? "..." : "Remove"}
            </button>
          ) : null}
          <button
            type="submit"
            disabled={saving || deleting}
            className="min-h-[48px] flex-1 rounded-xl bg-[var(--tokyo)] text-sm font-bold text-white disabled:opacity-50"
          >
            {saving ? "Saving..." : state.mode === "edit" ? "Save changes" : "Add stop"}
          </button>
        </div>
      </form>
    </ModalSheet>
  );
}

export function ItineraryView() {
  const { bootstrap, loading, error, refresh, requireMember, upsertItemLocal, showToast } = useTrip();
  const [cityFilter, setCityFilter] = useState<string>("All");
  const [editor, setEditor] = useState<EditorState>({ open: false });
  const [reorderingId, setReorderingId] = useState<string | null>(null);

  const items = bootstrap?.items ?? [];
  const startDate = bootstrap?.trip.startDate ?? null;

  const cities = useMemo(() => {
    const seen = new Set<string>(PRIMARY_CITIES);
    for (const item of items) {
      if (item.city.trim()) seen.add(item.city.trim());
    }
    return ["All", ...Array.from(seen)];
  }, [items]);

  const filteredItems = useMemo(() => {
    if (cityFilter === "All") return items;
    return items.filter((item) => item.city.trim().toLowerCase() === cityFilter.toLowerCase());
  }, [items, cityFilter]);

  const dayGroups = useMemo(() => {
    const map = new Map<number, ItineraryItem[]>();
    for (const item of filteredItems) {
      const list = map.get(item.dayNumber) ?? [];
      list.push(item);
      map.set(item.dayNumber, list);
    }
    return Array.from(map.entries())
      .sort(([a], [b]) => a - b)
      .map(([dayNumber, dayItems]) => {
        const sorted = [...dayItems].sort(
          (a, b) => a.sortOrder - b.sortOrder || a.id.localeCompare(b.id),
        );
        const primaryCity = sorted[0]?.city ?? "Tokyo";
        return { dayNumber, city: primaryCity, items: sorted };
      });
  }, [filteredItems]);

  const maxDay = useMemo(
    () => items.reduce((max, item) => Math.max(max, item.dayNumber), 0),
    [items],
  );

  const openCreate = (dayNumber: number, city: string) => {
    if (!requireMember()) return;
    setEditor({ open: true, mode: "create", defaultDay: dayNumber, defaultCity: city });
  };

  const openEdit = (item: ItineraryItem) => {
    if (!requireMember()) return;
    setEditor({ open: true, mode: "edit", item });
  };

  const moveItem = async (dayItems: ItineraryItem[], index: number, direction: -1 | 1) => {
    const targetIdx = index + direction;
    if (targetIdx < 0 || targetIdx >= dayItems.length) return;
    if (!requireMember()) return;
    const current = dayItems[index];
    const neighbor = dayItems[targetIdx];
    const nextCurrentOrder = neighbor.sortOrder === current.sortOrder ? targetIdx : neighbor.sortOrder;
    const nextNeighborOrder = neighbor.sortOrder === current.sortOrder ? index : current.sortOrder;

    setReorderingId(current.id);
    try {
      const [a, b] = await Promise.all([
        apiJson<{ item: ItineraryItem }>(`/api/items/${encodeURIComponent(current.id)}`, {
          method: "PATCH",
          body: JSON.stringify({ sortOrder: nextCurrentOrder }),
        }),
        apiJson<{ item: ItineraryItem }>(`/api/items/${encodeURIComponent(neighbor.id)}`, {
          method: "PATCH",
          body: JSON.stringify({ sortOrder: nextNeighborOrder }),
        }),
      ]);
      upsertItemLocal(a.item);
      upsertItemLocal(b.item);
    } catch (e) {
      showToast(e instanceof Error ? e.message : "Could not reorder stop.", { tone: "error" });
    } finally {
      setReorderingId(null);
    }
  };

  return (
    <section aria-label="Trip itinerary" className="mt-5">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-extrabold tracking-tight text-[var(--ink)]">Itinerary</h2>
          <p className="text-xs text-[var(--ink-muted)]">
            {items.length > 0
              ? `${dayGroups.length} ${dayGroups.length === 1 ? "day" : "days"} · ${filteredItems.length} ${filteredItems.length === 1 ? "stop" : "stops"}`
              : "Tap + Add stop to start planning"}
          </p>
        </div>
        <button
          type="button"
          onClick={() => openCreate(Math.max(1, maxDay || 1), cityFilter === "All" ? "Tokyo" : cityFilter)}
          className="inline-flex min-h-[44px] items-center gap-1 rounded-full bg-[var(--ink)] px-4 text-sm font-bold text-[var(--bg)] active:scale-95"
        >
          <span>+ Add stop</span>
        </button>
      </div>

      <div className="-mx-1 mt-3 flex gap-1.5 overflow-x-auto px-1 pb-1 no-scrollbar">
        {cities.map((c) => {
          const active = cityFilter === c;
          const theme = c === "All" ? null : getCityTheme(c);
          return (
            <button
              key={c}
              type="button"
              onClick={() => setCityFilter(c)}
              className={`inline-flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-full border px-3 text-xs font-bold transition active:scale-95 ${
                active
                  ? "border-transparent text-white"
                  : "border-[var(--border)] bg-[var(--surface)] text-[var(--ink)]"
              }`}
              style={
                active
                  ? { background: theme ? theme.cssVar : "var(--ink)", color: theme ? "#fff" : "var(--bg)" }
                  : undefined
              }
            >
              {theme ? (
                <span
                  className="h-2 w-2 rounded-full"
                  style={{ background: active ? "#fff" : theme.cssVar }}
                />
              ) : null}
              <span>{c}</span>
            </button>
          );
        })}
      </div>

      {loading && !bootstrap ? (
        <div className="mt-4 space-y-4" aria-busy="true">
          {Array.from({ length: 3 }).map((_, idx) => (
            <div key={idx} className="rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-4">
              <div className="flex items-center gap-3">
                <div className="h-10 w-10 animate-pulse rounded-full bg-[var(--border)]" />
                <div className="h-5 w-32 animate-pulse rounded bg-[var(--border)]" />
              </div>
              <div className="mt-3 h-16 w-full animate-pulse rounded-2xl bg-[var(--border)]" />
            </div>
          ))}
        </div>
      ) : error && !bootstrap ? (
        <div
          role="alert"
          className="mt-4 rounded-2xl border border-[var(--danger)]/30 bg-[var(--danger-bg)] p-4 text-sm text-[var(--danger)]"
        >
          <p className="font-bold">Could not load itinerary</p>
          <p className="mt-1 text-xs">{error}</p>
          <button
            type="button"
            onClick={() => void refresh()}
            className="mt-3 min-h-[44px] rounded-xl border border-[var(--danger)]/40 px-4 text-xs font-bold"
          >
            Retry
          </button>
        </div>
      ) : dayGroups.length === 0 ? (
        <div className="mt-4 rounded-3xl border border-dashed border-[var(--border-strong)] bg-[var(--surface)] px-5 py-8 text-center">
          <p className="text-base font-bold text-[var(--ink)]">
            {cityFilter === "All" ? "No stops planned yet" : `No stops in ${cityFilter}`}
          </p>
          <p className="mt-1 text-sm text-[var(--ink-muted)]">
            {cityFilter === "All"
              ? "Add your first station stop or ask the assistant below to add one."
              : "Switch to All cities or add a stop for this city."}
          </p>
          <div className="mt-4 flex justify-center gap-2">
            {cityFilter !== "All" ? (
              <button
                type="button"
                onClick={() => setCityFilter("All")}
                className="min-h-[44px] rounded-xl border border-[var(--border)] bg-[var(--bg)] px-4 text-sm font-semibold text-[var(--ink)]"
              >
                Show all cities
              </button>
            ) : null}
            <button
              type="button"
              onClick={() => openCreate(Math.max(1, maxDay || 1), cityFilter === "All" ? "Tokyo" : cityFilter)}
              className="min-h-[44px] rounded-xl bg-[var(--tokyo)] px-4 text-sm font-bold text-white"
            >
              + Add stop
            </button>
          </div>
        </div>
      ) : (
        <div className="mt-4 space-y-6">
          {dayGroups.map((group) => {
            const theme = getCityTheme(group.city);
            const heading = formatDayHeading(group.dayNumber, startDate);

            return (
              <div key={group.dayNumber} className="relative">
                {/* Station Header */}
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-3 min-w-0">
                    <DayStationBadge
                      dayNumber={group.dayNumber}
                      cityCode={theme.code}
                      colorVar={theme.cssVar}
                    />
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-baseline gap-x-2">
                        <h3 className="text-base font-extrabold tracking-tight text-[var(--ink)]">
                          {heading.primary}
                        </h3>
                        {heading.dateLabel ? (
                          <span className="text-xs font-semibold text-[var(--ink-muted)]">
                            {heading.dateLabel}
                          </span>
                        ) : null}
                      </div>
                      <span
                        className="inline-flex items-center gap-1.5 text-xs font-bold"
                        style={{ color: theme.cssVar }}
                      >
                        <span
                          className="h-1.5 w-1.5 rounded-full"
                          style={{ background: theme.cssVar }}
                        />
                        {group.city} Line
                      </span>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => openCreate(group.dayNumber, group.city)}
                    aria-label={`Add stop to Day ${group.dayNumber}`}
                    className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-[var(--border)] bg-[var(--surface)] text-lg font-bold text-[var(--ink)] active:scale-95"
                  >
                    +
                  </button>
                </div>

                {/* Vertical Railway Track + Stop Cards */}
                <div className="relative mt-2.5 pl-8">
                  <div
                    className="absolute top-0 bottom-2 left-[19px] w-[4px] rounded-full opacity-80"
                    style={{ background: theme.cssVar }}
                    aria-hidden="true"
                  />

                  <div className="space-y-2.5">
                    {group.items.map((item, idx) => {
                      const itemTheme = getCityTheme(item.city);
                      const mapHref = safeHttpUrl(item.mapUrl);
                      const resHref = safeHttpUrl(item.reservationUrl);
                      const ticketHref = safeHttpUrl(item.ticketUrl);
                      const hasLinks = Boolean(mapHref || resHref || ticketHref);

                      return (
                        <article
                          key={item.id}
                          className="relative rounded-2xl border border-[var(--border)] bg-[var(--surface-elevated)] p-3.5 shadow-xs"
                        >
                          {/* Stop Dot on the Line */}
                          <span
                            className="absolute top-5 -left-[19px] h-3.5 w-3.5 rounded-full border-[3px] bg-[var(--bg)]"
                            style={{ borderColor: itemTheme.cssVar }}
                            aria-hidden="true"
                          />

                          <div className="flex items-start justify-between gap-2">
                            <button
                              type="button"
                              onClick={() => openEdit(item)}
                              className="min-w-0 flex-1 text-left"
                            >
                              <div className="flex flex-wrap items-center gap-1.5">
                                {item.startTime ? (
                                  <span className="rounded-md bg-[var(--surface)] px-1.5 py-0.5 text-[11px] font-bold tabular-nums text-[var(--ink)]">
                                    {item.startTime}
                                  </span>
                                ) : null}
                                <span className="rounded-md border border-[var(--border)] px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[var(--ink-muted)]">
                                  {item.category}
                                </span>
                                {item.city.toLowerCase() !== group.city.toLowerCase() ? (
                                  <span
                                    className="rounded-md px-1.5 py-0.5 text-[10px] font-bold text-white"
                                    style={{ background: itemTheme.cssVar }}
                                  >
                                    {item.city}
                                  </span>
                                ) : null}
                                {item.isSample ? (
                                  <span className="rounded-md border border-[var(--amber-border)] bg-[var(--amber-bg)] px-1.5 py-0.5 text-[10px] font-bold text-[var(--amber-ink)]">
                                    Sample
                                  </span>
                                ) : null}
                              </div>

                              <h4 className="mt-1.5 text-[15px] font-bold leading-snug text-[var(--ink)] break-words">
                                {item.title}
                              </h4>
                            </button>

                            <div className="flex shrink-0 items-center gap-0.5">
                              {group.items.length > 1 ? (
                                <div className="flex flex-col">
                                  <button
                                    type="button"
                                    disabled={idx === 0 || reorderingId !== null}
                                    onClick={() => void moveItem(group.items, idx, -1)}
                                    aria-label={`Move ${item.title} earlier`}
                                    className="inline-flex h-6 w-7 items-center justify-center rounded text-[11px] text-[var(--ink-muted)] disabled:opacity-25"
                                  >
                                    ▲
                                  </button>
                                  <button
                                    type="button"
                                    disabled={idx === group.items.length - 1 || reorderingId !== null}
                                    onClick={() => void moveItem(group.items, idx, 1)}
                                    aria-label={`Move ${item.title} later`}
                                    className="inline-flex h-6 w-7 items-center justify-center rounded text-[11px] text-[var(--ink-muted)] disabled:opacity-25"
                                  >
                                    ▼
                                  </button>
                                </div>
                              ) : null}
                              <button
                                type="button"
                                onClick={() => openEdit(item)}
                                aria-label={`Edit ${item.title}`}
                                className="inline-flex h-11 w-11 items-center justify-center rounded-xl text-xs font-semibold text-[var(--ink-muted)] hover:bg-[var(--surface)]"
                              >
                                Edit
                              </button>
                            </div>
                          </div>

                          {item.notes ? (
                            <p className="mt-1.5 text-sm leading-relaxed text-[var(--ink-muted)] whitespace-pre-wrap break-words">
                              <SafeLinkedText text={item.notes} />
                            </p>
                          ) : null}

                          {hasLinks ? (
                            <div className="mt-2.5 flex flex-wrap gap-1.5">
                              {mapHref ? (
                                <a
                                  href={mapHref}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex min-h-[36px] items-center rounded-full border border-[var(--border)] bg-[var(--surface)] px-3 text-xs font-semibold text-[var(--ink)]"
                                >
                                  Map ↗
                                </a>
                              ) : null}
                              {resHref ? (
                                <a
                                  href={resHref}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex min-h-[36px] items-center rounded-full border border-[var(--border)] bg-[var(--surface)] px-3 text-xs font-semibold text-[var(--ink)]"
                                >
                                  Reserve ↗
                                </a>
                              ) : null}
                              {ticketHref ? (
                                <a
                                  href={ticketHref}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex min-h-[36px] items-center rounded-full border border-[var(--border)] bg-[var(--surface)] px-3 text-xs font-semibold text-[var(--ink)]"
                                >
                                  Tickets ↗
                                </a>
                              ) : null}
                            </div>
                          ) : null}

                          {item.updatedBy ? (
                            <p className="mt-2 text-[11px] text-[var(--ink-muted)]">
                              Updated by {item.updatedBy}
                            </p>
                          ) : null}
                        </article>
                      );
                    })}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {editor.open ? (
        <ItemEditorSheet
          key={editor.mode === "edit" ? editor.item.id : `new-${editor.defaultDay}-${editor.defaultCity}`}
          state={editor}
          onClose={() => setEditor({ open: false })}
        />
      ) : null}
    </section>
  );
}

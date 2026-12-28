"use client";

import { useState } from "react";
import type { Idea, IdeaCategory } from "@/lib/contract";
import { ideaLocation } from "@/lib/journey-places";
import { googleMapsSearchUrl } from "@/lib/places/links";
import { useParams } from "next/navigation";
import { useNearMe } from "./useNearMe";
import { NearbyResults } from "./NearbyResults";
import { CategoryIcon } from "./TripIcons";
import { IDEA_CATEGORIES } from "./city-theme";
import { PlaceSuggest } from "./PlaceSuggest";
import { useTrip } from "./TripProvider";
import { apiJson } from "./api";
import { Activity, type Actions } from "./JourneyCards";
import { SittingNekoIcon } from "./icons/JapanUIElements";
import { jumpTo } from "./DateStrip";

export function JourneyBacklog({ backlog, actions }: { backlog: Idea[]; actions: Actions }) {
  const { bootstrap, requireMember, upsertIdeaLocal, toastUndo, refresh, showToast } = useTrip();
  const [city, setCity] = useState("");
  const { tripId } = useParams<{ tripId: string }>();
  const near = useNearMe(backlog, JSON.stringify([tripId, bootstrap?.me?.id]));
  const [categoryFilter, setCategoryFilter] = useState<"all" | IdeaCategory>("all");
  const [quickTitle, setQuickTitle] = useState("");
  const [quickCategory, setQuickCategory] = useState<IdeaCategory>("food");
  const [adding, setAdding] = useState(false);

  const entries = backlog.map(idea => ({ idea, label: ideaLocation(idea, actions.cities).label }));
  const labels = [...new Set(entries.map(e => e.label))].sort();
  const selectedCity = labels.includes(city === "_" ? "" : city) ? city : "";
  const filtered = entries.filter(e => (!selectedCity || selectedCity === (e.label || "_")) &&
    (categoryFilter === "all" || e.idea.category === categoryFilter));

  const quickAdd = async (picked?: { title: string; area: string; mapUrl: string }) => {
    if (adding || !requireMember()) return;
    const title = (picked?.title ?? quickTitle).trim();
    if (!title) return;
    setAdding(true);
    try {
      const res = await apiJson<{ idea: Idea; changeId: number | null }>("/api/ideas", {
        method: "POST",
        body: JSON.stringify({
          cityId: null,
          category: quickCategory,
          title,
          area: picked?.area ?? "",
          mapUrl: picked?.mapUrl ?? googleMapsSearchUrl(title, ""),
        }),
      });
      upsertIdeaLocal(res.idea);
      near.clear();
      setQuickTitle("");
      setCity("");
      setCategoryFilter("all");
      toastUndo(`Added ${res.idea.title}`, res.changeId);
      void refresh();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Could not add activity.", { tone: "error" });
    } finally {
      setAdding(false);
    }
  };

  return (
    <section id="backlog" className="mt-6 min-h-[83dvh] border-t border-[var(--border)] pt-4">
      <div className="flex items-center justify-between">
        <h2 tabIndex={-1} className="flex items-center gap-2 text-xl font-bold"><SittingNekoIcon />Backlog · {backlog.length}</h2>
        <button className="journey-action" onClick={() => jumpTo("journey")}>Top ↑</button>
      </div>
      <details className="my-2 rounded-2xl border border-[var(--border)] px-3 py-1" open={!backlog.length}>
        <summary className="cursor-pointer py-3 text-sm font-bold">Add an activity</summary>
        <form onSubmit={e => { e.preventDefault(); void quickAdd(); }} className="mt-2">
          <div className="mt-1.5 flex gap-2">
            <input
              id="quick-idea"
              aria-label="Search a place or add an activity"
              type="text"
              value={quickTitle}
              onChange={(e) => setQuickTitle(e.target.value)}
              placeholder="Search a place or add an activity"
              autoComplete="off"
              className="min-h-[46px] min-w-0 flex-1 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3.5 text-base text-[var(--ink)]"
            />
            <button
              type="submit"
              disabled={adding || !quickTitle.trim()}
              className="min-h-[46px] shrink-0 rounded-xl bg-[var(--ink)] px-3.5 text-sm font-semibold text-[var(--bg)] disabled:opacity-40"
            >
              Add
            </button>
          </div>
          <PlaceSuggest
            query={quickTitle}
            onPick={(hit) => {
              setQuickTitle(hit.name);
              void quickAdd({
                title: hit.name,
                area: hit.area,
                mapUrl: hit.mapsUrl,
              });
            }}
          />
          <div className="mt-2 flex flex-wrap gap-1.5" role="group" aria-label="Category for the new activity">
            {IDEA_CATEGORIES.map((cat) => (
              <button
                key={cat.value}
                type="button"
                aria-pressed={quickCategory === cat.value}
                onClick={() => setQuickCategory(cat.value)}
                className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-full border px-3 text-xs font-semibold ${
                  quickCategory === cat.value
                    ? "border-transparent bg-[var(--ink)] text-[var(--bg)]"
                    : "border-[var(--border)] bg-[var(--surface)] text-[var(--ink)]"
                }`}
              >
                <CategoryIcon category={cat.value} className="h-3.5 w-3.5" />
                {cat.label}
              </button>
            ))}
          </div>
        </form>
      </details>

      {backlog.length > 0 && (
        <div className="my-3">
          <div className="flex gap-1.5">
            <select aria-label="Filter by category" className="h-11 min-w-0 flex-1 rounded-xl bg-[var(--surface)] px-1.5 text-base"
              value={categoryFilter} onChange={e => setCategoryFilter(e.target.value as "all" | IdeaCategory)}>
              <option value="all">All types</option>
              {IDEA_CATEGORIES.map(c => <option key={c.value} value={c.value}>{c.label}</option>)}
            </select>
            <select aria-label="Filter by city or area" className="h-11 min-w-0 flex-1 rounded-xl bg-[var(--surface)] px-1.5 text-base"
              value={selectedCity} onChange={e => setCity(e.target.value)}>
              <option value="">All cities</option>
              {labels.map(label => <option key={label} value={label || "_"}>{label || "Unspecified"}</option>)}
            </select>
            <button type="button" className="journey-action shrink-0 rounded-xl px-2 aria-pressed:bg-[var(--surface-elevated)]"
              aria-pressed={!!near.fix} aria-describedby="near-privacy"
              onClick={() => near.fix || near.locating ? near.clear() : near.locate()}>
              {near.locating ? "Cancel" : near.fix ? "Near me ✓" : "Near me"}
            </button>
          </div>
          <span id="near-privacy" className="sr-only">Use location once on this device. Tap again to clear.</span>
          <p role="status" className="mt-2 text-xs text-[var(--ink-secondary)] empty:hidden">
            {near.locating ? "Finding nearby places on this device…" : near.message}
          </p>
          {(selectedCity || categoryFilter !== "all") && <button className="journey-action" onClick={() => {
            setCity("");
            setCategoryFilter("all");
            near.setLimit(0);
          }}>Clear filters</button>}
        </div>
      )}
      {near.fix ? <NearbyResults entries={filtered} actions={actions} near={near} /> : <div className="mt-3 space-y-2">
        {!filtered.length && <p className="text-sm text-[var(--ink-muted)]">{backlog.length ? "No matching activities." : "No unscheduled activities."}</p>}
        {filtered.map(({ idea }) => <Activity key={idea.id} idea={idea} actions={actions} backlog />)}
      </div>}
    </section>
  );
}

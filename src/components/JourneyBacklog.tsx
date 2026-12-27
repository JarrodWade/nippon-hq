"use client";

import { useState } from "react";
import type { Idea, IdeaCategory } from "@/lib/contract";
import { ideaLocation, type Coordinates } from "@/lib/journey-places";
import { googleMapsSearchUrl } from "@/lib/places/links";
import { requestRoundedLocation } from "./location";
import { CategoryIcon } from "./TripIcons";
import { IDEA_CATEGORIES } from "./city-theme";
import { PlaceSuggest } from "./PlaceSuggest";
import { useTrip } from "./TripProvider";
import { apiJson } from "./api";
import { Activity, type Actions } from "./JourneyCards";
import { SittingNekoIcon } from "./icons/JapanUIElements";
import { jumpTo } from "./DateStrip";

export function JourneyBacklog({ backlog, actions }: { backlog: Idea[]; actions: Actions }) {
  const { requireMember, upsertIdeaLocal, toastUndo, refresh, showToast } = useTrip();
  const [city, setCity] = useState("");
  const [here, setHere] = useState<Coordinates>();
  const [locating, setLocating] = useState(false);
  const [categoryFilter, setCategoryFilter] = useState<"all" | IdeaCategory>("all");
  const [quickTitle, setQuickTitle] = useState("");
  const [quickCategory, setQuickCategory] = useState<IdeaCategory>("food");
  const [adding, setAdding] = useState(false);

  const entries = backlog.map(idea => ({ idea, ...ideaLocation(idea, actions.cities, here) }));
  const labels = [...new Set(entries.map(e => e.label))].sort();
  const selectedCity = labels.includes(city === "_" ? "" : city) ? city : "";
  const filtered = entries.filter(e => (!selectedCity || selectedCity === (e.label || "_")) &&
    (categoryFilter === "all" || e.idea.category === categoryFilter));
  if (here) filtered.sort((a,b) => (a.km ?? Infinity) - (b.km ?? Infinity));

  async function locate() {
    if (here) return setHere(undefined);
    setLocating(true);
    try {
      setHere(await requestRoundedLocation());
    } catch {
      showToast("Location unavailable. Directions still work in Maps.");
    } finally {
      setLocating(false);
    }
  }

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
            <select aria-label="Filter by category" className="min-h-11 min-w-0 flex-1 rounded-xl bg-[var(--surface)] px-1.5 text-sm"
              value={categoryFilter} onChange={e => setCategoryFilter(e.target.value as "all" | IdeaCategory)}>
              <option value="all">All types</option>
              {IDEA_CATEGORIES.map(c => <option key={c.value} value={c.value}>{c.label}</option>)}
            </select>
            <select aria-label="Filter by city or area" className="min-h-11 min-w-0 flex-1 rounded-xl bg-[var(--surface)] px-1.5 text-sm"
              value={selectedCity} onChange={e => setCity(e.target.value)}>
              <option value="">All cities</option>
              {labels.map(label => <option key={label} value={label || "_"}>{label || "Unspecified"}</option>)}
            </select>
            <button className="journey-action" disabled={locating} aria-pressed={!!here} onClick={() => void locate()}>
              {locating ? "Locating…" : here ? "Nearest ✓" : "Near me"}
            </button>
          </div>
          {here && <p className="mt-2 text-xs text-[var(--ink-muted)]">Approximate straight-line distances from your rounded location. Unknown distances appear last.</p>}
          {(city || categoryFilter !== "all") && <button className="journey-action" onClick={() => { setCity(""); setCategoryFilter("all"); }}>Clear filters</button>}
        </div>
      )}
      <div className="mt-3 space-y-2">
        {!filtered.length && <p className="text-sm text-[var(--ink-muted)]">{backlog.length ? "No matching activities." : "No unscheduled activities."}</p>}
        {filtered.map(({ idea, km, approximate }) => (
          <Activity key={idea.id} idea={idea} actions={actions} backlog
            distance={here ? km == null ? "Distance unknown" : `~${Math.round(km)} km${approximate ? " to city centre" : ""}` : undefined} />
        ))}
      </div>
    </section>
  );
}

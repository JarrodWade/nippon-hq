"use client";

import { useEffect, useState, type FormEvent } from "react";
import type { GooglePlace, Idea, Party, PlaceFindResponse, PlaceSuggestion } from "@/lib/contract";
import { apiJson } from "./api";
import { categoryLabel } from "./city-theme";
import { locationErrorMessage, requestRoundedLocation } from "./location";
import { PlaceSuggest } from "./PlaceSuggest";
import { safeHttpUrl } from "./safe-url";
import { ModalSheet } from "./StationBadge";
import { useTrip } from "./TripProvider";

function verdictLabel(verdict: PlaceSuggestion["solo"]["verdict"]): string {
  if (verdict === "good") return "Good";
  if (verdict === "mixed") return "Mixed";
  if (verdict === "poor") return "Poor";
  return "Unknown";
}

function FitLine({ label, fit }: { label: string; fit: PlaceSuggestion["solo"] }) {
  if (fit.basis === "none") {
    return (
      <p className="text-xs text-[var(--ink-muted)]">
        {label}: nothing claimed
      </p>
    );
  }
  return (
    <p className="text-xs text-[var(--ink)]">
      {label}: {verdictLabel(fit.verdict)}
      {fit.basis === "inferred" ? " · from reviews, inferred" : ""}
      {fit.note ? <span className="text-[var(--ink-muted)]"> · {fit.note}</span> : null}
    </p>
  );
}

function GoogleBlock({
  place,
  loading,
  error,
}: {
  place: GooglePlace | null;
  loading: boolean;
  error: string | null;
}) {
  if (loading) {
    return (
      <div className="mt-3 rounded-2xl border border-[var(--border)] bg-[var(--bg)] p-3" aria-busy="true">
        <p className="text-xs font-semibold text-[var(--ink-muted)]" translate="no">
          Google Maps
        </p>
        <p className="mt-2 text-sm text-[var(--ink-muted)]">Checking Google reviews...</p>
      </div>
    );
  }
  if (error) {
    return (
      <div className="mt-3 rounded-2xl border border-[var(--border)] bg-[var(--bg)] p-3">
        <p className="text-xs font-semibold text-[var(--ink-muted)]" translate="no">
          Google Maps
        </p>
        <p role="alert" className="mt-2 text-sm text-[var(--danger)]">
          {error}
        </p>
      </div>
    );
  }
  if (!place) {
    return (
      <div className="mt-3 rounded-2xl border border-[var(--border)] bg-[var(--bg)] p-3">
        <p className="text-xs font-semibold text-[var(--ink-muted)]" translate="no">
          Google Maps
        </p>
        <p className="mt-2 text-sm text-[var(--ink-muted)]">No Google listing found.</p>
      </div>
    );
  }

  const mapsHref = safeHttpUrl(place.mapsUrl);
  const reviewsHref = place.reviewSummary ? safeHttpUrl(place.reviewSummary.reviewsUrl) : null;
  const reportHref = place.reviewSummary?.reportUrl ? safeHttpUrl(place.reviewSummary.reportUrl) : null;

  return (
    <div className="mt-3 rounded-2xl border border-[var(--border)] bg-[var(--bg)] p-3">
      <p className="text-xs font-semibold text-[var(--ink-muted)]" translate="no">
        Google Maps
      </p>
      <p className="mt-1 text-sm font-semibold text-[var(--ink)]">{place.name}</p>
      <p className="mt-1 text-xs text-[var(--ink-muted)]">
        {place.rating !== null ? `${place.rating.toFixed(1)}` : "No rating"}
        {place.ratingCount !== null ? ` · ${place.ratingCount} reviews` : ""}
        {place.priceRange ? ` · ${place.priceRange}` : ""}
        {place.openNow === true ? " · Open now" : place.openNow === false ? " · Closed now" : ""}
        {place.goodForGroups === true ? " · Good for groups" : ""}
      </p>
      {place.reviewSummary ? (
        <div className="mt-3">
          <h4 className="text-sm font-semibold text-[var(--ink)]">Review summary</h4>
          <p className="mt-1 whitespace-pre-wrap text-sm text-[var(--ink)]">{place.reviewSummary.text}</p>
          <p className="mt-1 text-xs text-[var(--ink-muted)]">{place.reviewSummary.disclosure}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {reviewsHref ? (
              <a
                href={reviewsHref}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-[44px] items-center text-xs font-semibold text-[var(--osaka)]"
              >
                See reviews
              </a>
            ) : null}
            {reportHref ? (
              <a
                href={reportHref}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-[44px] items-center text-xs font-semibold text-[var(--osaka)]"
              >
                Report summary
              </a>
            ) : null}
            <a
              href="https://support.google.com/local-listings/answer/9851099"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-[44px] items-center text-xs font-semibold text-[var(--osaka)]"
            >
              About this summary
            </a>
          </div>
        </div>
      ) : null}
      {mapsHref ? (
        <a
          href={mapsHref}
          target="_blank"
          rel="noopener noreferrer"
          className="mt-2 inline-flex min-h-[44px] items-center text-xs font-semibold text-[var(--osaka)]"
        >
          Open in Google Maps
        </a>
      ) : null}
    </div>
  );
}

function PlaceCard({
  place,
  cityId,
  googleLive,
}: {
  place: PlaceSuggestion;
  cityId: string | null;
  googleLive: boolean;
}) {
  const { requireMember, upsertIdeaLocal, toastUndo, refresh, showToast } = useTrip();
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [google, setGoogle] = useState<GooglePlace | null>(null);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [googleError, setGoogleError] = useState<string | null>(null);
  const [googleAsked, setGoogleAsked] = useState(false);
  const mapsHref = safeHttpUrl(place.googleMapsUrl);
  const tabelogHref = safeHttpUrl(place.tabelogUrl);

  const save = async () => {
    if (!requireMember() || saving) return;
    setSaving(true);
    try {
      const firstSource = place.sources[0]?.url ?? null;
      const res = await apiJson<{ idea: Idea; changeId: number | null }>("/api/ideas", {
        method: "POST",
        body: JSON.stringify({
          cityId,
          category: place.category,
          title: place.name,
          area: place.area,
          notes: place.why,
          mapUrl: safeHttpUrl(place.googleMapsUrl),
          url: safeHttpUrl(firstSource),
        }),
      });
      upsertIdeaLocal(res.idea);
      toastUndo(`Saved ${place.name}`, res.changeId);
      setSaved(true);
      void refresh();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Could not save.", { tone: "error" });
    } finally {
      setSaving(false);
    }
  };

  const checkGoogle = async () => {
    setGoogleAsked(true);
    setGoogleLoading(true);
    setGoogleError(null);
    try {
      const res = await apiJson<{ place: GooglePlace | null }>("/api/places/google", {
        method: "POST",
        body: JSON.stringify({ name: place.name, area: place.area, cityId }),
      });
      setGoogle(res.place);
    } catch (err) {
      setGoogle(null);
      setGoogleError(err instanceof Error ? err.message : "Could not check Google reviews.");
    } finally {
      setGoogleLoading(false);
    }
  };

  return (
    <article className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-3.5">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="rounded-md border border-[var(--border)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--ink-muted)]">
          {categoryLabel(place.category)}
        </span>
        {place.area ? <span className="text-xs text-[var(--ink-muted)]">{place.area}</span> : null}
      </div>
      <h3 className="mt-1 text-base font-bold text-[var(--ink)]">{place.name}</h3>
      {place.localName ? <p className="text-sm text-[var(--ink-muted)]">{place.localName}</p> : null}
      {place.why ? <p className="mt-1.5 text-sm leading-relaxed text-[var(--ink)]">{place.why}</p> : null}
      <div className="mt-2 space-y-0.5">
        <FitLine label="Solo" fit={place.solo} />
        <FitLine label="Group" fit={place.group} />
      </div>
      {place.sources.length > 0 ? (
        <div className="mt-2 flex flex-wrap gap-2">
          {place.sources.map((source) => {
            const href = safeHttpUrl(source.url);
            if (!href) return null;
            return (
              <a
                key={href}
                href={href}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-[44px] items-center text-xs font-semibold text-[var(--osaka)]"
              >
                {source.title}
              </a>
            );
          })}
        </div>
      ) : null}
      <div className="mt-2 flex flex-wrap gap-2">
        {mapsHref ? (
          <a
            href={mapsHref}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-[44px] items-center rounded-full border border-[var(--border)] bg-[var(--bg)] px-3 text-xs font-semibold"
          >
            Google Maps
          </a>
        ) : null}
        {tabelogHref ? (
          <a
            href={tabelogHref}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-[44px] items-center rounded-full border border-[var(--border)] bg-[var(--bg)] px-3 text-xs font-semibold"
          >
            Tabelog
          </a>
        ) : null}
        <button
          type="button"
          disabled={saving || saved}
          onClick={() => void save()}
          className="inline-flex min-h-[44px] items-center rounded-full bg-[var(--ink)] px-3 text-xs font-semibold text-[var(--bg)] disabled:opacity-50"
        >
          {saved ? "Saved" : saving ? "Saving..." : "Save to backlog"}
        </button>
        {googleLive ? (
          <button
            type="button"
            disabled={googleLoading}
            onClick={() => void checkGoogle()}
            className="inline-flex min-h-[44px] items-center rounded-full border border-[var(--border)] px-3 text-xs font-semibold"
          >
            Check Google reviews
          </button>
        ) : null}
      </div>
      {googleLive && googleAsked ? <GoogleBlock place={google} loading={googleLoading} error={googleError} /> : null}
    </article>
  );
}

export function FindPlacesSheet() {
  const { findPlacesOpen, findPlacesCityId, closeFindPlaces, bootstrap, requireMember } = useTrip();
  const cities = bootstrap?.cities ?? [];
  const googleLive = bootstrap?.status.google === "live";
  const [query, setQuery] = useState("");
  const [where, setWhere] = useState<"city" | "here">("city");
  const [party, setParty] = useState<Party | "either">("either");
  const [cityId, setCityId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<PlaceFindResponse | null>(null);

  useEffect(() => {
    if (!findPlacesOpen) return;
    setCityId(findPlacesCityId);
    setWhere("city");
    setParty("either");
    setError(null);
    setResult(null);
  }, [findPlacesOpen, findPlacesCityId]);

  const handleSearch = async (e: FormEvent) => {
    e.preventDefault();
    if (!requireMember()) return;
    const trimmed = query.trim();
    if (!trimmed) {
      setError("Say what you are looking for.");
      return;
    }
    setLoading(true);
    setError(null);
    setResult(null);
    try {
      let here: { latitude: number; longitude: number } | null = null;
      if (where === "here") {
        try {
          here = await requestRoundedLocation();
        } catch (locErr) {
          setError(locationErrorMessage(locErr));
          setLoading(false);
          return;
        }
      }
      const data = await apiJson<PlaceFindResponse>("/api/places/find", {
        method: "POST",
        body: JSON.stringify({
          query: trimmed,
          cityId: where === "city" ? cityId : null,
          here,
          party: party === "either" ? null : party,
        }),
      });
      setResult(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not find places.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <ModalSheet open={findPlacesOpen} title="Find places" onClose={closeFindPlaces}>
      <form onSubmit={(e) => void handleSearch(e)} className="space-y-3">
        <div>
          <label htmlFor="find-what" className="block text-xs font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
            What
          </label>
          <input
            id="find-what"
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            autoComplete="off"
            className="mt-1.5 min-h-[46px] w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3.5 text-base text-[var(--ink)]"
          />
          <PlaceSuggest
            query={query}
            city={where === "city" ? cities.find((city) => city.id === cityId)?.name : null}
            onPick={(hit) => setQuery(hit.name)}
          />
        </div>
        <div>
          <span className="block text-xs font-semibold uppercase tracking-wider text-[var(--ink-muted)]">Where</span>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => setWhere("city")}
              className={`min-h-[44px] rounded-full border px-3 text-xs font-semibold ${
                where === "city" ? "border-transparent bg-[var(--ink)] text-[var(--bg)]" : "border-[var(--border)]"
              }`}
            >
              This city
            </button>
            <button
              type="button"
              onClick={() => setWhere("here")}
              className={`min-h-[44px] rounded-full border px-3 text-xs font-semibold ${
                where === "here" ? "border-transparent bg-[var(--ink)] text-[var(--bg)]" : "border-[var(--border)]"
              }`}
            >
              Near me
            </button>
          </div>
          {where === "city" ? (
            <select
              aria-label="City"
              value={cityId ?? ""}
              onChange={(e) => setCityId(e.target.value || null)}
              className="mt-2 min-h-[46px] w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3.5 text-base"
            >
              <option value="">Whole trip</option>
              {cities.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          ) : (
            <p className="mt-2 text-xs text-[var(--ink-muted)]">
              Your rounded location goes to Grok for this search. It isn&apos;t saved.
            </p>
          )}
        </div>
        <div>
          <span className="block text-xs font-semibold uppercase tracking-wider text-[var(--ink-muted)]">Who</span>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {(
              [
                ["solo", "Solo"],
                ["group", "Group"],
                ["either", "Either"],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                onClick={() => setParty(value)}
                className={`min-h-[44px] rounded-full border px-3 text-xs font-semibold ${
                  party === value ? "border-transparent bg-[var(--ink)] text-[var(--bg)]" : "border-[var(--border)]"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
        {error ? (
          <p role="alert" className="text-sm text-[var(--danger)]">
            {error}
          </p>
        ) : null}
        <button
          type="submit"
          disabled={loading}
          className="min-h-[48px] w-full rounded-xl bg-[var(--tokyo)] text-sm font-semibold text-white disabled:opacity-50"
        >
          {loading ? "Searching..." : "Search"}
        </button>
      </form>

      {loading ? (
        <div className="mt-4 space-y-2" aria-busy="true" aria-live="polite">
          <p className="text-sm text-[var(--ink-muted)]">Looking for places. This can take a minute.</p>
          <div className="h-24 animate-pulse rounded-2xl bg-[var(--surface)]" />
          <div className="h-24 animate-pulse rounded-2xl bg-[var(--surface)]" />
        </div>
      ) : null}

      {result ? (
        <div className="mt-4 space-y-3">
          {result.isDemo ? (
            <p className="text-xs font-semibold text-[var(--ink-muted)]">
              {result.message || "These are samples."}
            </p>
          ) : null}
          {result.places.length === 0 ? (
            <p className="text-sm text-[var(--ink-muted)]">{result.message || "No places found."}</p>
          ) : (
            result.places.map((place, i) => (
              <PlaceCard key={`${place.name}-${i}`} place={place} cityId={where === "city" ? cityId : findPlacesCityId} googleLive={googleLive} />
            ))
          )}
        </div>
      ) : null}
    </ModalSheet>
  );
}

"use client";

import { useMemo, useState, type FormEvent } from "react";
import type { Recommendation, RecommendationKind } from "@/lib/contract";
import { apiJson } from "./api";
import { getCityTheme, PRIMARY_CITIES } from "./city-theme";
import { safeHttpUrl } from "./safe-url";
import { ModalSheet, SafeLinkedText } from "./StationBadge";
import { useTrip } from "./TripProvider";

const KINDS: { value: RecommendationKind; label: string }[] = [
  { value: "restaurant", label: "Restaurant" },
  { value: "spot", label: "Spot" },
  { value: "activity", label: "Activity" },
];

type IdeaEditorState =
  | { open: false }
  | { open: true; mode: "create"; defaultCity: string }
  | { open: true; mode: "edit"; rec: Recommendation };

function IdeaEditorSheet({
  state,
  onClose,
}: {
  state: IdeaEditorState;
  onClose: () => void;
}) {
  const { upsertRecommendationLocal, removeRecommendationLocal, showToast, refresh } = useTrip();
  const initial = state.open && state.mode === "edit" ? state.rec : null;

  const [title, setTitle] = useState(() => initial?.title ?? "");
  const [kind, setKind] = useState<RecommendationKind>(() => initial?.kind ?? "restaurant");
  const [city, setCity] = useState(() =>
    initial
      ? initial.city
      : state.open && state.mode === "create"
        ? state.defaultCity
        : "Tokyo",
  );
  const [note, setNote] = useState(() => initial?.note ?? "");
  const [url, setUrl] = useState(() => initial?.url ?? "");
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  if (!state.open) return null;

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    const cleanTitle = title.trim();
    const cleanCity = city.trim();
    if (!cleanTitle) {
      setErr("Title is required.");
      return;
    }
    if (!cleanCity) {
      setErr("City is required.");
      return;
    }

    let safeLink: string | null = null;
    if (url.trim()) {
      const checked = safeHttpUrl(url.trim());
      if (!checked) {
        setErr("Link must start with http:// or https://");
        return;
      }
      safeLink = checked;
    }

    setSaving(true);
    setErr(null);
    try {
      const body = {
        title: cleanTitle,
        kind,
        city: cleanCity,
        note: note.trim(),
        url: safeLink,
      };
      if (state.mode === "edit") {
        const res = await apiJson<{ recommendation: Recommendation }>(
          `/api/recommendations/${encodeURIComponent(state.rec.id)}`,
          { method: "PATCH", body: JSON.stringify(body) },
        );
        upsertRecommendationLocal(res.recommendation);
        showToast("Idea updated");
      } else {
        const res = await apiJson<{ recommendation: Recommendation }>("/api/recommendations", {
          method: "POST",
          body: JSON.stringify(body),
        });
        upsertRecommendationLocal(res.recommendation);
        showToast("Idea added");
      }
      onClose();
      void refresh();
    } catch (error) {
      setErr(error instanceof Error ? error.message : "Could not save idea.");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (state.mode !== "edit" || deleting) return;
    setDeleting(true);
    setErr(null);
    try {
      await apiJson<{ ok: boolean }>(
        `/api/recommendations/${encodeURIComponent(state.rec.id)}`,
        { method: "DELETE" },
      );
      removeRecommendationLocal(state.rec.id);
      onClose();
      showToast("Idea removed");
      void refresh();
    } catch (error) {
      setErr(error instanceof Error ? error.message : "Could not remove idea.");
      setDeleting(false);
    }
  };

  return (
    <ModalSheet
      open={state.open}
      title={state.mode === "edit" ? "Edit idea" : "Add an idea"}
      subtitle={
        state.mode === "edit" && state.rec.isSample
          ? "Saving your edits clears the Sample tag."
          : "Restaurants, bars, sights, or activities for the group to vote on."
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

        <div>
          <label htmlFor="idea-title" className="block text-xs font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
            Title
          </label>
          <input
            id="idea-title"
            type="text"
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="e.g. Fuunji Tsukemen"
            className="mt-1.5 min-h-[46px] w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3.5 text-base text-[var(--ink)]"
          />
        </div>

        <div>
          <span className="block text-xs font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
            Kind
          </span>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {KINDS.map((k) => (
              <button
                key={k.value}
                type="button"
                onClick={() => setKind(k.value)}
                className={`min-h-[38px] rounded-full border px-3.5 text-xs font-bold ${
                  kind === k.value
                    ? "border-transparent bg-[var(--ink)] text-[var(--bg)]"
                    : "border-[var(--border)] bg-[var(--surface)] text-[var(--ink)]"
                }`}
              >
                {k.label}
              </button>
            ))}
          </div>
        </div>

        <div>
          <label htmlFor="idea-city" className="block text-xs font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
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
            id="idea-city"
            type="text"
            required
            value={city}
            onChange={(e) => setCity(e.target.value)}
            className="mt-2 min-h-[46px] w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3.5 text-base text-[var(--ink)]"
          />
        </div>

        <div>
          <label htmlFor="idea-note" className="block text-xs font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
            Note
          </label>
          <textarea
            id="idea-note"
            rows={3}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Why we should go, best time to line up..."
            className="mt-1.5 w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2.5 text-base text-[var(--ink)]"
          />
        </div>

        <div>
          <label htmlFor="idea-url" className="block text-xs font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
            Link (optional, http / https)
          </label>
          <input
            id="idea-url"
            type="url"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="https://maps.google.com/..."
            className="mt-1.5 min-h-[46px] w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3.5 text-base text-[var(--ink)]"
          />
        </div>

        <div className="flex gap-2.5 pt-1">
          {state.mode === "edit" ? (
            <button
              type="button"
              disabled={saving || deleting}
              onClick={() => void handleDelete()}
              className="min-h-[48px] rounded-xl border border-[var(--danger)]/40 bg-[var(--danger-bg)] px-4 text-sm font-bold text-[var(--danger)]"
            >
              {deleting ? "..." : "Remove"}
            </button>
          ) : null}
          <button
            type="submit"
            disabled={saving || deleting}
            className="min-h-[48px] flex-1 rounded-xl bg-[var(--tokyo)] text-sm font-bold text-white disabled:opacity-50"
          >
            {saving ? "Saving..." : state.mode === "edit" ? "Save changes" : "Add idea"}
          </button>
        </div>
      </form>
    </ModalSheet>
  );
}

export function IdeasView() {
  const {
    bootstrap,
    loading,
    error,
    refresh,
    requireMember,
    upsertRecommendationLocal,
    showToast,
  } = useTrip();

  const [cityFilter, setCityFilter] = useState("All");
  const [kindFilter, setKindFilter] = useState<"all" | RecommendationKind>("all");
  const [votingId, setVotingId] = useState<string | null>(null);
  const [editor, setEditor] = useState<IdeaEditorState>({ open: false });

  const recs = bootstrap?.recommendations ?? [];

  const cities = useMemo(() => {
    const set = new Set<string>(PRIMARY_CITIES);
    for (const r of recs) {
      if (r.city.trim()) set.add(r.city.trim());
    }
    return ["All", ...Array.from(set)];
  }, [recs]);

  const filtered = useMemo(() => {
    return recs
      .filter((r) => {
        if (cityFilter !== "All" && r.city.trim().toLowerCase() !== cityFilter.toLowerCase()) {
          return false;
        }
        if (kindFilter !== "all" && r.kind !== kindFilter) {
          return false;
        }
        return true;
      })
      .sort((a, b) => b.score - a.score || a.title.localeCompare(b.title));
  }, [recs, cityFilter, kindFilter]);

  const handleVote = async (rec: Recommendation, clicked: -1 | 1) => {
    if (!requireMember()) return;
    if (votingId === rec.id) return;

    const nextVote: -1 | 0 | 1 = rec.myVote === clicked ? 0 : clicked;
    const optimistic: Recommendation = {
      ...rec,
      myVote: nextVote,
      score: rec.score - rec.myVote + nextVote,
    };

    upsertRecommendationLocal(optimistic);
    setVotingId(rec.id);
    try {
      const res = await apiJson<{ recommendation: Recommendation }>(
        `/api/recommendations/${encodeURIComponent(rec.id)}/vote`,
        {
          method: "PUT",
          body: JSON.stringify({ vote: nextVote }),
        },
      );
      upsertRecommendationLocal(res.recommendation);
    } catch (err) {
      upsertRecommendationLocal(rec);
      showToast(err instanceof Error ? err.message : "Could not record vote.", { tone: "error" });
    } finally {
      setVotingId(null);
    }
  };

  return (
    <main className="flex-1 safe-x pt-4 pb-10">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h1 className="text-xl font-extrabold tracking-tight text-[var(--ink)]">Ideas</h1>
          <p className="mt-0.5 text-xs text-[var(--ink-muted)]">
            Save spots and vote up or down — one vote per person.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            if (!requireMember()) return;
            setEditor({
              open: true,
              mode: "create",
              defaultCity: cityFilter === "All" ? "Tokyo" : cityFilter,
            });
          }}
          className="inline-flex min-h-[44px] shrink-0 items-center rounded-full bg-[var(--ink)] px-4 text-sm font-bold text-[var(--bg)] active:scale-95"
        >
          + Add idea
        </button>
      </div>

      {/* City filter */}
      <div className="-mx-1 mt-3.5 flex gap-1.5 overflow-x-auto px-1 pb-1 no-scrollbar">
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

      {/* Kind filter */}
      <div className="-mx-1 mt-2 flex gap-1.5 overflow-x-auto px-1 pb-1 no-scrollbar">
        <button
          type="button"
          onClick={() => setKindFilter("all")}
          className={`min-h-[36px] shrink-0 rounded-full border px-3 text-xs font-semibold ${
            kindFilter === "all"
              ? "border-[var(--ink)] bg-[var(--ink)]/10 text-[var(--ink)]"
              : "border-[var(--border)] bg-[var(--bg)] text-[var(--ink-muted)]"
          }`}
        >
          All kinds
        </button>
        {KINDS.map((k) => (
          <button
            key={k.value}
            type="button"
            onClick={() => setKindFilter(k.value)}
            className={`min-h-[36px] shrink-0 rounded-full border px-3 text-xs font-semibold ${
              kindFilter === k.value
                ? "border-[var(--ink)] bg-[var(--ink)]/10 text-[var(--ink)]"
                : "border-[var(--border)] bg-[var(--bg)] text-[var(--ink-muted)]"
            }`}
          >
            {k.label}
          </button>
        ))}
      </div>

      {loading && !bootstrap ? (
        <div className="mt-4 space-y-3" aria-busy="true">
          {Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
              <div className="h-4 w-24 animate-pulse rounded bg-[var(--border)]" />
              <div className="mt-2 h-5 w-48 animate-pulse rounded bg-[var(--border)]" />
              <div className="mt-2 h-10 w-full animate-pulse rounded bg-[var(--border)]" />
            </div>
          ))}
        </div>
      ) : error && !bootstrap ? (
        <div
          role="alert"
          className="mt-4 rounded-2xl border border-[var(--danger)]/30 bg-[var(--danger-bg)] p-4 text-sm text-[var(--danger)]"
        >
          <p className="font-bold">Could not load ideas</p>
          <p className="mt-1 text-xs">{error}</p>
          <button
            type="button"
            onClick={() => void refresh()}
            className="mt-3 min-h-[44px] rounded-xl border border-[var(--danger)]/40 px-4 text-xs font-bold"
          >
            Retry
          </button>
        </div>
      ) : filtered.length === 0 ? (
        <div className="mt-4 rounded-3xl border border-dashed border-[var(--border-strong)] bg-[var(--surface)] px-5 py-8 text-center">
          <p className="text-base font-bold text-[var(--ink)]">No ideas match yet</p>
          <p className="mt-1 text-sm text-[var(--ink-muted)]">
            Drop a ramen spot, izakaya, or day trip idea so everyone can vote.
          </p>
          <div className="mt-4 flex justify-center gap-2">
            {cityFilter !== "All" || kindFilter !== "all" ? (
              <button
                type="button"
                onClick={() => {
                  setCityFilter("All");
                  setKindFilter("all");
                }}
                className="min-h-[44px] rounded-xl border border-[var(--border)] bg-[var(--bg)] px-4 text-sm font-semibold text-[var(--ink)]"
              >
                Reset filters
              </button>
            ) : null}
            <button
              type="button"
              onClick={() => {
                if (!requireMember()) return;
                setEditor({ open: true, mode: "create", defaultCity: "Tokyo" });
              }}
              className="min-h-[44px] rounded-xl bg-[var(--tokyo)] px-4 text-sm font-bold text-white"
            >
              + Add idea
            </button>
          </div>
        </div>
      ) : (
        <div className="mt-4 space-y-3">
          {filtered.map((rec) => {
            const theme = getCityTheme(rec.city);
            const href = safeHttpUrl(rec.url);
            return (
              <article
                key={rec.id}
                className="flex gap-3 rounded-2xl border border-[var(--border)] bg-[var(--surface-elevated)] p-3.5 shadow-xs"
              >
                {/* Vote column */}
                <div className="flex shrink-0 flex-col items-center justify-center rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-1">
                  <button
                    type="button"
                    disabled={votingId === rec.id}
                    onClick={() => void handleVote(rec, 1)}
                    aria-label={`Upvote ${rec.title}`}
                    aria-pressed={rec.myVote === 1}
                    className={`inline-flex h-11 w-11 items-center justify-center rounded-xl transition active:scale-90 ${
                      rec.myVote === 1
                        ? "bg-[var(--tokyo)] text-white"
                        : "text-[var(--ink-muted)] hover:text-[var(--ink)]"
                    }`}
                  >
                    <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M18 15l-6-6-6 6" />
                    </svg>
                  </button>

                  <span
                    className="my-0.5 text-sm font-extrabold tabular-nums text-[var(--ink)]"
                    aria-label={`Score ${rec.score}`}
                  >
                    {rec.score > 0 ? `+${rec.score}` : rec.score}
                  </span>

                  <button
                    type="button"
                    disabled={votingId === rec.id}
                    onClick={() => void handleVote(rec, -1)}
                    aria-label={`Downvote ${rec.title}`}
                    aria-pressed={rec.myVote === -1}
                    className={`inline-flex h-11 w-11 items-center justify-center rounded-xl transition active:scale-90 ${
                      rec.myVote === -1
                        ? "bg-[var(--ink)] text-[var(--bg)]"
                        : "text-[var(--ink-muted)] hover:text-[var(--ink)]"
                    }`}
                  >
                    <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M6 9l6 6 6-6" />
                    </svg>
                  </button>
                </div>

                {/* Idea details */}
                <div className="min-w-0 flex-1">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-bold text-white"
                        style={{ background: theme.cssVar }}
                      >
                        {theme.code} · {rec.city}
                      </span>
                      <span className="rounded-md border border-[var(--border)] px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[var(--ink-muted)]">
                        {rec.kind}
                      </span>
                      {rec.isSample ? (
                        <span className="rounded-md border border-[var(--amber-border)] bg-[var(--amber-bg)] px-1.5 py-0.5 text-[10px] font-bold text-[var(--amber-ink)]">
                          Sample
                        </span>
                      ) : null}
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        if (!requireMember()) return;
                        setEditor({ open: true, mode: "edit", rec });
                      }}
                      aria-label={`Edit ${rec.title}`}
                      className="inline-flex h-9 shrink-0 items-center rounded-lg px-2 text-xs font-semibold text-[var(--ink-muted)] hover:bg-[var(--surface)]"
                    >
                      Edit
                    </button>
                  </div>

                  <h2 className="mt-1.5 text-base font-bold leading-snug text-[var(--ink)] break-words">
                    {rec.title}
                  </h2>

                  {rec.note ? (
                    <p className="mt-1 text-sm leading-relaxed text-[var(--ink-muted)] whitespace-pre-wrap break-words">
                      <SafeLinkedText text={rec.note} />
                    </p>
                  ) : null}

                  <div className="mt-2.5 flex flex-wrap items-center gap-2">
                    {href ? (
                      <a
                        href={href}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex min-h-[36px] items-center rounded-full border border-[var(--border)] bg-[var(--surface)] px-3 text-xs font-semibold text-[var(--ink)]"
                      >
                        Open link ↗
                      </a>
                    ) : null}
                    {rec.createdBy ? (
                      <span className="text-[11px] text-[var(--ink-muted)]">
                        Added by {rec.createdBy}
                      </span>
                    ) : null}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {editor.open ? (
        <IdeaEditorSheet
          key={editor.mode === "edit" ? editor.rec.id : `new-idea-${editor.defaultCity}`}
          state={editor}
          onClose={() => setEditor({ open: false })}
        />
      ) : null}
    </main>
  );
}

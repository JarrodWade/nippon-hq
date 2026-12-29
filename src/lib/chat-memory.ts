import { sql, transaction } from "./db";
import { newId } from "./ids";
import { reserveLlmCall } from "./llm-budget";
import { currentTrip, currentTripId, currentUser } from "./trip-context";
import { llmConfigured } from "./store";
import { recordAiOutcome } from "./ai-health";
import type { AiStatus } from "./ai-health-types";
import { xaiRespond } from "./xai";

/** Keep this many recent private messages in the live Grok prompt. */
export const CHAT_RECENT_WINDOW = 30;
/** Compact when a private thread grows past this many messages. */
export const CHAT_COMPACT_AFTER = 40;
export const TRIP_MEMORY_MAX = 24;
export const TRIP_FACT_MAX = 200;
const SUMMARY_MAX = 1500;

export type TripMemoryFact = {
  id: string;
  fact: string;
  saidBy: string;
  canRemove: boolean;
  createdAt: string;
};

export async function listTripMemory(): Promise<TripMemoryFact[]> {
  const rows = await sql<{ id: string; fact: string; said_by: string; said_by_id: string | null; created_at: string }>(
    `select id, fact, said_by, said_by_id, created_at::text
     from trip_memory
     where trip_id = $1
     order by created_at, id`,
    [currentTripId()],
  );
  return rows.map((row) => ({
    id: row.id,
    fact: row.fact,
    saidBy: row.said_by,
    canRemove: currentTrip().role === "owner" || row.said_by_id === currentUser().id,
    createdAt: new Date(row.created_at).toISOString(),
  }));
}

export function tripMemoryBrief(facts: TripMemoryFact[]): string {
  if (facts.length === 0) return "Trip preferences: none yet.";
  return `Trip preferences: ${facts.map((row) => `${row.fact} (${row.saidBy})`).join("; ")}.`;
}

/** Only the explicit share button writes this table. Private messages and
 * assistant tools never publish facts. Do not evict a friend's fact at capacity. */
export async function shareTripFact(raw: string) {
  const fact = raw.replace(/\s+/g, " ").trim();
  if (!fact || fact.length > TRIP_FACT_MAX || /vpt_[^\s]{8,}/i.test(fact)) {
    throw Object.assign(new Error("Use 1–200 characters without tracker tokens."), { status: 400 });
  }
  const tripId = currentTripId();
  const me = currentUser();
  return transaction(async (q) => {
    await q("select pg_advisory_xact_lock(25, hashtext($1))", [tripId]);
    const existing = await listTripMemory();
    if (existing.some(row => row.fact.toLowerCase() === fact.toLowerCase())) return existing;
    if (existing.length >= TRIP_MEMORY_MAX) {
      throw Object.assign(new Error(`This trip has ${TRIP_MEMORY_MAX} preferences. Remove one before sharing another.`), { status: 409 });
    }
    await q(
      "insert into trip_memory (id, trip_id, fact, said_by, said_by_id) values ($1, $2, $3, $4, $5)",
      [newId(), tripId, fact, me.name, me.id],
    );
    return listTripMemory();
  });
}

export async function removeTripFact(id: string) {
  const rows = await sql(
    "delete from trip_memory where trip_id = $1 and id = $2 and (said_by_id = $3 or $4) returning id",
    [currentTripId(), id, currentUser().id, currentTrip().role === "owner"],
  );
  if (!rows.length) throw Object.assign(new Error("Preference unavailable."), { status: 404 });
  return listTripMemory();
}

export async function privateContext() {
  const [row] = await sql<{ summary: string; compacted_through: string | null }>(
    "select summary, compacted_through from chat_summaries where trip_id = $1 and user_id = $2",
    [currentTripId(), currentUser().id],
  );
  return { summary: row?.summary?.trim() ?? "", through: row?.compacted_through ?? null };
}

export async function getPrivateSummary() {
  return (await privateContext()).summary;
}

function clipSummary(text: string): string {
  const trimmed = text.replace(/\s+/g, " ").trim();
  if (trimmed.length <= SUMMARY_MAX) return trimmed;
  return `${trimmed.slice(0, SUMMARY_MAX - 1).trim()}…`;
}

function fallbackSummary(previous: string, lines: string[]): string {
  return clipSummary([previous, ...lines].filter(Boolean).join(" "));
}

async function summarizeOlderTurns(previous: string, lines: string[], sessionHash: string) {
  const fallback = (status: AiStatus) => ({ summary: fallbackSummary(previous, lines), status });
  if (!llmConfigured() || lines.length === 0) return fallback("skipped");
  if (!(await reserveLlmCall(sessionHash, currentUser().id))) return fallback("limited");
  try {
    const result = await xaiRespond({
      feature: "memory",
      input: [
        {
          role: "system",
          content:
            "Summarize this private trip chat for later turns. Keep names, preferences, decisions, and open questions. Stay under 120 words. Do not invent facts.",
        },
        {
          role: "user",
          content: [previous ? `Earlier summary: ${previous}` : "", "Older turns:", ...lines].filter(Boolean).join("\n"),
        },
      ],
      tools: [],
    });
    if (!result.text.trim()) return fallback("fallback");
    return { summary: clipSummary(result.text), status: "ok" as const };
  } catch {
    return fallback("fallback");
  }
}

/** Fold turns that fell out of the recent window into this person's private summary. */
export async function compactPrivateChat(sessionHash: string): Promise<void> {
  const tripId = currentTripId();
  const userId = currentUser().id;
  const { summary: previous, through } = await privateContext();
  // Read the oldest unsummarized batch, never the newest slice. After a long
  // interruption, the next compaction must advance without skipping a gap.
  const messages = await sql<{ id: string; role: "user" | "assistant"; text: string }>(
    `select m.id, m.role, m.text from chat_messages m
     left join chat_messages cursor_row on cursor_row.id = $3
       and cursor_row.trip_id = m.trip_id and cursor_row.thread_user_id = m.thread_user_id
     where m.trip_id = $1 and m.thread_user_id = $2
       and (cursor_row.id is null or (m.created_at, m.id) > (cursor_row.created_at, cursor_row.id))
     order by m.created_at, m.id limit $4`,
    [tripId, userId, through, CHAT_COMPACT_AFTER + CHAT_RECENT_WINDOW],
  );
  if (!through && messages.length <= CHAT_COMPACT_AFTER) return;
  const fresh = messages.slice(0, -CHAT_RECENT_WINDOW);
  if (fresh.length < CHAT_COMPACT_AFTER - CHAT_RECENT_WINDOW) return;
  const lines = fresh.map((message) => `${message.role === "user" ? "Person" : "Assistant"}: ${message.text || "(photo)"}`);
  const { summary, status } = await summarizeOlderTurns(previous, lines, sessionHash);
  const lastId = fresh[fresh.length - 1].id;
  // A clear may have finished during the model request. Lock an original
  // message through commit so clear either runs after us or wins outright.
  const committed = await transaction(async (q) => {
    const live = await q(
      "select id from chat_messages where trip_id = $1 and thread_user_id = $2 and id = $3 for update",
      [tripId, userId, lastId],
    );
    if (!live.length) return false;
    const rows = await q(
      `insert into chat_summaries (trip_id, user_id, summary, compacted_through, updated_at)
       values ($1, $2, $3, $4, now())
       on conflict (trip_id, user_id) do update
         set summary = excluded.summary,
             compacted_through = excluded.compacted_through,
             updated_at = now()
       where chat_summaries.compacted_through is not distinct from $5 returning 1`,
      [tripId, userId, summary, lastId, through],
    );
    return rows.length > 0;
  }).catch(error => {
    if (status !== "skipped") recordAiOutcome("memory", "failed", { committed: false });
    throw error;
  });
  if (status !== "skipped") recordAiOutcome("memory", committed ? status : "skipped", {
    committed, items: fresh.length, summary: status === "ok", characters: summary.length,
  });
}

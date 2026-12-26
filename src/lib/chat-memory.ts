import { sql } from "./db";
import { newId } from "./ids";
import { reserveLlmCall } from "./llm-budget";
import { currentTripId, currentUser } from "./trip-context";
import { llmConfigured } from "./store";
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
  createdAt: string;
};

export async function listTripMemory(): Promise<TripMemoryFact[]> {
  const rows = await sql<{ id: string; fact: string; said_by: string; created_at: string }>(
    `select id, fact, said_by, created_at::text
     from trip_memory
     where trip_id = $1
     order by created_at, id`,
    [currentTripId()],
  );
  return rows.map((row) => ({
    id: row.id,
    fact: row.fact,
    saidBy: row.said_by,
    createdAt: new Date(row.created_at).toISOString(),
  }));
}

export function tripMemoryBrief(facts: TripMemoryFact[]): string {
  if (facts.length === 0) return "Trip memory: none yet.";
  return `Trip memory: ${facts.map((row) => `${row.fact} (${row.saidBy})`).join("; ")}.`;
}

export async function rememberGroupFact(raw: string): Promise<TripMemoryFact | { error: string }> {
  const fact = raw.replace(/\s+/g, " ").trim().slice(0, TRIP_FACT_MAX);
  if (!fact) return { error: "A group fact needs some text." };
  const tripId = currentTripId();
  const me = currentUser();
  const existing = await sql<{ id: string }>(
    "select id from trip_memory where trip_id = $1 and lower(fact) = lower($2) limit 1",
    [tripId, fact],
  );
  if (existing[0]) {
    const rows = await listTripMemory();
    return rows.find((row) => row.id === existing[0].id) ?? { error: "Could not save that fact." };
  }
  const id = newId();
  await sql(
    "insert into trip_memory (id, trip_id, fact, said_by, said_by_id) values ($1, $2, $3, $4, $5)",
    [id, tripId, fact, me.name, me.id],
  );
  const extras = await sql<{ id: string }>(
    `select id from trip_memory where trip_id = $1 order by created_at desc, id desc offset $2`,
    [tripId, TRIP_MEMORY_MAX],
  );
  for (const row of extras) {
    await sql("delete from trip_memory where id = $1 and trip_id = $2", [row.id, tripId]);
  }
  return { id, fact, saidBy: me.name, createdAt: new Date().toISOString() };
}

/** Pull a group fact from a plain "remember that …" line. */
export async function rememberFactsFromText(text: string): Promise<void> {
  const match = text.trim().match(/^(?:please\s+)?remember(?:\s+that)?[:\s]+(.+)$/i);
  if (!match?.[1]) return;
  await rememberGroupFact(match[1]);
}

export async function getPrivateSummary(): Promise<string> {
  const rows = await sql<{ summary: string }>(
    "select summary from chat_summaries where trip_id = $1 and user_id = $2",
    [currentTripId(), currentUser().id],
  );
  return rows[0]?.summary?.trim() ?? "";
}

/** Delete only the current user's private chat summary for the active trip. */
export async function clearPrivateSummary(): Promise<void> {
  await sql(
    "delete from chat_summaries where trip_id = $1 and user_id = $2",
    [currentTripId(), currentUser().id],
  );
}

function clipSummary(text: string): string {
  const trimmed = text.replace(/\s+/g, " ").trim();
  if (trimmed.length <= SUMMARY_MAX) return trimmed;
  return `${trimmed.slice(0, SUMMARY_MAX - 1).trim()}…`;
}

function fallbackSummary(previous: string, lines: string[]): string {
  return clipSummary([previous, ...lines].filter(Boolean).join(" "));
}

async function summarizeOlderTurns(previous: string, lines: string[], sessionHash: string): Promise<string> {
  if (!llmConfigured() || lines.length === 0) return fallbackSummary(previous, lines);
  if (!(await reserveLlmCall(sessionHash, currentUser().id))) return fallbackSummary(previous, lines);
  try {
    const result = await xaiRespond({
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
    return clipSummary(result.text || fallbackSummary(previous, lines));
  } catch {
    return fallbackSummary(previous, lines);
  }
}

/** Fold turns that fell out of the recent window into this person's private summary. */
export async function compactPrivateChat(
  messages: { id: string; role: "user" | "assistant"; text: string }[],
  sessionHash: string,
): Promise<void> {
  if (messages.length <= CHAT_COMPACT_AFTER) return;
  const older = messages.slice(0, -CHAT_RECENT_WINDOW);
  if (older.length === 0) return;
  const tripId = currentTripId();
  const userId = currentUser().id;
  const rows = await sql<{ summary: string; compacted_through: string | null }>(
    "select summary, compacted_through from chat_summaries where trip_id = $1 and user_id = $2",
    [tripId, userId],
  );
  const previous = rows[0]?.summary?.trim() ?? "";
  const through = rows[0]?.compacted_through ?? null;
  const start = through ? older.findIndex((message) => message.id === through) + 1 : 0;
  const fresh = older.slice(Math.max(0, start));
  if (fresh.length === 0 && previous) return;
  const lines = fresh.map((message) => `${message.role === "user" ? "Person" : "Assistant"}: ${message.text || "(photo)"}`);
  const summary = await summarizeOlderTurns(previous, lines, sessionHash);
  const lastId = older[older.length - 1]?.id ?? through;
  await sql(
    `insert into chat_summaries (trip_id, user_id, summary, compacted_through, updated_at)
     values ($1, $2, $3, $4, now())
     on conflict (trip_id, user_id) do update
       set summary = excluded.summary,
           compacted_through = excluded.compacted_through,
           updated_at = now()`,
    [tripId, userId, summary, lastId],
  );
}

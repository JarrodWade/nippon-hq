import { lockPlanChanges } from "./changes";
import { findCity } from "./city-match";
import type { ChatAction } from "./contract";
import { sql, transaction } from "./db";
import { listFlights } from "./flights";
import { newId } from "./ids";
import { listCities, listIdeas, listStays } from "./plan";
import { listTrains } from "./trains";
import { currentTripId, currentUser } from "./trip-context";

const commands = {
  add: "add", save: "add", put: "add",
  update: "update", change: "update", edit: "update", move: "update",
  schedule: "update", unschedule: "update", rename: "update",
  remove: "remove", delete: "remove",
} as const;

type Intent = { operation: string; verb: string; subject: string };
const normalize = (s: string) => s.trim().replace(/\s+/g, " ").toLowerCase();

/** Only direct instructions in the current typed message count. Never infer
 * authorization from a tool, previous turn, document, memory or image. */
export function writeIntents(text: string): Intent[] {
  const value = normalize(text).replace(/^(?:(?:can|could|would|will) you )?(?:please )?/, "");
  if (/\b(?:not|never|don't|don’t|unless|if|maybe|should|without)\b/.test(value)) return [];
  const clauses = value.split(new RegExp("(?:,? and |; )(?=(?:please )?(?:" + Object.keys(commands).join("|") + ") )"));
  const intents: Intent[] = [];
  for (const clause of clauses) {
    const [, verb, subject] = clause.match(/^(?:please )?(\w+) (.+)$/) ?? [];
    if (!Object.hasOwn(commands, verb)) return [];
    intents.push({ operation: commands[verb as keyof typeof commands], verb, subject });
  }
  return intents;
}

export function ambiguousActivityTitle(title: string) {
  return /^(?:it|that|this|them|these|those|(?:an?|the|that|this) (?:activity|idea|one)|something)$/.test(
    normalize(title).replace(/[.!?]+$/, ""),
  );
}

type Fields = Record<string, unknown>;
type Proposal = ChatAction & { proposal: { tool: string; fields: Fields; revision: string } };

/** Only exact, fully specified activity commands can bypass the review button.
 * Extra model fields (even notes) always require explicit confirmation. */
export async function exactActivityCommand(tool: string, fields: Fields, intent: Intent) {
  const subject = intent.subject.replace(/[.!?]$/, "");
  if (tool === "add_idea" && typeof fields.title === "string" && fields.title.trim()) {
    if (Object.keys(fields).some(k => !["title", "category", "scheduledDate", "city"].includes(k))) return false;
    const title = normalize(fields.title);
    if (ambiguousActivityTitle(title)) return false;
    if (fields.city && fields.scheduledDate) return false;
    if (fields.city && typeof fields.city === "string") {
      const city = normalize(fields.city);
      if ((await listCities()).filter(c => normalize(c.name) === city).length !== 1) return false;
    }
    const where = fields.city || fields.scheduledDate;
    const wanted = subject.replace(/^(?:an? )/, "");
    return where ? ["to", "on", "in"].some(p => wanted === title + " " + p + " " + normalize(String(where))) : wanted === title;
  }
  if (tool !== "update_idea" || !Object.hasOwn(fields, "scheduledDate") ||
      Object.keys(fields).some(k => !["id", "scheduledDate"].includes(k))) return false;
  const ideas = await listIdeas(null);
  const idea = ideas.find(i => i.id === fields.id);
  if (!idea) return false;
  const title = normalize(idea.title);
  if (ambiguousActivityTitle(title) || ideas.filter(i => normalize(i.title) === title).length !== 1) return false;
  if (fields.scheduledDate === null) {
    return (intent.verb === "unschedule" && subject === title) ||
      (intent.verb === "move" && [title + " to backlog", title + " to the backlog"].includes(subject));
  }
  return ["move", "schedule"].includes(intent.verb) &&
    ["on", "to"].some(p => subject === title + " " + p + " " + fields.scheduledDate);
}

async function targetLabel(tool: string, fields: Fields) {
  const parts = (...values: unknown[]) => values.filter(Boolean).join(" · ");
  if (tool.startsWith("add_")) return "";
  if (tool.endsWith("_idea")) {
    const row = (await listIdeas(null)).find(i => i.id === fields.id);
    if (row) return parts(row.title, row.area, row.scheduledDate ?? "Backlog", row.startTime);
  } else if (tool.endsWith("_flight")) {
    const row = (await listFlights()).find(f => f.id === fields.id);
    if (row) return parts(row.flightNumber, row.fromPlace + " → " + row.toPlace, row.departAt);
  } else if (tool.endsWith("_train")) {
    const row = (await listTrains()).find(t => t.id === fields.id);
    if (row) return parts(row.trainName, row.trainNumber, row.origin + " → " + row.destination, row.date, row.departTime);
  } else if (tool.endsWith("_hotel")) {
    const row = (await listStays()).find(s => s.id === fields.id);
    if (row) return parts(row.name, row.checkIn, row.checkOut);
  } else if (tool === "update_city" && typeof fields.city === "string") {
    const row = findCity(await listCities(), fields.city, { start: typeof fields.startDate === "string" ? fields.startDate : null });
    if (row) return parts(row.name, row.startDate);
  }
  throw new Error("Choose a specific item first.");
}

async function revision() {
  const [row] = await sql<{ rev: string }>(
    "select coalesce(max(id), 0)::text as rev from change_sets where trip_id = $1 and kind = 'plan'",
    [currentTripId()],
  );
  return row.rev;
}

/** Store the server-generated proposal on the private assistant message.
 * Send only a plain-text preview and opaque action ID to the browser. */
export async function reviewChange(tool: string, fields: Fields): Promise<Proposal> {
  const rev = await revision();
  const target = await targetLabel(tool, fields);
  const details = Object.entries(fields).filter(([key]) => key !== "id").map(([key, value]) => {
    const field = key.replace(/([A-Z])/g, " $1").toLowerCase();
    return field + " · " + (value === null || value === "" ? "clear" : String(value));
  });
  const label = [tool.replace("_", " ").replace("idea", "activity") + (target ? " · " + target : ""), ...details].join("\n");
  return { kind: "confirm-change", label, itemId: newId(), proposal: { tool, fields, revision: rev } };
}

export function confirmChange(
  messageId: string, actionId: string,
  apply: (name: string, fields: Fields) => Promise<{ action?: ChatAction }>,
) {
  return transaction(async q => {
    await lockPlanChanges();
    const [row] = await q<{ actions: (ChatAction | Proposal)[] }>(
      `select actions from chat_messages where trip_id = $1 and thread_user_id = $2 and id = $3
       and role = 'assistant' and created_at > now() - interval '15 minutes' for update`,
      [currentTripId(), currentUser().id, messageId],
    );
    const action = row?.actions.find(a => a.kind === "confirm-change" && a.itemId === actionId);
    if (!action || !("proposal" in action) || action.proposal.revision !== await revision()) {
      throw Object.assign(new Error("This preview expired or the trip changed. Ask again for a fresh preview."), { status: 409 });
    }
    const { tool, fields } = action.proposal;
    const result = await apply(tool, fields);
    if (!result.action) throw Object.assign(new Error("No change made. Check the details in Journey."), { status: 400 });
    const actions = row.actions.map(a => a === action ? result.action : a);
    await q("update chat_messages set actions = $2::jsonb, text = $3 where id = $1",
      [messageId, JSON.stringify(actions), "Trip updated."]);
  });
}

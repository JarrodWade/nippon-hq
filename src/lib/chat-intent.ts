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

type Intent = {
  operation: string;
  verb: string;
  subject: string;
  reviewOnly: boolean;
  activityOnly: boolean;
};
const normalize = (s: string) => s.trim().replace(/\s+/g, " ").toLowerCase();

const backlog = /\s+(?:to|in|into) (?:(?:the|our|my|trip) )?backlog[.!?]?$/;
const example = 'Try “Add Kumo Coffee to the backlog” or “Add Kumo Coffee on YYYY-MM-DD” with the place and date you want.';
const clarify = "Please name the activity you want to add, one place at a time. " + example + " Nothing has been changed.";

function addRequest(value: string) {
  const stripped = value
    .replace(/^(?:yes|yeah|yep|sure|ok(?:ay)?|great|thanks)[,!]? /, "")
    .replace(/^please /, "")
    .replace(/^(?:(?:can|could|would|will) you |i(?:'d| would) like (?:you )?to |i want (?:you )?to |let's |can we )/, "")
    .replace(/^please /, "");
  return /^(?:add|put|save) /.test(stripped) ? stripped : value;
}

function capabilityQuestion(question: string) {
  const prefix = /^(?:you (?:can(?:not|'t)?|can not)|can(?:'t)? you|are you able to|why can(?:'t|not) you) (?:actually )?(?:add|save|edit|change)\b/;
  if (!prefix.test(question)) return false;
  const subject = question.replace(prefix, "")
    .replace(/,? (?:right|correct)$/, "")
    .replace(/ (?:to|in) (?:(?:the|our|my|trip) )?(?:backlog|itinerary|trip|journey)$/, "").trim();
  return !subject || /^(?:anything|things|places|items|activities|food|coffee|coffee shops|cafés|cafes|restaurants|food and coffee|coffee and food|the trip|my itinerary|stuff)$/.test(subject);
}

// A prior offer may prompt a clarification. It never supplies a command,
// place, tool or authorization.
export function afterSaveOffer(text: string, prior: string) {
  const yes = /^(?:yes|yep|yeah|sure|ok(?:ay)?|please)(?:,? (?:please|do|go ahead))?[.!]*$/;
  if (yes.test(normalize(text)) && /\b(?:add|save|backlog)\b/i.test(prior)) return clarify;
}

export function chatGuidance(text: string) {
  const value = normalize(text).replaceAll("’", "'").replace(/[.!?]+$/, "");
  const question = value.replace(/^(?:(?:ok(?:ay)?|wait|so|then|well)[, ]+)+/, "");
  if (/^(?:what (?:all )?can you (?:actually )?do|what are your (?:capabilities|limitations)|what can you help (?:me )?with|how can you help(?: me)?)(?: here| for (?:me|us)| in (?:this )?(?:chat|app))?$/.test(question)) {
    return "I can check your itinerary, research places, translate, check weather and help change the shared trip. I can add cafés and restaurants to the backlog or a date. I ask before applying inferred details. Use Expenses to log spending. " + example;
  }
  if (capabilityQuestion(question)) {
    return "I can add places to the shared trip. An activity without a date goes to the backlog. " + example + " This question didn’t change the trip.";
  }
  const request = addRequest(value);
  const referent = request.replace(/^(?:add|put|save) (?:all (?:of )?)?/, "").split(/ (?:to|in|into|on|for) /)[0];
  if (/^(?:add|put|save) /.test(request) &&
      /^(?:those|these|them|both|that|it|this|the first one|the second one)(?: (?:ones?|places?|spots?|suggestions?|caf[eé]s?|restaurants?|coffee shops?))?$/.test(referent)) {
    return clarify;
  }
}

export function matchesTool(intent: Intent, name: string) {
  return intent.activityOnly ? name === "add_idea" : name.startsWith(intent.operation + "_");
}

/** Only direct instructions in the current typed message count. Never infer
 * authorization from a tool, previous turn, document, memory or image. */
export function writeIntents(text: string): Intent[] {
  const raw = normalize(text).replaceAll("’", "'");
  if (/\b(?:not|never|don't|dont|cannot|can't|no|unless|if|maybe|should|without|instead|except|but)\b/.test(raw) || chatGuidance(raw)) return [];
  const original = raw.replace(/^(?:(?:can|could|would|will) you )?(?:please )?/, "");
  const value = addRequest(original);
  const extended = original !== value;
  const reviewOnly = extended || raw.includes("?") || /^(?:can|could|would|will) you /.test(raw);
  const clauses = value.split(new RegExp("(?:,? and |; )(?=(?:please )?(?:" + Object.keys(commands).join("|") + ") )"));
  const intents: Intent[] = [];
  for (const clause of clauses) {
    const [, verb, subject] = clause.match(/^(?:please )?(\w+) (.+)$/) ?? [];
    if (!Object.hasOwn(commands, verb)) return [];
    const operation = commands[verb as keyof typeof commands];
    // New conversational forms only authorize a preview for a single activity.
    if (extended && (operation !== "add" || clauses.length !== 1)) return [];
    const activityOnly = extended || (operation === "add" && backlog.test(subject));
    intents.push({ operation, verb, subject, reviewOnly, activityOnly });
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
  if (intent.reviewOnly) return false;
  const subject = intent.subject.replace(/[.!?]$/, "");
  if (tool === "add_idea" && typeof fields.title === "string" && fields.title.trim()) {
    if (Object.keys(fields).some(k => !["title", "category", "scheduledDate", "city"].includes(k))) return false;
    const title = normalize(fields.title);
    if (ambiguousActivityTitle(title)) return false;
    if (backlog.test(subject)) {
      if (/\b(?:or|and|them|those|these|both|all)\b|[,;]/.test(title)) return false;
      return !fields.city && !fields.scheduledDate && subject.replace(backlog, "") === title;
    }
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
export async function reviewChange(tool: string, fields: Fields, intent?: Intent): Promise<Proposal> {
  // A model-supplied date cannot redirect an explicit backlog request.
  // Keep review mandatory and bind the stored fields to the visible preview.
  if (tool === "add_idea" && intent && backlog.test(intent.subject)) {
    fields = { ...fields };
    delete fields.scheduledDate;
    delete fields.startTime;
  }
  const rev = await revision();
  const target = await targetLabel(tool, fields);
  const details = Object.entries(fields).filter(([key]) => key !== "id").map(([key, value]) => {
    const field = key.replace(/([A-Z])/g, " $1").toLowerCase();
    return field + " · " + (value === null || value === "" ? "clear" : String(value));
  });
  if (tool === "add_idea" && !fields.scheduledDate) details.push("destination · Backlog");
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

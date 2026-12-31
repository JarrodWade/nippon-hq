import { approve, askDay, clean, replyText, resolveDay } from "./chat-language";
import { lockPlanChanges } from "./changes";
import { ambiguousActivityTitle, revision } from "./chat-intent";
import { runTurnWrite } from "./chat-turn";
import { ideaCreateSchema, type ChatAction } from "./contract";
import { sql } from "./db";
import { getIdea, listIdeas } from "./plan";
import { currentTripId, currentUser } from "./trip-context";
import { isExcludedUrl } from "./xai";

const clarify = "Please name the activity you want to add. Which place did you mean?";
const refer = /^(?:(?:yes|yeah|sure|okay|ok)[,!]? )?(?:(?:can|could|would|will) you |let['’]s )?(?:please )?(?:add|save|put|schedule|slot in|pencil in) (?:it|(?:that|this)(?: one| place| spot| café| cafe| restaurant)?)(?: (?:to|on|for|in|into) (.+))?$/;

export function followup(text: string) {
  const value = replyText(text);
  if (clean(text).endsWith("?") && !/^(?:can|could|would|will) you /.test(value)) return;
  if (approve.test(value)) return { affirmative: true, destination: "" };
  const choice = /^(?:the )?(first|second|third|last)(?: one)?[.!]?$|^(\d{4}-\d{2}-\d{2}|(?:the )?backlog|(?:mon|tues|wednes|thurs|fri|satur|sun)day|[a-z]{3,9} \d{1,2})[.!]?$/.exec(value);
  if (choice) return { affirmative: false, choice: choice[1] ?? choice[2], destination: "" };
  const match = refer.exec(value.replace(/[.!?]+$/, "").replace(/,? please$/, ""));
  if (match) return { affirmative: false, destination: match[1] ?? "" };
}

type Fields = Record<string, unknown>;
type Previous = {
  id: string; role: string; text: string; fresh: boolean; is_demo: boolean; structured: boolean;
  actions: (ChatAction & { proposal?: { revision: string; tool: string; fields: Fields } })[];
};

// Only a single, visible offer can give "yes" a meaning. Never execute a
// tool name, date guess, private notes or instructions from generated prose.
export function recommendation(text: string, affirmative: boolean) {
  const [answer, sources] = text.split("\n\n**Sources**\n");
  const body = answer.trim();
  if (sources && !sources.trim().split("\n").every(line => /^- https?:\/\/\S+$/.test(line))) return;
  const offer = /(?:^|[.!]\s+|\n)(?:would you like me to|want me to|shall i|should i|do you want me to|can i) (?:add|save|put) ([^?\n]+?)(?: (?:to|on|for|in|into) ([^?\n]+))?\?$/i.exec(body);
  if (affirmative && !offer) return;
  if (/[?`]|^\s*>/m.test(body.slice(0, offer?.index))) return;
  const cards = [...body.matchAll(/^(?:[-*] |\d+\. )?\*\*([^*\n]+)\*\*(?: · (coffee|food|sites|events|travel)(?: · ([^\n]{1,120}))?)?/gim)];
  const named = offer?.[1].replaceAll("**", "").trim();
  const pronoun = named && /^(?:it|this|that|this place|that place|this one|that one)$/i.test(named);
  const card = named && !pronoun ? cards.find(c => clean(c[1]) === clean(named)) : cards[0];
  const single = /^(?:I recommend|I suggest|Try|I’d recommend|I'd recommend) ([^.!?\n]+)[.!]$/i.exec(body.slice(0, offer?.index !== undefined ? offer.index + 1 : undefined).trim());
  if ((!named || pronoun) && cards.length !== 1 && !single) return;
  if (!offer && !card?.[2] && !single && !/coffee|caf[eé]|restaurant|ramen|temple|museum|park|shrine/i.test(card?.[1] ?? "")) return;
  if (!affirmative && cards.length > 1 && !card) return;
  if (single && named && !pronoun && clean(single[1]) !== clean(named)) return;
  const title = (card?.[1] ?? single?.[1] ?? named)?.trim();
  if (single && /\b(?:by|near|for|before|after|with|at|in|which|because)\b/i.test(single[1])) return;
  if (!title || ambiguousActivityTitle(title) || title.length > 150 ||
      /^(?:a|an|the|some|one|any|your|my|our) (?:idea|spot|stop|place|cafe|café|coffee|suggestion|restaurant|option|one|list|reminder|note)\b/i.test(title) ||
      /[^\p{L}\p{N}\p{M} '&’().-]|\b(?:and|or|both|all|them|these|those|it|this|that|places|options|your|my|our|flight|hotel|train|expense|booking|reservation|the first|the second)\b/iu.test(title)) return;
  const category = card?.[2]?.toLowerCase() ?? (/coffee|caf[eé]|espresso/i.test(title) ? "coffee" :
    /restaurant|sushi|ramen|bakery|pizza/i.test(title) ? "food" : "sites");
  const fields: Fields = { title, category };
  if (card?.[3]) fields.area = card[3].trim();
  const links = sources?.trim().split("\n") ?? [];
  if (cards.length <= 1 && links.length === 1 && links[0].startsWith("- https://")) {
    const url = links[0].slice(2);
    if (!isExcludedUrl(url) && !/[?#@\s]/.test(url)) fields.url = url;
  }
  return { fields, destination: offer?.[2] ?? "" };
}

export async function reviewFollowup(
  requestId: string, reply: NonNullable<ReturnType<typeof followup>>,
  dates: () => Promise<string[]>,
  apply: (tool: "add_idea" | "update_idea", fields: Fields) => Promise<ChatAction>,
) {
  return runTurnWrite(requestId, async (): Promise<{ text?: string; action?: ChatAction }> => {
    await lockPlanChanges();
    // Re-read under the same lock as plan writes and button confirmations.
    // A newer turn, another member's thread or a cleared message cannot qualify.
    const rows = await sql<Previous & { request_id: string }>(
      `select id, request_id, role, text, actions, is_demo, tool_results->0->>'offer' is not null and coalesce(tool_results->0->'offer'->>'consumed', 'false') <> 'true' as structured,
         created_at > now() - interval '15 minutes' and not is_demo and not exists (
           select 1 from change_sets c where c.trip_id = $1 and c.kind = 'plan' and c.at > m.created_at
             and c.id::text is distinct from (m.actions->0->>'itemId')
         ) as fresh
       from chat_messages m where trip_id = $1 and thread_user_id = $2
       order by created_at desc, id desc limit 5 for update`,
      [currentTripId(), currentUser().id],
    );
    const [current, last, answered] = rows;
    const fallback = { text: reply.affirmative || reply.choice ? undefined : clarify };
    let [prior, earlier] = [last, answered];
    let destination = reply.destination;
    // A date choice is valid only as the immediate reply to our own
    // disambiguation of a fresh save request. Recheck the original offer.
    if (reply.choice) {
      if (last?.role !== "assistant" || !last.fresh || answered?.role !== "user" ||
          last.request_id !== answered.request_id || !followup(answered.text)) return fallback;
      const choices = /^Which date did you mean — (.+)\?$/.exec(last.text)?.[1].split(" or ");
      if (!choices && last.text !== askDay) return fallback;
      const index = ["first", "second", "third"].indexOf(reply.choice);
      destination = (reply.choice === "last" ? choices?.at(-1) : choices?.[index]) ?? reply.choice;
      if (choices && !choices.includes(destination)) {
        const day = await resolveDay(destination, async () => choices);
        if (!day.date) return { text: askDay };
        destination = day.date;
      }
      [prior, earlier] = rows.slice(3);
    }
    if (current?.request_id !== requestId || current.role !== "user" || prior?.role !== "assistant" || prior.structured) return fallback;
    const proposal = prior.actions.length === 1 ? prior.actions[0].proposal : undefined;
    const preview = proposal?.tool === "add_idea";
    // A second turn may place the just-created backlog item on a day.
    // Bind to the exact creation receipt, never a title or a model-supplied id.
    if (prior.actions.length && !preview) {
      if (!destination || !prior.fresh || prior.actions.length !== 1 || prior.actions[0].kind !== "undo-change") return fallback;
      const created = await sql<{ entity_id: string }>(
        `select r.entity_id from change_rows r join change_sets c on c.id = r.set_id
         where c.trip_id = $1 and c.id = $2 and r.entity = 'idea' and r.before is null`,
        [currentTripId(), prior.actions[0].itemId],
      );
      const idea = created.length === 1 && await getIdea(created[0].entity_id);
      if (!idea || idea.scheduledDate || idea.startTime || idea.day) return fallback;
      const resolved = await resolveDay(destination, dates);
      if (!resolved.date) return { text: resolved.question ?? "It’s already in the backlog." };
      const action = await apply("update_idea", { id: idea.id, scheduledDate: resolved.date });
      if (!action) throw new Error("Activity was not scheduled");
      return { text: "Schedule " + idea.title + " for " + resolved.date + ".", action };
    }
    if (reply.affirmative && !preview && !/\b(?:add|save|put)\b[^?\n]*\?/i.test(prior.text)) return fallback;
    // Only recommendations tied to a real question can outlive the preview window.
    const recommendationPair = !preview && !prior.is_demo && earlier?.role === "user" &&
      !!prior.request_id && earlier.request_id === prior.request_id && !earlier.is_demo;
    if ((!prior.fresh && !recommendationPair) || (preview && proposal.revision !== await revision())) return { text: "That offer expired. Please name the activity again." };
    if (earlier && (earlier.role !== "user" || earlier.request_id !== prior.request_id ||
        /\b(?:translate|rewrite|pretend|repeat|quote|example|simulate)\b/i.test(earlier.text))) return { text: clarify };
    const item = preview
      ? { fields: proposal.fields, destination: String(proposal.fields.scheduledDate ?? "backlog") }
      : recommendation(prior.text, reply.affirmative);
    if (!item) return { text: clarify };
    const target = destination || item.destination;
    if (!target) return { text: askDay };
    const resolved = await resolveDay(target, dates);
    if (resolved.question) return { text: resolved.question };
    const fields: Fields = { ...item.fields, scheduledDate: resolved.date };
    if (fields.startTime) return { text: "Please review the proposed time before adding this activity." };
    const valid = ideaCreateSchema.safeParse(fields);
    if (!valid.success || ambiguousActivityTitle(valid.data.title)) return { text: clarify };
    const title = valid.data.title;
    if ((await listIdeas(null)).some(i => clean(i.title) === clean(title))) {
      return { text: title + " is already in the trip. I didn’t add it twice." };
    }
    const action = await apply("add_idea", fields);
    return { text: "Add " + title + " to " + (resolved.date ?? "the backlog") + "?", action };
  });
}

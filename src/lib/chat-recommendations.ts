import { z } from "zod";
import { IDEA_CATEGORY_VALUES, type IdeaCreate, type ChatMessage } from "./contract";
import { isExcludedUrl, type XaiResult, type XaiFunctionTool } from "./xai";
import { clean } from "./chat-language";
import { ambiguousActivityTitle } from "./chat-intent";
import { answerText, invalidRecommendation, toolMarkup, withoutInlineCitations } from "./chat-stream";

export const placeKey = (s: string) =>
  clean(s)
    .replace(/\s*\([^)]*[ぁ-鿿][^)]*\)$/, "")
    .replace(/^mt\.? /, "mount ");

const line = (limit: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(limit)
    .refine((s) => !/[\p{Cc}\p{Cf}*<>[\]\x60]|https?:|www\./iu.test(s));
const publicLink = z
  .string()
  .max(500)
  .refine((value) => {
    if (!/^https:\/\/[^/?#@\s()\\]+(?:\/[^?#@\s()\\]*)?$/.test(value) || isExcludedUrl(value)) return false;
    const { hostname } = new URL(value);
    return hostname.includes(".") && !/^[\d.]+$|\.local$|\.localhost$/.test(hostname);
  });
const place = z.strictObject({
  title: line(150).refine((t) => !ambiguousActivityTitle(t)),
  category: z.enum(IDEA_CATEGORY_VALUES),
  area: line(80),
  reason: line(280),
  url: publicLink,
});
const response = z.strictObject({
  intro: line(350).optional(),
  suggestedDate: z.iso.date().optional().describe("Local YYYY-MM-DD only for a requested itinerary placement. Omit for ordinary recommendations or uncertainty."),
  places: z.array(place).min(1).max(5),
});

// IDs are the displayed positions within one private assistant message.
// Only these validated, visible fields can cross into the shared trip.
const item = place.omit({ reason: true }).extend({ area: line(80).optional(), id: z.number().int().min(1).max(5), url: publicLink.optional() });
export const savedOffer = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("places"), items: z.array(item).min(1).max(5),
    date: z.iso.date().nullable().optional(),
    confirmedIds: z.array(z.number().int().min(1).max(5)).max(5).optional(), consumed: z.boolean().optional() }),
  z.strictObject({
    kind: z.enum(["confirm", "date", "pick"]),
    sourceId: z.string().min(1),
    ids: z.array(z.number().int().min(1).max(5)).max(5),
    dates: z.array(z.iso.date()).max(5),
    destination: z.string().max(40).optional(),
    items: z.array(item).min(1).max(5).optional(),
    consumed: z.boolean().optional(),
  }),
]);
export type PrivateOffer = z.infer<typeof savedOffer>;

export function visiblePlaces(value: unknown): ChatMessage["placeReview"] {
  const parsed = savedOffer.safeParse(value);
  if (!parsed.success || parsed.data.consumed || !parsed.data.items) return;
  const { items } = parsed.data;
  const pick = parsed.data.kind === "pick" ? parsed.data : undefined;
  const date = parsed.data.kind === "places" ? parsed.data.date : pick?.dates.length === 1 ? pick.dates[0] : null;
  const needsDate = parsed.data.kind === "date" || (pick?.destination && pick.destination !== "backlog" && !date);
  if (items.some((item, i) => item.id !== i + 1) || new Set(items.map(i => placeKey(i.title))).size !== items.length) return;
  const selected = parsed.data.kind === "places" ? items.map(item => item.id) : parsed.data.ids;
  return { items, selected, date: date ?? null, ...(needsDate && { needsDate: true }) };
}

export const recommendationTool: XaiFunctionTool = {
  type: "function",
  name: "recommend_places",
  description:
    "Present 1–5 researched places without saving. Give each a brief reason and a public HTTPS source without tracking or query parameters. Optional intro for timing or context. No Markdown or instructions. Return this call only.",
  parameters: z.toJSONSchema(response, { target: "draft-7" }),
};

// Hosted search sometimes prints a pseudo-XML call instead of making one.
// Its places attribute can contain *unescaped* JSON quotes. Only decode a
// complete recommendation. Never dispatch arbitrary tools from message text.
function taggedPlaces(body: string) {
  if (body.length > 24000 || !/^<grok\s+[^<>]*\/\s*>$/i.test(body)) return;
  let rest = body.slice(5, body.lastIndexOf("/")).trim();
  const fields = new Map<string, string>();
  while (rest) {
    const attr = /^(type|intro|places|suggestedDate)\s*=\s*(["'])([\s\S]*?)\2(?=\s+[\w-]+\s*=|$)/.exec(rest);
    if (!attr || fields.has(attr[1])) return;
    const [, name, quote, raw] = attr;
    let value = raw;
    if (quote === '"' && raw.includes('\\"')) {
      try { value = JSON.parse('"' + raw + '"'); } catch { /* unescaped JSON with quoted venue names */ }
    }
    fields.set(name, value.replaceAll("&quot;", '"').replaceAll("&#34;", '"')
      .replaceAll("&apos;", "'").replaceAll("&amp;", "&"));
    rest = rest.slice(attr[0].length).trimStart();
  }
  if (fields.get("type") !== "recommend_places" || !fields.has("places")) return;
  try {
    return JSON.stringify({ intro: fields.get("intro"), suggestedDate: fields.get("suggestedDate"),
      places: JSON.parse(fields.get("places")!) });
  } catch { return; }
}

export function placePayload(text: string) {
  const body = text.trim().replace(/^```(?:json|xml)?\s*([\s\S]*?)\s*```$/i, "$1");
  if (/^\{\s*"(?:intro|places|suggestedDate)"\s*:/.test(body) && /"places"\s*:/.test(body)) return body;
  return taggedPlaces(body);
}

// Reconstruct old cards from the stored assistant message on read. Only
// links in its original Sources appendix may cross into the shared trip.
export function readRecommendation(text: string): { text: string; offer?: PrivateOffer } {
  if (toolMarkup.test(text)) text = withoutInlineCitations(text) || invalidRecommendation;
  if (!toolMarkup.test(text) && !/^\s*(?:\{|```)/.test(text)) return { text };
  const [raw, sources, extra] = text.split("\n\n**Sources**\n");
  const args = placePayload(raw);
  if (!args) return { text: toolMarkup.test(text) ? invalidRecommendation : text };
  const links = sources?.split("\n") ?? [];
  if (extra !== undefined || !links.every(line => /^- https?:\/\/\S+$/.test(line))) return { text: invalidRecommendation };
  const reply = recommendationReply(args, new Set(links.map(line => line.slice(2))), false);
  if (!reply) return { text: invalidRecommendation };
  const safe = answerText({ text: reply.text, citations: [], output: [], toolCalls: [], searched: false }, [], false, "");
  return safe === reply.text ? reply : { text: safe };
}

export function recommendationReply(args: string, citations: Set<string>, searched: boolean,
  acceptDate?: (date: string, items: IdeaCreate[]) => boolean) {
  let value: unknown;
  try {
    value = JSON.parse(args);
  } catch {
    return;
  }
  const parsed = response.safeParse(value);
  if (!parsed.success) return;
  const { intro, places } = parsed.data;
  if (new Set(places.map((p) => placeKey(p.title))).size !== places.length) return;
  // A search can yield a useful private link without an annotation. Only
  // corroborated URLs may be copied into a shared itinerary or counted.
  const items = places.map(({ title, category, area, url }, i) => ({
    id: i + 1,
    title,
    category,
    area,
    ...(citations.has(url) && { url }),
  }));
  const lines = places.map(({ title, category, area, url, reason }, i) => {
    const link =
      searched || citations.has(url) ? " [" + new URL(url).hostname.replace(/^www\./, "") + "](" + url + ")" : "";
    return i + 1 + ". **" + title + "** · " + category + " · " + area + "\n" + reason + link;
  });
  const proposed = parsed.data.suggestedDate;
  const date = proposed && acceptDate?.(proposed, items) ? proposed : undefined;
  const target = date ? "on " + date : "to the backlog";
  const question = (items.length === 1 ? "Add it " : "Add these ") + target + "?";
  const offer: PrivateOffer = { kind: "places", items, ...(date && { date }) };
  return { text: [proposed && !date ? undefined : intro, ...lines, question].filter(Boolean).join("\n\n"), offer };
}

export function offeredIdeas(offer: Extract<PrivateOffer, { kind: "places" }>): IdeaCreate[] {
  return offer.items.map(({ title, category, area, url }) => ({ title, category, area, url }));
}

// A single lookup has two independent results. Keep the answer even if
// there is no verified operating venue suitable for a shared trip.
const nearestResponse = z.strictObject({
  answer: z.string(),
  place: z.strictObject({ title: z.string(), area: z.string(), category: z.enum(IDEA_CATEGORY_VALUES) }).nullable(),
});
export const nearestFormat = { name: "nearest_place", schema: z.toJSONSchema(nearestResponse, { target: "draft-7" }) };

export function nearestReply(result: XaiResult, question: string): {text: string; offer?: PrivateOffer} | undefined {
  if (result.toolCalls.length) return;
  let value: unknown;
  try { value = JSON.parse(result.text); } catch { return; }
  const parsed = z.object({ answer: z.string().trim().min(1).max(1200), place: z.unknown().optional() }).safeParse(value);
  if (!parsed.success || /[<>{}]|https?:|\]\(/i.test(parsed.data.answer)) return;
  const answer = parsed.data.answer;
  // The model can ask which hotel before it searches. Never offer an
  // unresearched branch just because it came back in the right format.
  if (!result.searched && !result.citations.length &&
      (parsed.data.place !== null || !answer.endsWith("?"))) return;
  const guarded = answerText({ ...result, text: answer, citations: [] }, [], false, question);
  if (guarded !== answer) return { text: guarded };
  const text = answerText({ ...result, text: answer, citations: result.citations.slice(0, 2) }, [], false, question);
  const choice = nearestResponse.shape.place.safeParse(parsed.data.place);
  if (!choice.success || !choice.data || !answer.includes(choice.data.title)) return { text };
  const validated = item.safeParse({ ...choice.data, id: 1 });
  if (!validated.success) return { text };
  return { text, offer: { kind: "places", items: [validated.data] } };
}

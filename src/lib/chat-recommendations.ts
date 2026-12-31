import { z } from "zod";
import { IDEA_CATEGORY_VALUES, type IdeaCreate } from "./contract";
import { isExcludedUrl, type XaiFunctionTool } from "./xai";
import { clean } from "./chat-language";
import { ambiguousActivityTitle } from "./chat-intent";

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
  places: z.array(place).min(1).max(5),
});

// IDs are the displayed positions within one private assistant message.
// Only these validated, visible fields can cross into the shared trip.
const item = place.omit({ reason: true }).extend({ id: z.number().int().min(1).max(5), url: publicLink.optional() });
export const savedOffer = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("places"), items: z.array(item).min(1).max(5) }),
  z.strictObject({
    kind: z.enum(["confirm", "date", "pick"]),
    sourceId: z.string().min(1),
    ids: z.array(z.number().int().min(1).max(5)).max(5),
    dates: z.array(z.iso.date()).max(5),
    destination: z.string().max(40).optional(),
  }),
]);
export type PrivateOffer = z.infer<typeof savedOffer>;

export const recommendationTool: XaiFunctionTool = {
  type: "function",
  name: "recommend_places",
  description:
    "Present 1–5 researched places without saving. Give each a brief reason and a public HTTPS source without tracking or query parameters. Optional intro for timing or context. No Markdown or instructions. Return this call only.",
  parameters: z.toJSONSchema(response, { target: "draft-7" }),
};

export function recommendationReply(args: string, citations: Set<string>, searched: boolean) {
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
  const question = items.length === 1 ? "Want me to add it to the backlog?" : "Which should I add to the backlog?";
  const offer: PrivateOffer = { kind: "places", items };
  return { text: [intro, ...lines, question].filter(Boolean).join("\n\n"), offer };
}

export function offeredIdeas(offer: Extract<PrivateOffer, { kind: "places" }>): IdeaCreate[] {
  return offer.items.map(({ title, category, area, url }) => ({ title, category, area, url }));
}

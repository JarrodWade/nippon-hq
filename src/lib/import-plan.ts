import { z } from "zod";
import { findCity, mentionedCity } from "./city-match";
import { ideaCategorySchema, type City, type ImportItem, type Member } from "./contract";
import { assignedNames, formatTravelers } from "./flight-people";
import { normalizeImportDate, parseNoteDate } from "./dates";
import { LLM_LIMIT_MESSAGE, reserveLlmCall } from "./llm-budget";
import { listCities } from "./plan";
import { listMembers, llmConfigured } from "./store";
import { prepareImportText } from "./whatsapp-export";
import { xaiRespond } from "./xai";

const itemSchema = z.object({
  kind: z.enum(["hotel", "idea", "flight"]),
  title: z.string(),
  city: z.string().nullable(),
  notes: z.string(),
  url: z.string().nullable(),
  checkIn: z.string().nullable(),
  checkOut: z.string().nullable(),
  category: ideaCategorySchema.nullable(),
  area: z.string().nullable(),
  airline: z.string().nullable(),
  flightNumber: z.string().nullable(),
  fromPlace: z.string().nullable(),
  toPlace: z.string().nullable(),
  departAt: z.string().nullable(),
  arriveAt: z.string().nullable(),
  confirmation: z.string().nullable(),
  travelers: z.string().nullable(),
});

const resultSchema = z.object({ items: z.array(itemSchema).max(20) });

function blankItem(partial: Partial<ImportItem> & Pick<ImportItem, "kind" | "title">): ImportItem {
  return {
    city: null,
    notes: "",
    url: null,
    checkIn: null,
    checkOut: null,
    category: null,
    area: null,
    airline: null,
    flightNumber: null,
    fromPlace: null,
    toPlace: null,
    departAt: null,
    arriveAt: null,
    confirmation: null,
    travelers: null,
    ...partial,
  };
}

function demoImport(text: string, cities: City[]): ImportItem[] {
  const items: ImportItem[] = [];
  const hotel = text.match(/(?:hotel|stay|inn)\s*[:\-]?\s*([^\n]+)/i);
  if (hotel?.[1]) {
    const title = hotel[1]
      .trim()
      .replace(/,?\s*check-?in\b.*$/i, "")
      .replace(/,?\s*check-?out\b.*$/i, "")
      .replace(/[,\s]+$/, "")
      .slice(0, 160) || hotel[1].trim().slice(0, 160);
    const dates = [...text.matchAll(/\b(20\d{2}-\d{2}-\d{2})\b/g)].map((match) => match[1]!);
    items.push(
      blankItem({
        kind: "hotel",
        title,
        city: mentionedCity(cities, `${title} ${text}`)?.name ?? cities[0]?.name ?? null,
        checkIn: dates[0] ?? parseNoteDate(text),
        checkOut: dates[1] ?? null,
      }),
    );
  }
  const flight = text.match(/\b([A-Za-z]{2})\s?(\d{1,4})\b.*?\b([A-Za-z]{3})\b.*?\b([A-Za-z]{3})\b/);
  if (flight) {
    items.push(
      blankItem({
        kind: "flight",
        title: `${flight[1]!.toUpperCase()}${flight[2]}`,
        airline: flight[1]!.toUpperCase(),
        flightNumber: flight[2] ?? null,
        fromPlace: flight[3]!.toUpperCase(),
        toPlace: flight[4]!.toUpperCase(),
      }),
    );
  }
  if (items.length === 0 && text.trim()) {
    items.push(
      blankItem({
        kind: "idea",
        title: text.trim().split("\n")[0]!.slice(0, 200),
        city: mentionedCity(cities, text)?.name ?? cities[0]?.name ?? null,
        category: "activity",
        notes: text.trim().slice(0, 4000),
      }),
    );
  }
  return items;
}

export async function previewImport(input: {
  text: string;
  imageDataUrl?: string | null;
  imageDataUrls?: string[];
  sessionHash: string;
  filename?: string;
}): Promise<{ items: ImportItem[]; demo: boolean; whatsapp: boolean; truncated: boolean }> {
  const cities = await listCities();
  const members = await listMembers();
  const imageDataUrls = [...(input.imageDataUrls ?? []), ...(input.imageDataUrl ? [input.imageDataUrl] : [])];
  const prepared = input.text.trim() || input.filename ? prepareImportText(input.text, input.filename ?? "") : { text: "", whatsapp: false, truncated: false };
  if (!llmConfigured()) {
    if (!prepared.text && imageDataUrls.length > 0) {
      throw Object.assign(new Error("Paste the confirmation text for now. Screenshot reading needs the trip assistant."), { status: 400 });
    }
    return {
      items: demoImport(prepared.text, cities).map((item) => placeItem(item, cities, members)),
      demo: true,
      whatsapp: prepared.whatsapp,
      truncated: prepared.truncated,
    };
  }
  if (!(await reserveLlmCall(input.sessionHash))) {
    throw Object.assign(new Error(LLM_LIMIT_MESSAGE), { status: 429 });
  }
  const cityNames = cities.map((city) => city.name).join(", ") || "none yet";
  const memberNames = members.map((member) => member.name).join(", ") || "none yet";
  const content: ({ type: "input_text"; text: string } | { type: "input_image"; image_url: string; detail: "high" })[] = [
    {
      type: "input_text",
      text: [
        "Extract trip items from this booking text, screenshot, or group chat notes.",
        "Return hotels, flights, and places or activities.",
        `Cities already on the trip: ${cityNames}. Use one of those names when it fits.`,
        `People on the trip: ${memberNames}. For flight travelers, use those first names.`,
        "Airline tickets often write one passenger as LAST/FIRST, such as WADE/JARROD. That is one person, not a separate traveler named Wade.",
        "Chat lines may start with a sender name. Ignore greetings and jokes. Keep hotels, flights, reservations, and places the group wants to visit.",
        "Use null for unknown fields. Do not invent confirmation numbers or prices.",
        prepared.text ? `Text:\n${prepared.text}` : "No pasted text.",
        imageDataUrls.length > 1 ? `There are ${imageDataUrls.length} photos. Read every photo.` : "",
      ].join(" "),
    },
  ];
  for (const imageDataUrl of imageDataUrls) {
    content.push({ type: "input_image", image_url: imageDataUrl, detail: "high" });
  }
  const result = await xaiRespond({
    input: [{ role: "user", content }],
    tools: [],
    format: {
      name: "trip_import",
      schema: {
        type: "object",
        additionalProperties: false,
        required: ["items"],
        properties: {
          items: {
            type: "array",
            items: {
              type: "object",
              additionalProperties: false,
              required: [
                "kind",
                "title",
                "city",
                "notes",
                "url",
                "checkIn",
                "checkOut",
                "category",
                "area",
                "airline",
                "flightNumber",
                "fromPlace",
                "toPlace",
                "departAt",
                "arriveAt",
                "confirmation",
                "travelers",
              ],
              properties: {
                kind: { type: "string", enum: ["hotel", "idea", "flight"] },
                title: { type: "string" },
                city: { type: ["string", "null"] },
                notes: { type: "string" },
                url: { type: ["string", "null"] },
                checkIn: { type: ["string", "null"] },
                checkOut: { type: ["string", "null"] },
                category: { type: ["string", "null"], enum: ["food", "coffee", "sight", "activity", "travel", "reminder", null] },
                area: { type: ["string", "null"] },
                airline: { type: ["string", "null"] },
                flightNumber: { type: ["string", "null"] },
                fromPlace: { type: ["string", "null"] },
                toPlace: { type: ["string", "null"] },
                departAt: { type: ["string", "null"] },
                arriveAt: { type: ["string", "null"] },
                confirmation: { type: ["string", "null"] },
                travelers: { type: ["string", "null"] },
              },
            },
          },
        },
      },
    },
  });
  const parsed = resultSchema.safeParse(JSON.parse(result.text || "{\"items\":[]}"));
  if (!parsed.success) throw Object.assign(new Error("Could not read that import"), { status: 502 });
  return {
    items: parsed.data.items.map((item) => placeItem(item, cities, members)),
    demo: false,
    whatsapp: prepared.whatsapp,
    truncated: prepared.truncated,
  };
}

function placeItem(item: ImportItem, cities: City[], members: Member[]): ImportItem {
  const dated = {
    ...item,
    checkIn: normalizeImportDate(item.checkIn),
    checkOut: normalizeImportDate(item.checkOut),
  };
  if (dated.kind === "flight") {
    const matched = assignedNames(dated.travelers ?? "", members);
    return matched.length > 0 ? { ...dated, travelers: formatTravelers(matched) } : dated;
  }
  if (dated.city && findCity(cities, dated.city)) return dated;
  const hit = mentionedCity(cities, `${dated.title} ${dated.notes} ${dated.area ?? ""} ${dated.city ?? ""}`);
  return hit ? { ...dated, city: hit.name } : dated;
}

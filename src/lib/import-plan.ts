import { z } from "zod";
import { cityLabel, findCity, mentionedCity } from "./city-match";
import { ideaCategorySchema, type City, type ImportItem, type Member } from "./contract";
import { assignedNames, formatTravelers } from "./flight-people";
import {
  normalizeImportDate,
  parseLabeledStayDates,
  parseNoteDate,
  tripDateContext,
  type ImportDateContext,
} from "./dates";
import { LLM_LIMIT_MESSAGE, reserveLlmCall } from "./llm-budget";
import { getTrip, listCities } from "./plan";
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

const GENERIC_STAY_TITLE = /^(details|reservation|upcoming stay details|your reservation)$/i;
const SKIP_STAY_LINE =
  /^(upcoming stay details|your reservation|manage|dining options|view all|confirmation\s*#?.*|check[\s-]*in\b.*|check[\s-]*out\b.*|\d+\s+nights?\b.*|world of hyatt.*|\d+\s+king bed)$/i;

function hotelTitleFromText(text: string): string | null {
  const labeled = text.match(/(?:hotel|stay|inn)\s*[:\-]?\s*([^\n]+)/i);
  if (labeled?.[1]) {
    const title = labeled[1]
      .trim()
      .replace(/,?\s*check-?in\b.*$/i, "")
      .replace(/,?\s*check-?out\b.*$/i, "")
      .replace(/[,\s]+$/, "")
      .slice(0, 160);
    if (title && !GENERIC_STAY_TITLE.test(title)) return title;
  }
  const lines = text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const nameLines: string[] = [];
  for (const line of lines) {
    if (/^check[\s-]*in\b/i.test(line) || /^check[\s-]*out\b/i.test(line)) break;
    if (SKIP_STAY_LINE.test(line) || GENERIC_STAY_TITLE.test(line)) continue;
    if (/confirmation/i.test(line) || /^\+?\d[\d\s().-]{6,}$/.test(line)) continue;
    if (nameLines.length > 0 && (/,/.test(line) || /\d{3,}/.test(line) || /minato-ku|tokyo \d/i.test(line))) break;
    if (line.length < 3 || line.length > 80) continue;
    if (nameLines.length === 0 && (/,/.test(line) || /\d{5,}/.test(line))) continue;
    nameLines.push(line);
    if (nameLines.join(" ").length >= 80) break;
  }
  const title = nameLines.join(" ").slice(0, 160);
  return title || null;
}

function demoImport(text: string, cities: City[], dates: ImportDateContext): ImportItem[] {
  const items: ImportItem[] = [];
  const labeledStay = parseLabeledStayDates(text, dates);
  const hotelWord = /(?:hotel|stay|inn)\b/i.test(text);
  const title = hotelTitleFromText(text);
  if (title && (hotelWord || labeledStay.checkIn || labeledStay.checkOut)) {
    const isoDates = [...text.matchAll(/\b(20\d{2}-\d{2}-\d{2})\b/g)].map((match) => match[1]!);
    items.push(
      blankItem({
        kind: "hotel",
        title,
        city: (() => {
          const hit = mentionedCity(cities, `${title} ${text}`, {
            start: labeledStay.checkIn ?? isoDates[0] ?? parseNoteDate(text),
            end: labeledStay.checkOut ?? isoDates[1] ?? null,
          });
          return hit ? cityLabel(cities, hit) : (cities[0] ? cityLabel(cities, cities[0]) : null);
        })(),
        checkIn: labeledStay.checkIn ?? isoDates[0] ?? parseNoteDate(text),
        checkOut: labeledStay.checkOut ?? isoDates[1] ?? null,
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
        city: (() => {
          const hit = mentionedCity(cities, text);
          return hit ? cityLabel(cities, hit) : (cities[0] ? cityLabel(cities, cities[0]) : null);
        })(),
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
  userId?: string | null;
  filename?: string;
}): Promise<{ items: ImportItem[]; demo: boolean; whatsapp: boolean; truncated: boolean }> {
  const cities = await listCities();
  const members = await listMembers();
  const trip = await getTrip();
  const dates = tripDateContext({ cities, tripMonth: trip.month });
  const imageDataUrls = [...(input.imageDataUrls ?? []), ...(input.imageDataUrl ? [input.imageDataUrl] : [])];
  const prepared = input.text.trim() || input.filename ? prepareImportText(input.text, input.filename ?? "") : { text: "", whatsapp: false, truncated: false };
  if (!llmConfigured()) {
    if (!prepared.text && imageDataUrls.length > 0) {
      throw Object.assign(new Error("Paste the confirmation text for now. Screenshot reading needs the trip assistant."), {
        status: 400,
      });
    }
    return {
      items: demoImport(prepared.text, cities, dates).map((item) => placeItem(item, cities, members, dates, prepared.text)),
      demo: true,
      whatsapp: prepared.whatsapp,
      truncated: prepared.truncated,
    };
  }
  if (!(await reserveLlmCall(input.sessionHash, input.userId))) {
    throw Object.assign(new Error(LLM_LIMIT_MESSAGE), { status: 429 });
  }
  const memberNames = members.map((member) => member.name).join(", ") || "none yet";
  const cityDates =
    cities
      .map((city) => {
        const span = [city.startDate, city.endDate].filter(Boolean).join(" to ");
        const label = cityLabel(cities, city);
        return span ? `${label} ${span}` : label;
      })
      .join(", ") || "none yet";
  const tripYearHint = dates.tripYear
    ? `Trip year: ${dates.tripYear}${dates.tripMonth ? `, trip month: ${dates.tripMonth}` : ""}.`
    : dates.tripMonth
      ? `Trip month: ${dates.tripMonth}.`
      : "";
  const content: ({ type: "input_text"; text: string } | { type: "input_image"; image_url: string; detail: "high" })[] = [
    {
      type: "input_text",
      text: [
        "Extract trip items from this booking text, screenshot, or group chat notes.",
        "Return hotels, flights, and places or activities.",
        `Cities already on the trip: ${cityDates}. Use one of those names when it fits. If the trip stops in a city twice, pick the stretch whose dates cover the booking, or write a label such as Tokyo (2).`,
        tripYearHint,
        `People on the trip: ${memberNames}. For flight travelers, use those first names.`,
        "Airline tickets often write one passenger as LAST/FIRST, such as WADE/JARROD. That is one person, not a separate traveler named Wade.",
        "Chat lines may start with a sender name. Ignore greetings and jokes. Keep hotels, flights, reservations, and places the group wants to visit.",
        "Hotel screenshots often put Check-in and Checkout on the left and the dates on the right, or put the date on the next line. Read both dates.",
        "Return checkIn and checkOut as YYYY-MM-DD. If a stay date has no year, use the trip year.",
        "Use null for unknown fields. Do not invent confirmation numbers or prices.",
        prepared.text ? `Text:\n${prepared.text}` : "No pasted text.",
        imageDataUrls.length > 1 ? `There are ${imageDataUrls.length} photos. Read every photo.` : "",
        "If a PDF or email is included, read the booking details from that text.",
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
    items: parsed.data.items.map((item) => placeItem(item, cities, members, dates, prepared.text)),
    demo: false,
    whatsapp: prepared.whatsapp,
    truncated: prepared.truncated,
  };
}

function placeItem(
  item: ImportItem,
  cities: City[],
  members: Member[],
  dates: ImportDateContext,
  sourceText: string,
): ImportItem {
  const labeled = item.kind === "hotel" ? parseLabeledStayDates(sourceText, dates) : { checkIn: null, checkOut: null };
  const dated = {
    ...item,
    checkIn: normalizeImportDate(item.checkIn, dates) ?? labeled.checkIn,
    checkOut: normalizeImportDate(item.checkOut, dates) ?? labeled.checkOut,
  };
  if (dated.kind === "flight") {
    const matched = assignedNames(dated.travelers ?? "", members);
    return matched.length > 0 ? { ...dated, travelers: formatTravelers(matched) } : dated;
  }
  const when = { start: dated.checkIn, end: dated.checkOut };
  if (dated.city) {
    const found = findCity(cities, dated.city, when);
    if (found) return { ...dated, city: cityLabel(cities, found) };
  }
  const hit = mentionedCity(cities, `${dated.title} ${dated.notes} ${dated.area ?? ""} ${dated.city ?? ""}`, when);
  return hit ? { ...dated, city: cityLabel(cities, hit) } : dated;
}

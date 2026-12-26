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
import { BOOKING_TEXT_MAX, prepareBookingDocumentText } from "./document-text";
import { inferDestinationCityName } from "./document-extract";
import { LLM_LIMIT_MESSAGE, reserveLlmCall } from "./llm-budget";
import { getTrip, listCities } from "./plan";
import { listMembers, llmConfigured } from "./store";
import {
  hasExplicitRailSignal,
  looksLikeEventTicket,
  looksLikeTrainTicket,
  parseTrainTicket,
  trainDateFromWhen,
  trainTimeFromWhen,
} from "./train-import";
import { overnightArriveDate } from "./train-display";
import { looksLikeWhatsAppExport, prepareImportText } from "./whatsapp-export";
import { xaiRespond } from "./xai";

const itemSchema = z.object({
  kind: z.enum(["hotel", "idea", "flight", "train"]),
  title: z.string(),
  city: z.string().nullable(),
  notes: z.string(),
  url: z.string().nullable(),
  checkIn: z.string().nullable(),
  checkOut: z.string().nullable(),
  checkInTime: z.string().nullable().optional().default(null),
  checkOutTime: z.string().nullable().optional().default(null),
  startTime: z.string().nullable().optional().default(null),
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
  seat: z.string().nullable().optional().default(null),
  trainName: z.string().nullable().optional().default(null),
  trainNumber: z.string().nullable().optional().default(null),
  car: z.string().nullable().optional().default(null),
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
    seat: null,
    trainName: null,
    trainNumber: null,
    car: null,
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
  const hotelTitle = hotelTitleFromText(text);
  const flightMatch = text.match(/\b([A-Za-z]{2})\s?(\d{1,4})\b.*?\b([A-Za-z]{3})\b.*?\b([A-Za-z]{3})\b/);
  const hasHotelBooking = Boolean(hotelTitle && (hotelWord || labeledStay.checkIn || labeledStay.checkOut));
  const isEventTicket = looksLikeEventTicket(text) && !hasExplicitRailSignal(text);
  // Dedicated concert notices stay events. Mixed chats that also book a hotel or flight
  // must keep those items, even if a line mentions TeamLab or another venue.
  if (isEventTicket && !hasHotelBooking && !flightMatch && !labeledStay.checkIn && !labeledStay.checkOut) {
    const jpDateMatch = text.match(/(20\d{2})年\s*(\d{1,2})月\s*(\d{1,2})日/);
    const jpDate = jpDateMatch
      ? `${jpDateMatch[1]}-${jpDateMatch[2]!.padStart(2, "0")}-${jpDateMatch[3]!.padStart(2, "0")}`
      : null;
    const titleMatch =
      text.match(/(?:公演名|artist|event|show)\s*[:：]\s*([^\n]+)/i) ??
      text.match(/\b(ASIAN KUNG-FU GENERATION[^\n]*)/i);
    const venueMatch =
      text.match(/(?:会場名?|venue)\s*[:：]\s*([^\n]+)/i) ??
      text.match(/\b(Kanamoto Hall|Nippon Budokan|Tokyo Dome|Sapporo Dome|Zepp \w+|カナモトホール)\b/i);
    const startMatch =
      text.match(/(?:開演|start)\s*[:：]?\s*(\d{1,2}:\d{2})/i) ??
      text.match(/(\d{1,2}:\d{2})\s*(?:START|開演)/i);
    const title = (titleMatch?.[1]?.trim() || text.trim().split("\n")[0] || "Event").slice(0, 200);
    const area = venueMatch?.[1]?.trim().slice(0, 120) ?? null;
    const eventDate = jpDate ?? normalizeImportDate(text, dates) ?? parseNoteDate(text);
    items.push(
      blankItem({
        kind: "idea",
        title,
        city: (() => {
          const hit = mentionedCity(cities, `${title} ${area ?? ""} ${text}`, { start: eventDate, end: null });
          return hit ? cityLabel(cities, hit) : inferDestinationCityName(`${title} ${area ?? ""} ${text}`);
        })(),
        category: "events",
        checkIn: eventDate,
        startTime: startMatch?.[1] ?? null,
        area,
        notes: text.trim().slice(0, 4000),
      }),
    );
    return items;
  }
  const title = hotelTitle;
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
          if (hit) return cityLabel(cities, hit);
          const unscheduledHit = mentionedCity(cities, `${title} ${text}`);
          return unscheduledHit?.name ?? inferDestinationCityName(`${title} ${text}`);
        })(),
        checkIn: labeledStay.checkIn ?? isoDates[0] ?? parseNoteDate(text),
        checkOut: labeledStay.checkOut ?? isoDates[1] ?? null,
      }),
    );
  }
  const train = items.length === 0 ? parseTrainTicket(text, dates) : null;
  if (train) items.push(train);
  if (flightMatch) {
    items.push(
      blankItem({
        kind: "flight",
        title: `${flightMatch[1]!.toUpperCase()}${flightMatch[2]}`,
        airline: flightMatch[1]!.toUpperCase(),
        flightNumber: flightMatch[2] ?? null,
        fromPlace: flightMatch[3]!.toUpperCase(),
        toPlace: flightMatch[4]!.toUpperCase(),
      }),
    );
  }
  if (items.length === 0 && text.trim()) {
    items.push(
      blankItem({
        kind: "idea",
        checkIn: parseNoteDate(text),
        title: text.trim().split("\n")[0]!.slice(0, 200),
        city: (() => {
          const hit = mentionedCity(cities, text);
          return hit ? cityLabel(cities, hit) : null;
        })(),
        category: "events",
        notes: text.trim().slice(0, 4000),
      }),
    );
  }
  return items;
}

export async function previewImport(input: {
  observeOriginal?: (items: ImportItem[], preparedText: string) => void;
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
  const dates = tripDateContext({
    cities,
    tripMonth: trip.month,
    tripStartDate: trip.startDate,
    tripEndDate: trip.endDate,
  });
  const imageDataUrls = [...(input.imageDataUrls ?? []), ...(input.imageDataUrl ? [input.imageDataUrl] : [])];
  const rawInput = input.text.trim();
  const isWhatsApp = Boolean((rawInput || input.filename) && looksLikeWhatsAppExport(input.text, input.filename ?? ""));
  const prepared = isWhatsApp
    ? prepareImportText(input.text, input.filename ?? "")
    : rawInput
      ? (() => {
          const booking = prepareBookingDocumentText(input.text, BOOKING_TEXT_MAX);
          return { text: booking.text, whatsapp: false, truncated: booking.truncated };
        })()
      : { text: "", whatsapp: false, truncated: false };
  if (!llmConfigured()) {
    if (!prepared.text && imageDataUrls.length > 0) {
      throw Object.assign(new Error("Paste the confirmation text for now. Screenshot reading needs the trip assistant."), {
        status: 400,
      });
    }
    const original = demoImport(prepared.text, cities, dates);
    input.observeOriginal?.(original, prepared.text);
    return {
      items: original.map((item) => placeItem(item, cities, members, dates, prepared.text)),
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
        "Return hotels, flights, trains, and places or activities.",
        `Cities already on the trip: ${cityDates}. Use one of those names when it fits. Keep a clearly named new city even if it is not listed. For dated activities put the activity date in checkIn. If the trip stops in a city twice, pick the stretch whose dates cover the booking, or write a label such as Tokyo (2).`,
        trip.startDate ? `Trip dates: ${trip.startDate} through ${trip.endDate}. Infer missing years within this range.` : tripYearHint,
        `People on the trip: ${memberNames}. For flight travelers, use those first names.`,
        "Airline tickets often write one passenger as LAST/FIRST, such as WADE/JARROD. That is one person, not a separate traveler named Wade.",
        "Chat lines may start with a sender name. Ignore greetings and jokes. Keep hotels, flights, trains, reservations, and places the group wants to visit.",
        "Emit every flight segment as its own item. Never collapse connecting flights (e.g., PHX→LAX and LAX→NRT must remain two separate flight items).",
        "Hotel screenshots often put Check-in and Checkout on the left and the dates on the right, or put the date on the next line. Read both dates. Include checkInTime/checkOutTime (HH:MM) when stated.",
        "For concerts, shows, museum tickets, or Japanese ticket notices (e.g., Lawson Ticket / ローチケ / ローソンチケット, イープラス, チケットぴあ, 公演, 会場, 開場/開演, 座席), ALWAYS emit kind idea with category events — NEVER kind train, even when the notice includes seat numbers, times, or Japanese city names like Tokyo/Sapporo/Shinagawa in venue or company addresses. Put the event date in checkIn, startTime (HH:MM) if stated, venue in area, and reservation details in notes.",
        "Return checkIn and checkOut as YYYY-MM-DD. If a stay date has no year, use the trip dates.",
        "A booked train or Shinkansen is kind train, not a flight and not a travel idea. Smart EX, EX App, and JR East Eki-net confirmations are trains. Never invent a train that was not booked.",
        "For a train, put the origin station in fromPlace and the destination station in toPlace. Keep station names such as Hakata, Shin-Osaka, Odawara, or Kyoto. Do not convert them to airport codes.",
        "Train departAt and arriveAt use YYYY-MM-DDTHH:MM:00 in Japan time. Put the seat in seat, the car in car, and the train name and number such as Nozomi 23.",
        "Airport codes such as HND or NRT mean a flight. Station pairs such as Hakata to Shin-Osaka mean a train.",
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
                "checkInTime",
                "checkOutTime",
                "startTime",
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
                "seat",
                "trainName",
                "trainNumber",
                "car",
              ],
              properties: {
                kind: { type: "string", enum: ["hotel", "idea", "flight", "train"] },
                title: { type: "string" },
                city: { type: ["string", "null"] },
                notes: { type: "string" },
                url: { type: ["string", "null"] },
                checkIn: { type: ["string", "null"] },
                checkOut: { type: ["string", "null"] },
                checkInTime: { type: ["string", "null"] },
                checkOutTime: { type: ["string", "null"] },
                startTime: { type: ["string", "null"] },
                category: { type: ["string", "null"], enum: ["food", "coffee", "sites", "events", "travel", null] },
                area: { type: ["string", "null"] },
                airline: { type: ["string", "null"] },
                flightNumber: { type: ["string", "null"] },
                fromPlace: { type: ["string", "null"] },
                toPlace: { type: ["string", "null"] },
                departAt: { type: ["string", "null"] },
                arriveAt: { type: ["string", "null"] },
                confirmation: { type: ["string", "null"] },
                travelers: { type: ["string", "null"] },
                seat: { type: ["string", "null"] },
                trainName: { type: ["string", "null"] },
                trainNumber: { type: ["string", "null"] },
                car: { type: ["string", "null"] },
              },
            },
          },
        },
      },
    },
  });
  const parsed = resultSchema.safeParse(JSON.parse(result.text || "{\"items\":[]}"));
  if (!parsed.success) throw Object.assign(new Error("Could not read that import"), { status: 502 });
  input.observeOriginal?.(parsed.data.items, prepared.text);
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
  const asTrain = classifyTrain(dated, sourceText, dates);
  if (asTrain.kind === "flight") {
    const matched = assignedNames(asTrain.travelers ?? "", members);
    return matched.length > 0 ? { ...asTrain, travelers: formatTravelers(matched) } : asTrain;
  }
  if (asTrain.kind === "train") return normalizeTrainItem(asTrain, dates);

  const when = { start: dated.checkIn, end: dated.checkOut };
  if (dated.city) {
    const found = findCity(cities, dated.city, when);
    return found ? { ...dated, city: cityLabel(cities, found) } : dated;
  }
  const hit = mentionedCity(cities, `${dated.title} ${dated.notes} ${dated.area ?? ""} ${dated.city ?? ""}`, when);
  if (hit) return { ...dated, city: cityLabel(cities, hit) };
  const byName = mentionedCity(cities, `${dated.title} ${dated.notes} ${dated.area ?? ""} ${sourceText}`);
  const inferred = byName?.name ?? inferDestinationCityName(`${dated.title} ${dated.notes} ${dated.area ?? ""} ${sourceText}`);
  return inferred ? { ...dated, city: inferred } : dated;
}

function classifyTrain(item: ImportItem, sourceText: string, dates: ImportDateContext): ImportItem {
  const combinedText = `${item.title}\n${item.notes}\n${sourceText}`;
  const pureEventDoc = looksLikeEventTicket(combinedText) && !hasExplicitRailSignal(combinedText);
  if (item.kind === "train") {
    if (pureEventDoc) {
      return {
        ...item,
        kind: "idea",
        category: "events",
        checkIn: item.checkIn ?? trainDateFromWhen(item.departAt, dates),
        startTime: item.startTime ?? trainTimeFromWhen(item.departAt),
        fromPlace: null,
        toPlace: null,
        departAt: null,
        arriveAt: null,
        trainName: null,
        trainNumber: null,
        car: null,
      };
    }
    return item;
  }
  if (item.kind === "idea" && item.category === "events") return item;
  if (pureEventDoc) return item;
  const parsed = parseTrainTicket(combinedText, dates);
  const stationPair = Boolean(item.fromPlace && item.toPlace && looksLikeTrainTicket(`${item.fromPlace} ${item.toPlace} ${sourceText}`));
  if (item.kind === "flight" && (parsed || stationPair) && !/\b[A-Z]{3}\b/.test(`${item.fromPlace ?? ""} ${item.toPlace ?? ""}`)) {
    return {
      ...item,
      kind: "train",
      fromPlace: item.fromPlace || parsed?.fromPlace || null,
      toPlace: item.toPlace || parsed?.toPlace || null,
      seat: item.seat ?? parsed?.seat ?? null,
      trainName: item.trainName ?? parsed?.trainName ?? null,
      trainNumber: item.trainNumber ?? parsed?.trainNumber ?? item.flightNumber,
      car: item.car ?? parsed?.car ?? null,
    };
  }
  if (item.kind === "idea" && parsed) return { ...parsed, notes: item.notes || parsed.notes };
  return item;
}

function normalizeTrainItem(item: ImportItem, dates: ImportDateContext): ImportItem {
  const date = trainDateFromWhen(item.departAt, dates) ?? trainDateFromWhen(item.checkIn, dates);
  const parsedArrive = trainDateFromWhen(item.arriveAt, dates);
  const departTime = trainTimeFromWhen(item.departAt);
  const arriveTime = trainTimeFromWhen(item.arriveAt);
  const resolvedArrive = parsedArrive ?? overnightArriveDate(date, departTime, arriveTime) ?? date;
  return {
    ...item,
    kind: "train",
    fromPlace: item.fromPlace,
    toPlace: item.toPlace,
    departAt: date && departTime ? `${date}T${departTime}:00` : date,
    arriveAt: resolvedArrive && arriveTime ? `${resolvedArrive}T${arriveTime}:00` : resolvedArrive,
    title: item.title || [item.trainName, item.trainNumber].filter(Boolean).join(" ") || `${item.fromPlace ?? ""} to ${item.toPlace ?? ""}`.trim(),
  };
}

import { z } from "zod";
import { airportCity } from "./airports";
import { cityLabel, findCity, mentionedCity } from "./city-match";
import { ideaCategorySchema, type City, type ImportItem, type Member } from "./contract";
import { stripForwardedEmailHeaders } from "./email-text";
import { parseFlightPlace } from "./flight-display";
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
  findAirportCodes,
  hasExplicitRailSignal,
  isPlausibleTrainConfirmation,
  looksLikeEventTicket,
  looksLikeFlightConfirmation,
  looksLikeTrainTicket,
  normalizeCar,
  normalizeSeat,
  normalizeTrainNameAndNumber,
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

const KNOWN_AIRLINES: readonly [RegExp, string][] = [
  [/tigerair\s*taiwan|台灣虎航|台湾虎航|虎航/i, "Tigerair Taiwan"],
  [/eva\s*air|長榮航空|长荣航空/i, "EVA Air"],
  [/china\s*airlines|中華航空|中华航空/i, "China Airlines"],
  [/starlux|星宇航空/i, "STARLUX"],
  [/peach(?:\s+aviation)?|樂桃航空|乐桃航空|ピーチ/i, "Peach"],
  [/zipair/i, "ZIPAIR"],
  [/jetstar|捷星/i, "Jetstar"],
  [/scoot|酷航/i, "Scoot"],
  [/all\s+nippon|\bana\b|全日空/i, "ANA"],
  [/japan\s+airlines|\bjal\b|日本航空/i, "JAL"],
  [/cathay\s+pacific|國泰航空|国泰航空/i, "Cathay Pacific"],
  [/singapore\s+airlines|新加坡航空/i, "Singapore Airlines"],
  [/korean\s+air|大韓航空|大韩航空/i, "Korean Air"],
  [/asiana|韓亞航空|韩亚航空/i, "Asiana Airlines"],
  [/united\s+airlines/i, "United"],
  [/delta\s+air/i, "Delta"],
  [/american\s+airlines/i, "American Airlines"],
];

const FLIGHT_CODE_AFTER_LABEL =
  /(?:[Ff]light|FLIGHT|航班|班機|班机|フライト)\s*(?:[Nn]o\.?|[Nn]umber|#)?\s*[:：#]?\s*([A-Z]{2}|[A-Z]\d|\d[A-Z])\s*-?\s*(\d{1,4})\b/;
const KNOWN_CARRIER_CODE =
  /\b(IT|NH|JL|BR|CI|JX|MM|GK|ZG|TR|JQ|UA|DL|AA|AC|CX|SQ|KE|OZ|CA|MU|CZ|HX|UO|7C|LJ|TW|BX|BC|HD|7G|FW|NU)\s?-?(\d{1,4})\b/;
const DEPART_SECTION =
  /^(?:depart(?:ure)?(?:\s*\/\s*(?:出發|出发|出発))?|(?:出發|出发|出発)(?:\s*\/\s*depart(?:ure)?)?)(?:\s*[:：\-]\s*(.*))?$/i;
const ARRIVE_SECTION =
  /^(?:arriv(?:al|e)(?:\s*\/\s*(?:抵達|抵达|到着))?|(?:抵達|抵达|到着)(?:\s*\/\s*arriv(?:al|e)?)?)(?:\s*[:：\-]\s*(.*))?$/i;
const LEG_BOUNDARY =
  /^(?:departing|returning|outbound|inbound|manage\s+booking|detailed\s+information|important\s+information|price\s+summary|payment\s+details|flight\s*(?:number|no\.?))/i;

function flightPlaceLabel(code: string): string {
  const city = airportCity(code);
  return city ? `${code} ${city}` : code;
}

function extractFlightNumberFromBlock(block: string): { prefix: string | null; number: string | null } {
  const labeled = block.match(FLIGHT_CODE_AFTER_LABEL);
  if (labeled?.[1] && labeled?.[2]) {
    return { prefix: labeled[1].toUpperCase(), number: `${labeled[1].toUpperCase()}${labeled[2]}` };
  }
  const carrier = block.match(KNOWN_CARRIER_CODE);
  if (carrier?.[1] && carrier?.[2]) {
    return { prefix: carrier[1].toUpperCase(), number: `${carrier[1].toUpperCase()}${carrier[2]}` };
  }
  const bareAfterHeader = block.match(/(?:flight\s*(?:number|no\.?)|航班)\s*\n+\s*([A-Z]{2}|[A-Z]\d|\d[A-Z])\s*-?\s*(\d{1,4})\b/i);
  if (bareAfterHeader?.[1] && bareAfterHeader?.[2]) {
    const prefix = bareAfterHeader[1].toUpperCase();
    return { prefix, number: `${prefix}${bareAfterHeader[2]}` };
  }
  return { prefix: null, number: null };
}

function passengerFromEmail(text: string): string | null {
  const lines = text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  for (let i = 0; i < lines.length; i += 1) {
    const clean = lines[i]!.replace(/^\*+|\*+$/g, "").trim();
    const inline = clean.match(
      /^(?:passenger(?:\s+name)?|travell?er|旅客|乘客)(?:\s*\/\s*(?:passenger(?:\s+name)?|旅客|乘客))?\s*[:：]\s*(.+)$/i,
    );
    if (inline?.[1]) return inline[1].replace(/^\*+|\*+$/g, "").trim();
    if (/^(?:passenger(?:\s+name)?|旅客|乘客)$/i.test(clean) && lines[i + 1]) {
      return lines[i + 1]!.replace(/^\*+|\*+$/g, "").trim();
    }
  }
  return null;
}

function flightDateExcludingIssue(text: string, dates: ImportDateContext): string | null {
  const labeled = text.match(
    /^\s*(?:departure\s*date|flight\s*date|出發日期|出发日期|航班日期)(?:\s*\/\s*(?:departure\s*date|出發日期|出发日期))?\s*[:：\-]?\s*(.+)$/im,
  );
  if (labeled?.[1]) {
    const parsed = normalizeImportDate(labeled[1], dates);
    if (parsed) return parsed;
  }
  const filtered = text
    .split(/\r?\n/)
    .filter((line) => !/^\s*\*?(?:issue\s*date|issued|booking\s*date|開票日期|開立日期)/i.test(line))
    .join("\n");
  return normalizeImportDate(filtered, dates);
}

function parseFlightsFallback(text: string, dates: ImportDateContext): ImportItem[] {
  const cleaned = stripForwardedEmailHeaders(text);
  if (!cleaned) return [];

  const lines = cleaned.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const sharedAirline = KNOWN_AIRLINES.find(([re]) => re.test(cleaned))?.[1] ?? null;
  const confirmMatch = cleaned.match(
    /(?:booking\s*(?:ref(?:erence)?|code|no\.?|number)|confirmation\s*(?:code|no\.?|number|#)?|pnr|record\s*locator|訂位代號|訂位編號|預訂編號|预订编号|定位代號)\s*[:：#]?\s*([A-Z0-9]{5,10})\b/i,
  );
  const confirmation = confirmMatch?.[1]?.toUpperCase() ?? null;
  const travelers = passengerFromEmail(cleaned);
  const defaultDate = flightDateExcludingIssue(cleaned, dates);

  const legs: ImportItem[] = [];
  let lastEnd = 0;
  for (let i = 0; i < lines.length; i += 1) {
    if (!DEPART_SECTION.test(lines[i]!)) continue;
    let arrIdx = -1;
    for (let j = i + 1; j < Math.min(lines.length, i + 10); j += 1) {
      if (ARRIVE_SECTION.test(lines[j]!)) {
        arrIdx = j;
        break;
      }
      if (DEPART_SECTION.test(lines[j]!)) break;
    }
    if (arrIdx < 0) continue;

    let arrEnd = arrIdx + 1;
    while (arrEnd < Math.min(lines.length, arrIdx + 6)) {
      if (DEPART_SECTION.test(lines[arrEnd]!) || LEG_BOUNDARY.test(lines[arrEnd]!)) break;
      arrEnd += 1;
    }

    const depBlock = lines.slice(i, arrIdx).join("\n");
    const arrBlock = lines.slice(arrIdx, arrEnd).join("\n");
    const fromCode = findAirportCodes(depBlock)[0];
    const toCode = findAirportCodes(arrBlock)[0];
    if (!fromCode || !toCode || fromCode === toCode) continue;

    const lookbackStart = Math.max(lastEnd, i - 6);
    const headerBlock = lines.slice(lookbackStart, i).join("\n");
    const flightInfo = extractFlightNumberFromBlock(headerBlock);
    const airline = sharedAirline ?? flightInfo.prefix;
    const flightNumber = flightInfo.number;
    const departDate = normalizeImportDate(depBlock, dates) ?? defaultDate;
    const departTime = trainTimeFromWhen(depBlock);
    const arriveDate = normalizeImportDate(arrBlock, dates) ?? departDate;
    const arriveTime = trainTimeFromWhen(arrBlock);

    legs.push(
      blankItem({
        kind: "flight",
        title: flightNumber
          ? [airline && airline !== flightInfo.prefix ? airline : "", flightNumber].filter(Boolean).join(" ")
          : `${fromCode} to ${toCode}`,
        airline,
        flightNumber,
        fromPlace: flightPlaceLabel(fromCode),
        toPlace: flightPlaceLabel(toCode),
        departAt: departDate && departTime ? `${departDate}T${departTime}:00` : departDate,
        arriveAt: arriveDate && arriveTime ? `${arriveDate}T${arriveTime}:00` : null,
        confirmation,
        travelers,
      }),
    );
    lastEnd = arrEnd;
    i = arrEnd - 1;
  }
  if (legs.length > 0) return legs;

  const inline = cleaned.match(/\b([A-Z]{2})\s?(\d{1,4})\b(?![/-]).*?\b([A-Z]{3})\b.*?\b([A-Z]{3})\b/);
  if (inline) {
    return [
      blankItem({
        kind: "flight",
        title: `${inline[1]!.toUpperCase()}${inline[2]}`,
        airline: inline[1]!.toUpperCase(),
        flightNumber: inline[2] ?? null,
        fromPlace: inline[3]!.toUpperCase(),
        toPlace: inline[4]!.toUpperCase(),
      }),
    ];
  }
  if (!looksLikeFlightConfirmation(cleaned)) return [];
  const airports = findAirportCodes(cleaned);
  if (airports.length < 2) return [];

  const flightInfo = extractFlightNumberFromBlock(cleaned);
  const airlineName = sharedAirline ?? flightInfo.prefix;
  const flightNumber = flightInfo.number;
  const fromCode = airports[0]!;
  const toCode = airports[1]!;

  return [
    blankItem({
      kind: "flight",
      title: flightNumber
        ? [airlineName && airlineName !== flightInfo.prefix ? airlineName : "", flightNumber].filter(Boolean).join(" ")
        : `${fromCode} to ${toCode}`,
      airline: airlineName,
      flightNumber,
      fromPlace: flightPlaceLabel(fromCode),
      toPlace: flightPlaceLabel(toCode),
      departAt: defaultDate,
      arriveAt: null,
      confirmation,
      travelers,
    }),
  ];
}

function demoImport(text: string, cities: City[], dates: ImportDateContext): ImportItem[] {
  const items: ImportItem[] = [];
  const train = parseTrainTicket(text, dates);
  const flights = parseFlightsFallback(text, dates);
  const labeledStay = parseLabeledStayDates(text, dates);
  const hotelWord = train || flights.length > 0 ? /\b(?:hotel|inn|ryokan)\b/i.test(text) : /\b(?:hotel|stay|inn|ryokan)\b/i.test(text);
  const hotelTitle = hotelTitleFromText(text);
  const hasHotelBooking = Boolean(hotelTitle && (hotelWord || labeledStay.checkIn || labeledStay.checkOut));
  const isEventTicket = looksLikeEventTicket(text) && !hasExplicitRailSignal(text);
  // Dedicated concert notices stay events. Mixed chats that also book a hotel or flight
  // must keep those items, even if a line mentions TeamLab or another venue.
  if (isEventTicket && !hasHotelBooking && flights.length === 0 && !labeledStay.checkIn && !labeledStay.checkOut) {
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
  if (items.length === 0 && train) items.push(train);
  items.push(...flights);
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
        "Booking emails and screenshots may be in English, Japanese, or Traditional/Simplified Chinese (Mandarin), or bilingual (such as Tigerair Taiwan / 台灣虎航, EVA Air / 長榮航空, China Airlines / 中華航空, STARLUX / 星宇航空, Peach / 樂桃, ANA, or JAL). Read Mandarin and Japanese labels cleanly (for example 航班/班機 = flight, 出發/起飛 = depart, 抵達/降落 = arrive, 訂位代號/預訂編號 = confirmation, 航廈 = terminal, 機場 = airport, 旅客/乘客 = travelers, 桃園/台北 = TPE, 關西/大阪 = KIX).",
        "An airline booking is always kind flight (never kind train), even when the email is in Mandarin/Chinese or mentions Japanese cities like Osaka, Kyoto, or Tokyo. Extract every booked flight leg in a round-trip or connecting confirmation as its own flight item, ignore Issue Date, and ignore boilerplate airport notices in footers (such as Macau/MFM check-in rules). For flights, include the 3-letter IATA airport code in fromPlace and toPlace (such as TPE Taipei and KIX Osaka), put the airline in airline, and put the flight number (such as IT212) in flightNumber.",
        "A booked train or Shinkansen is kind train, not a flight and not a travel idea. Smart EX, EX App, and JR East Eki-net confirmations are trains. Never invent a train that was not booked.",
        "Ignore forwarded email headers (From, To, Date, Sent, Subject) and email sent or 'as of' timestamps.",
        "For a train, put the origin station in fromPlace and the destination station in toPlace (never email addresses). Keep station names such as Hakata, Shin-Osaka, Odawara, Kyoto, or Tokyo. Do not convert them to airport codes.",
        "Train departAt and arriveAt use YYYY-MM-DDTHH:MM:00 in Japan time from the train schedule (for example Kyoto(10:01)-->NOZOMI 6-->Tokyo(12:15) departs at 10:01 and arrives at 12:15). Put the train service name in trainName (Nozomi), the number in trainNumber (6), only the car number in car (Car.9 -> 9), and only the seat code in seat (Seat.1-D -> 1D).",
        "For train confirmation, use the reservation or booking number (for example Reservation number:2003 -> 2003), not a membership ID and not words like Service or details. Put useful boarding notes like Green Car or Oversized baggage area in notes. Do not put generic guide or info links in url.",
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
  if (asTrain.kind === "train") return normalizeTrainItem(asTrain, dates, sourceText);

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

const RAIL_OPERATOR_NAME =
  /smart\s*ex|eki-?net|shinkansen|jr\s*(?:east|central|west|kyushu)?|新幹線|nozomi|hikari|kodama|mizuho|hayabusa|komachi/i;
const FLIGHT_NUMBER_CODE = /^[A-Z0-9]{2}\s*-?\s*\d{1,4}$/i;
const GENERIC_RAIL_GUIDE_URL = /smart-ex\.jp\/(?:en\/)?entraining\/(?:oversized-baggage|iccard)/i;

function isRealFlightItem(item: ImportItem, sourceText: string): boolean {
  if (parseFlightPlace(item.fromPlace).code || parseFlightPlace(item.toPlace).code) return true;
  if (item.airline?.trim() && !RAIL_OPERATOR_NAME.test(item.airline)) return true;
  if (item.flightNumber?.trim() && FLIGHT_NUMBER_CODE.test(item.flightNumber.trim())) return true;
  if (
    looksLikeFlightConfirmation(sourceText) &&
    !RAIL_OPERATOR_NAME.test(`${item.title} ${item.airline ?? ""} ${item.trainName ?? ""}`)
  ) {
    return true;
  }
  return false;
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
  if (item.kind === "flight" && isRealFlightItem(item, sourceText)) return item;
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
  if (item.kind === "idea" && parsed && !looksLikeFlightConfirmation(sourceText)) {
    return { ...parsed, notes: item.notes || parsed.notes };
  }
  return item;
}

function invalidStation(value: string | null | undefined): boolean {
  const trimmed = value?.trim() ?? "";
  return !trimmed || /@|https?:\/\//i.test(trimmed);
}

function normalizeTrainItem(item: ImportItem, dates: ImportDateContext, sourceText = ""): ImportItem {
  const parsed = sourceText ? parseTrainTicket(sourceText, dates) : null;
  const sameLeg =
    !parsed ||
    invalidStation(item.fromPlace) ||
    invalidStation(item.toPlace) ||
    (parsed.fromPlace?.toLowerCase() === item.fromPlace?.trim().toLowerCase() &&
      parsed.toPlace?.toLowerCase() === item.toPlace?.trim().toLowerCase());
  const fallback = sameLeg ? parsed : null;

  const fromPlace = !invalidStation(item.fromPlace) ? item.fromPlace!.trim() : (fallback?.fromPlace ?? null);
  const toPlace = !invalidStation(item.toPlace) ? item.toPlace!.trim() : (fallback?.toPlace ?? null);
  const departSource = item.departAt ?? fallback?.departAt ?? null;
  const arriveSource = item.arriveAt ?? fallback?.arriveAt ?? null;
  const date = trainDateFromWhen(departSource, dates) ?? trainDateFromWhen(item.checkIn, dates);
  const parsedArrive = trainDateFromWhen(arriveSource, dates);
  const departTime = trainTimeFromWhen(departSource) ?? trainTimeFromWhen(fallback?.departAt);
  const arriveTime = trainTimeFromWhen(arriveSource) ?? trainTimeFromWhen(fallback?.arriveAt);
  const resolvedArrive = parsedArrive ?? overnightArriveDate(date, departTime, arriveTime) ?? date;
  const named = normalizeTrainNameAndNumber(item.trainName, item.trainNumber);
  const trainName = named.trainName ?? fallback?.trainName ?? null;
  const trainNumber = named.trainNumber ?? fallback?.trainNumber ?? null;
  const car = normalizeCar(item.car) ?? fallback?.car ?? null;
  const seat = normalizeSeat(item.seat) ?? fallback?.seat ?? null;
  const confirmation = isPlausibleTrainConfirmation(item.confirmation)
    ? item.confirmation!.trim()
    : (fallback?.confirmation ?? null);
  const url = item.url && !GENERIC_RAIL_GUIDE_URL.test(item.url) ? item.url : null;
  const notes = item.notes.trim() || fallback?.notes || "";
  return {
    ...item,
    kind: "train",
    fromPlace,
    toPlace,
    departAt: date && departTime ? `${date}T${departTime}:00` : date,
    arriveAt: resolvedArrive && arriveTime ? `${resolvedArrive}T${arriveTime}:00` : resolvedArrive,
    trainName,
    trainNumber,
    car,
    seat,
    confirmation,
    url,
    notes,
    title: [trainName, trainNumber].filter(Boolean).join(" ") || item.title || `${fromPlace ?? ""} to ${toPlace ?? ""}`.trim(),
  };
}

import { SECTION_BATCH_MS } from "./import-sections";
import { failureCodes, type FailureCounts } from "./import-diagnostics";
import { officeProposal } from "./office-proposals";
import type { SectionProgress } from "./contract";
import { parseProposalJson } from "./ai-review-checks";
import { IMPORT_ITEM_MAX, IMPORT_SINGLE_RESPONSE_MAX } from "./import-itinerary";
import { outlineIdeas } from "./import-outline";
import { type intentSchema, prepareProposal } from "./import-intent";
import type { z } from "zod";
import { importInstructions, importModelSchema, uploadResult } from "./import-model";
import { extractFlightNumberFromBlock, flightDateExcludingIssue, flightPlaceLabel, parseFlightSections } from "./flight-sections";
import { cityLabel, findCity, mentionedCity } from "./city-match";
import { type City, type ImportItem, type Member } from "./contract";
import { blankImportItem, eventFromEvidence, resolveImportEvidence, stayDatesFromEvidence } from "./import-evidence";
import { withPassengers } from "./import-passengers";
import {
  normalizeImportDate,
  parseLabeledStayDates,
  parseNoteDate,
  tripDateContext,
  type ImportDateContext,
} from "./dates";
import { BOOKING_TEXT_MAX, modelBookingText, prepareBookingDocumentText } from "./document-text";
import { placeExtractedItem, hotelTitleFromText, inferDestinationCityName, parseAirlineEticket } from "./document-extract";
import { LLM_LIMIT_MESSAGE, reserveLlmCall } from "./llm-budget";
import { getTrip, listCities } from "./plan";
import { listMembers, llmConfigured } from "./store";
import {
  findAirportCodes,
  hasExplicitRailSignal,
  isPlausibleTrainConfirmation,
  looksLikeEventTicket,
  looksLikeFlightConfirmation,
  normalizeCar,
  normalizeSeat,
  normalizeTrainNameAndNumber,
  parseTrainTicket,
  parseTrainTickets,
  trainDateFromWhen,
  trainTimeFromWhen,
} from "./train-import";
import { overnightArriveDate } from "./train-display";
import { looksLikeWhatsAppExport, prepareImportText } from "./whatsapp-export";
import { deleteXaiFile, uploadXaiFile, xaiRespond, type XaiContentPart } from "./xai";

function parseFlightsFallback(text: string, dates: ImportDateContext): ImportItem[] {
  const { cleaned, legs, sharedAirline, confirmation, travelers } = parseFlightSections(text, dates);
  if (legs.length || !cleaned) return legs;

  // A rail voucher or concert can contain airport codes in its access instructions.
  if ((looksLikeEventTicket(cleaned) || hasExplicitRailSignal(cleaned)) &&
      !extractFlightNumberFromBlock(cleaned).number) return [];
  const itinerary = parseAirlineEticket(cleaned, dates, []);
  if (itinerary.length && itinerary.some(leg => leg.departAt)) return itinerary;
  for (const line of cleaned.split(/\r?\n/)) {
    const inline = line.match(/\b([A-Z]{2})\s?(\d{1,4})\b(?![/-]).*?\b([A-Z]{3})\b.*?\b([A-Z]{3})\b/);
    if (!inline || findAirportCodes(inline[3] + " " + inline[4]).length !== 2) continue;
    legs.push(blankImportItem({
      kind: "flight", title: inline[1] + inline[2], airline: inline[1], flightNumber: inline[2],
      fromPlace: inline[3], toPlace: inline[4],
    }));
  }
  if (legs.length) return legs;
  if (!looksLikeFlightConfirmation(cleaned)) return [];
  const airports = findAirportCodes(cleaned);
  if (airports.length < 2) return [];

  const flightInfo = extractFlightNumberFromBlock(cleaned);
  const airlineName = sharedAirline ?? flightInfo.prefix;
  const flightNumber = flightInfo.number;
  const fromCode = airports[0]!;
  const toCode = airports[1]!;

  return [
    blankImportItem({
      kind: "flight",
      title: flightNumber
        ? [airlineName && airlineName !== flightInfo.prefix ? airlineName : "", flightNumber].filter(Boolean).join(" ")
        : `${fromCode} to ${toCode}`,
      airline: airlineName,
      flightNumber,
      fromPlace: flightPlaceLabel(fromCode),
      toPlace: flightPlaceLabel(toCode),
      departAt: flightDateExcludingIssue(cleaned, dates),
      arriveAt: null,
      confirmation,
      travelers,
    }),
  ];
}

function demoImport(text: string, cities: City[], dates: ImportDateContext, whatsapp = false): ImportItem[] {
  const items: ImportItem[] = [];
  const trains = parseTrainTickets(text, dates);
  const train = trains[0];
  const flights = parseFlightsFallback(text, dates);
  const labeledStay = stayDatesFromEvidence(text, dates);
  const hotelWord = train || flights.length > 0 ? /\b(?:hotel|inn|ryokan)\b/i.test(text) : /\b(?:hotel|stay|inn|ryokan)\b/i.test(text);
  const hotelTitle = hotelTitleFromText(text);
  const hasHotelBooking = Boolean(hotelTitle && (hotelWord || labeledStay.checkIn || labeledStay.checkOut));
  const event = eventFromEvidence(text, dates);
  if (event && !train && !hasHotelBooking && flights.length === 0) return [event];
  const title = hotelTitle;
  if (title && (hotelWord || labeledStay.checkIn || labeledStay.checkOut)) {
    items.push(
      blankImportItem({
        kind: "hotel",
        title,
        city: (() => {
          const hit = mentionedCity(cities, title, {
            start: labeledStay.checkIn,
            end: labeledStay.checkOut,
          });
          if (hit) return cityLabel(cities, hit);
          const unscheduledHit = mentionedCity(cities, title);
          return unscheduledHit?.name ?? inferDestinationCityName(title) ?? inferDestinationCityName(text);
        })(),
        ...labeledStay,
      }),
    );
  }
  if (items.length === 0 && train) items.push(...trains);
  items.push(...flights);
  if (!whatsapp && !items.length) items.push(...outlineIdeas(text));
  if (items.length === 0 && text.trim() && !whatsapp) {
    items.push(
      blankImportItem({
        kind: "idea",
        checkIn: parseNoteDate(text),
        title: text.trim().split("\n")[0]!.slice(0, 200),
        city: (() => {
          const hit = mentionedCity(cities, text);
          return hit ? cityLabel(cities, hit) : null;
        })(),
        category: "events",
        notes: "",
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
  sources?: { text: string; imageDataUrl?: string; scannedPdf?: Buffer; pdfSheet?: string; pdfTruncated?: boolean }[];
  sessionHash: string;
  userId?: string | null;
  filename?: string;
  files?: { name: string; mime: string }[];
}): Promise<{
  items: ImportItem[]; demo: boolean; whatsapp: boolean; truncated: boolean;
  parserOnly?: boolean; warnings?: string[]; sectionProgress?: SectionProgress;
  progressBySource?: Record<number, SectionProgress>; failureCounts?: FailureCounts;
}> {
  const cities = await listCities();
  const members = await listMembers();
  const trip = await getTrip();
  const dates = tripDateContext({
    cities,
    tripMonth: trip.month,
    tripStartDate: trip.startDate,
    tripEndDate: trip.endDate,
  });
  // Office plans are independent sources. Only the unhandled remainder goes
  // through the existing mixed-media booking pipeline, with indices remapped.
  if (input.files?.length && input.sources) {
    const proposals: ImportItem[] = [];
    const warnings = new Set<string>();
    const failureCounts: FailureCounts = {};
    const progressBySource: Record<number, SectionProgress> = {};
    const remaining: number[] = [];
    const batch = input.files.map(f => f.name);
    const deadline = performance.now() + SECTION_BATCH_MS;
    let handled = false;
    let parserOnly = true;
    let truncated = false;
    let whatsapp = false;
    for (const [index, source] of input.sources.entries()) {
      const file = input.files[index];
      const result = file && source.text ? await officeProposal({
        ...file, text: source.text, pdfSheet: source.pdfSheet, pdfTruncated: source.pdfTruncated, dates, feature: "import",
        sessionHash: input.sessionHash, userId: input.userId, batch, deadline,
      }) : null;
      if (!result) {
        remaining.push(index);
        continue;
      }
      handled = true;
      if (!result.parser) parserOnly = false;
      if (result.progress) progressBySource[index] = result.progress;
      for (const code of failureCodes) {
        const n = result.failureCounts?.[code];
        if (n) failureCounts[code] = (failureCounts[code] ?? 0) + n;
      }
      for (const message of [...result.warnings, ...result.issues]) warnings.add(message);
      for (const item of result.items) proposals.push({
        ...placeExtractedItem(item, cities, members, dates, ""), sourceIndex: index,
      });
    }
    if (handled) {
      if (remaining.length) {
        parserOnly = false;
        const sources = remaining.map(index => input.sources![index]!);
        try {
          const extra = await previewImport({
            ...input, files: undefined, sources, observeOriginal: undefined,
            text: sources.map(s => s.text).join("\n\n"),
          });
          whatsapp = extra.whatsapp;
          truncated ||= extra.truncated;
          proposals.push(...extra.items.map(item => ({
            ...item, sourceIndex: item.sourceIndex == null ? null : remaining[item.sourceIndex] ?? null,
          })));
        } catch (error) {
          if (!proposals.length) throw error;
          truncated = true;
          warnings.add("Could not read the other files. Review them separately in Documents.");
        }
      }
      if (proposals.length > IMPORT_ITEM_MAX) {
        warnings.add("Review limit reached. Split the files to review the remaining items.");
        truncated = true;
      }
      const items = proposals.sort((a, b) => (a.sourceIndex ?? Infinity) - (b.sourceIndex ?? Infinity))
        .slice(0, IMPORT_ITEM_MAX);
      input.observeOriginal?.(items, input.text);
      const progress = Object.values(progressBySource);
      const sectionProgress = progress.length ? progress.reduce((a, b) => ({
        total: a.total + b.total, completed: a.completed + b.completed,
        failed: a.failed + b.failed, pending: a.pending + b.pending,
      })) : undefined;
      return { items, whatsapp, truncated, demo: !parserOnly && !llmConfigured(), parserOnly,
        sectionProgress, progressBySource, failureCounts, warnings: [...warnings] };
    }
  }
  const imageDataUrls = [...(input.imageDataUrls ?? []), ...(input.imageDataUrl ? [input.imageDataUrl] : [])];
  const indexed = Boolean(input.sources?.length);
  const raw = input.sources?.length ? input.sources : [{ text: input.text, imageDataUrl: undefined }];
  const budget = Math.floor(BOOKING_TEXT_MAX / Math.max(1, raw.filter(source => source.text.trim()).length));
  const sources = raw.map(({ text, imageDataUrl, scannedPdf }, i) => {
    const filename = i === raw.length - 1 ? input.filename ?? "" : "";
    const part = looksLikeWhatsAppExport(text, filename)
      ? prepareImportText(text, filename)
      : { ...prepareBookingDocumentText(text, budget), whatsapp: false };
    return { ...part, imageDataUrl, scannedPdf };
  });
  const prepared = {
    text: sources.map(source => source.text).filter(Boolean).join("\n\n"),
    whatsapp: sources.some(source => source.whatsapp),
    truncated: sources.some(source => source.truncated),
  };
  function normalize(items: (ImportItem & { intent?: z.infer<typeof intentSchema> | null; bookingEvidence?: string | null })[]) {
    input.observeOriginal?.(items, prepared.text);
    return items.map(({ intent, bookingEvidence, ...item }) => {
      const index = sources.length > 1 ? item.sourceIndex : 0;
      const source = index == null ? undefined : sources[index];
      const visual = source?.imageDataUrl || source?.scannedPdf || (!indexed && imageDataUrls.length);
      const evidence = visual ? bookingEvidence?.slice(0, 400) : null;
      const singleStay = item.kind !== "hotel" || items.filter(other =>
        other.kind === "hotel" && (sources.length === 1 || other.sourceIndex === index)).length === 1;
      const text = singleStay ? [evidence, source?.text].filter(Boolean).join("\n") : "";
      const draft = prepareProposal({ ...item, sourceIndex: source ? index : null }, intent);
      return placeItem(draft, cities, members, dates, intent === "planned" || intent === "tentative" ? "" : text);
    });
  }
  if (!llmConfigured()) {
    if (!prepared.text && (imageDataUrls.length || sources.some(source => source.imageDataUrl))) {
      throw Object.assign(new Error("Paste the confirmation text for now. Screenshot reading needs the trip assistant."), {
        status: 400,
      });
    }
    const original = sources.flatMap(({ text, whatsapp }, sourceIndex) => text
      ? demoImport(text, cities, dates, whatsapp).map(item => indexed ? { ...item, sourceIndex } : item)
      : []);
    return {
      items: normalize(original),
      demo: true,
      whatsapp: prepared.whatsapp,
      truncated: prepared.truncated,
    };
  }
  if (!(await reserveLlmCall(input.sessionHash, input.userId))) {
    throw Object.assign(new Error(LLM_LIMIT_MESSAGE), { status: 429 });
  }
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
  const visual = sources.some(source => source.imageDataUrl || source.scannedPdf) || imageDataUrls.length > 0;
  const content: XaiContentPart[] = [{
    type: "input_text",
    text: [
      `Trip stops: ${cityDates}. Match repeated cities by date. Keep explicitly named new cities.`,
      trip.startDate ? `Trip dates: ${trip.startDate} through ${trip.endDate}. Use only to resolve missing years.` : tripYearHint,
    ].join(" "),
  }];
  const uploaded: string[] = [];
  try {
    for (const [index, source] of sources.entries()) {
      content.push({ type: "input_text", text: "Source " + index + ":\n" + modelBookingText(source.text) });
      if (source.imageDataUrl) content.push({ type: "input_image", image_url: source.imageDataUrl, detail: "high" });
      if (source.scannedPdf) {
        const id = await uploadXaiFile(source.scannedPdf, `booking-${index + 1}.pdf`);
        if (!id) throw Object.assign(new Error("Could not read a scanned PDF. Try again or paste its text."), { status: 502 });
        uploaded.push(id);
        content.push({ type: "input_file", file_id: id });
      }
    }
    if (!indexed) for (const url of imageDataUrls) {
      content.push({ type: "input_image", image_url: url, detail: "high" });
    }
    const result = await requestPreview(content, visual);

    const parsed = uploadResult.safeParse(parseProposalJson(result.text));
    if (!parsed.success) throw Object.assign(new Error("Could not read that import"), { status: 502, code: "INVALID_MODEL_OUTPUT" });
    return {
      items: normalize(parsed.data.items),
      demo: false,
      whatsapp: prepared.whatsapp,
      truncated: prepared.truncated || parsed.data.items.length === IMPORT_SINGLE_RESPONSE_MAX,
    };
  } finally {
    await Promise.all(uploaded.map(id => deleteXaiFile(id)));
  }
}

function requestPreview(content: XaiContentPart[], visual: boolean) {
  return xaiRespond({
    feature: "import",
    input: [
      { role: "system", content: importInstructions("sourceIndex", visual) },
      { role: "user", content },
    ],
    tools: [],
    format: { name: "trip_import", schema: importModelSchema("sourceIndex", visual) },
  });
}

function placeItem(
  item: ImportItem,
  cities: City[],
  members: Member[],
  dates: ImportDateContext,
  sourceText: string,
): ImportItem {
  const labeled = item.kind === "hotel" ? parseLabeledStayDates(sourceText, dates) : { checkIn: null, checkOut: null };
  const dated = resolveImportEvidence({
    ...item,
    checkIn: normalizeImportDate(item.checkIn, dates) ?? labeled.checkIn,
    checkOut: normalizeImportDate(item.checkOut, dates) ?? labeled.checkOut,
  }, sourceText, dates);
  if (dated.kind === "flight") {
    return withPassengers(dated, members);
  }
  if (dated.kind === "train") return normalizeTrainItem(dated, dates, sourceText);

  const when = { start: dated.checkIn, end: dated.checkOut };
  if (dated.city) {
    const found = findCity(cities, dated.city, when);
    return found ? { ...dated, city: cityLabel(cities, found) } : dated;
  }
  if (dated.category === "events") {
    const venue = mentionedCity(cities, dated.area || dated.title, when);
    const city = venue ? cityLabel(cities, venue) : inferDestinationCityName(dated.area || dated.title);
    return { ...dated, city };
  }
  const hit = mentionedCity(cities, `${dated.title} ${dated.notes} ${dated.area ?? ""} ${dated.city ?? ""}`, when);
  if (hit) return { ...dated, city: cityLabel(cities, hit) };
  if (dated.kind === "idea") return dated;
  const byName = mentionedCity(cities, `${dated.title} ${dated.notes} ${dated.area ?? ""} ${sourceText}`);
  const inferred = byName?.name ?? inferDestinationCityName(`${dated.title} ${dated.notes} ${dated.area ?? ""} ${sourceText}`);
  return inferred ? { ...dated, city: inferred } : dated;
}

const GENERIC_RAIL_GUIDE_URL = /smart-ex\.jp\/(?:en\/)?entraining\/(?:oversized-baggage|iccard)/i;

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
  const resolvedArrive = parsedArrive ?? (arriveTime ? overnightArriveDate(date, departTime, arriveTime) : null);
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
    departAt: date && departTime ? `${date}T${departTime}:00` : date ?? departTime,
    arriveAt: resolvedArrive && arriveTime ? `${resolvedArrive}T${arriveTime}:00` : resolvedArrive ?? arriveTime,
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

import { chatRules, hotelPlaceRequest, nearestHotelQuery } from "./chat-prompt";
import { bookingTool, parsePhotoReview, parseTicketDraft, photoRule, receiptTool, ticketTool } from "./chat-ticket";
import { nearestBranch } from "./places/nearest";
import { googleMapsSearchUrl } from "./places/links";
import { nearestFormat, nearestReply, placePayload, recommendationReply, recommendationTool, type PrivateOffer } from "./chat-recommendations";
import { suggestDay } from "./chat-places";
import { namedGroup, reviewSelection, proseOffer, recoverPlaces } from "./chat-selection";
import { followup, reviewFollowup } from "./chat-offer";
import { guideAnswer } from "./field-guide";
import { chatGuidance, confirmChange, type Proposal, matchesTool, reviewChange, writeIntents } from "./chat-intent";
import { lockPlanChanges } from "./changes";
import { currentUser } from "./trip-context";
import { nearbyRequest } from "./chat-location";
import { runTurnWrite, setWeatherProgress, turnStillPending } from "./chat-turn";
import {
  cityCreateSchema,
  cityPatchSchema,
  stayCreateSchema,
  stayPatchSchema,
  flightCreateSchema,
  flightPatchSchema,
  ideaCreateSchema,
  ideaPatchSchema,
  trainCreateSchema,
  trainPatchSchema,
  type ChatAction,
  type ChatTicket,
  type PhotoReview,
  type City,
  type Idea,
  type Trip,
  type TripFolderDocument,
} from "./contract";
import { cityLabel, findCity, noSuchCity } from "./city-match";
import { cityCountry, destination } from "./destination";
import { cityHint, ideaLocation, mapText, directions, travelRoute } from "./journey-places";
import { cityHitsFlightPlace } from "./flight-display";
import { cityMatchesStation } from "./train-display";
import { buildJourney, personalSchedule } from "./journey";
import { addDays, calendarDateInZone, daysBetween, resolveTimeZone } from "./dates";
import { demoReply } from "./demo";
import { LLM_LIMIT_MESSAGE, reserveLlmCall } from "./llm-budget";
import { createFlight, deleteFlight, listFlights, updateFlight } from "./flights";
import { createTrain, deleteTrain, listTrains, updateTrain } from "./trains";
import {
  createCity,
  createIdea,
  createStay,
  deleteIdea,
  getTrip,
  listCities,
  listIdeas,
  listStays,
  updateCity,
  updateIdea,
  updateStay,
} from "./plan";
import { listTripDocuments } from "./trip-documents";
import {
  privateContext,
  listTripMemory,
  tripMemoryBrief,
  CHAT_COMPACT_AFTER,
} from "./chat-memory";
import { listMembers, getImage, promptHistory, llmConfigured } from "./store";
import { locateCity } from "./weather/geocode";
import { getTripWeather } from "./weather/get-weather";
import { formatWeatherSummary } from "./weather/summary";
import { answerText, withoutInlineCitations, departurePreview, directAnswer, previewWriter, type LiveChat } from "./chat-stream";
import { gapContext } from "./chat-gap";
import { ChatTiming } from "./chat-timing";
import { webSearchTool, xaiRespond, type XaiInputItem, type XaiTool } from "./xai";
import { z } from "zod";

const WRITE_TOOLS = new Set([
  "add_idea",
  "update_idea",
  "remove_idea",
  "add_city",
  "update_city",
  "add_hotel",
  "update_hotel",
  "add_flight",
  "update_flight",
  "remove_flight",
  "add_train",
  "update_train",
  "remove_train",
]);

const baseFunctionTools: XaiTool[] = [
  {
    type: "function",
    name: "read_trip",
    description: "Read structured JSON for the speaker’s cities, hotel nights, flights, trains, timed or flexible activities and backlog. Use group=true only for an explicit group schedule question.",
    parameters: { type: "object", properties: { city: { type: "string" }, group: { type: "boolean" } } },
  },
  {
    type: "function",
    name: "read_weather",
    description: "Read live and typical weather forecasts for the trip. Pass a city name to narrow the forecast.",
    parameters: {
      type: "object",
      properties: {
        city: { type: "string", description: "Optional city name on the trip to narrow the forecast." },
      },
    },
  },
  {
    type: "function",
    name: "read_documents",
    description:
      "Find the speaker’s uploaded documents by keyword. Returns matching file metadata only. Open Documents for originals.",
    parameters: {
      type: "object",
      properties: {
        query: { type: "string" },
      },
    },
  },
  {
    type: "function",
    name: "add_idea",
    description: "Propose an activity for confirmation. Use scheduledDate (YYYY-MM-DD local) or omit it for the trip backlog. City and startTime are optional.",
    parameters: {
      type: "object",
      properties: {
        city: { type: "string" },
        title: { type: "string" },
        category: { type: "string", enum: ["food", "coffee", "sites", "events", "travel"] },
        area: { type: "string" },
        notes: { type: "string" },
        url: { type: "string" },
        scheduledDate: { type: "string" },
        startTime: { type: "string" },
        driveFrom: { type: "string", description: "Origin for an explicitly requested drive only" },
        driveTo: { type: "string", description: "Destination for this drive only" },
      },
      required: ["title", "category"],
    },
  },
  {
    type: "function",
    name: "update_idea",
    description: "Update an activity by id. Set scheduledDate to a local YYYY-MM-DD or null for the backlog.",
    parameters: {
      type: "object",
      properties: {
        id: { type: "string" },
        city: { type: "string" },
        title: { type: "string" },
        category: { type: "string", enum: ["food", "coffee", "sites", "events", "travel"] },
        area: { type: "string" },
        notes: { type: "string" },
        url: { type: "string" },
        scheduledDate: { type: ["string", "null"] },
        startTime: { type: ["string", "null"] },
      },
      required: ["id"],
    },
  },
  {
    type: "function",
    name: "remove_idea",
    description: "Remove an activity by id.",
    parameters: { type: "object", properties: { id: { type: "string" } }, required: ["id"] },
  },
  {
    type: "function",
    name: "add_city",
    description: "Add a city stop. The same city name can be added again for a later stretch. Looks up coordinates from the name.",
    parameters: {
      type: "object",
      properties: {
        name: { type: "string" },
        startDate: { type: "string" },
        dayCount: { type: "integer" },
        notes: { type: "string" },
      },
      required: ["name"],
    },
  },
  {
    type: "function",
    name: "update_city",
    description:
      "Update a city already on the trip. City is matched by name, dates, or a label such as Tokyo (2). Cannot delete a city.",
    parameters: {
      type: "object",
      properties: {
        city: { type: "string" },
        name: { type: "string" },
        startDate: { type: ["string", "null"] },
        dayCount: { type: "integer" },
        notes: { type: "string" },
      },
      required: ["city"],
    },
  },
  {
    type: "function",
    name: "add_hotel",
    description: "Add a hotel. The city is optional.",
    parameters: {
      type: "object",
      properties: {
        city: { type: "string" },
        name: { type: "string" },
        checkIn: { type: "string" },
        checkOut: { type: "string" },
        checkInTime: { type: "string" },
        checkOutTime: { type: "string" },
      },
      required: ["name"],
    },
  },
  {
    type: "function",
    name: "update_hotel",
    description: "Update a hotel by id.",
    parameters: {
      type: "object",
      properties: {
        id: { type: "string" },
        city: { type: "string" },
        name: { type: "string" },
        checkIn: { type: ["string", "null"] },
        checkOut: { type: ["string", "null"] },
        checkInTime: { type: ["string", "null"] },
        checkOutTime: { type: ["string", "null"] },
      },
      required: ["id"],
    },
  },
  {
    type: "function",
    name: "add_flight",
    description: "Add a flight to the trip.",
    parameters: {
      type: "object",
      properties: {
        airline: { type: "string" },
        flightNumber: { type: "string" },
        fromPlace: { type: "string" },
        toPlace: { type: "string" },
        departAt: { type: "string" },
        arriveAt: { type: "string" },
      },
      required: ["fromPlace", "toPlace"],
    },
  },
  {
    type: "function",
    name: "update_flight",
    description: "Update a flight by id.",
    parameters: {
      type: "object",
      properties: {
        id: { type: "string" },
        airline: { type: "string" },
        flightNumber: { type: "string" },
        fromPlace: { type: "string" },
        toPlace: { type: "string" },
        departAt: { type: ["string", "null"] },
        arriveAt: { type: ["string", "null"] },
      },
      required: ["id"],
    },
  },
  {
    type: "function",
    name: "remove_flight",
    description: "Remove a flight by id.",
    parameters: { type: "object", properties: { id: { type: "string" } }, required: ["id"] },
  },
  {
    type: "function",
    name: "add_train",
    description: "Add a booked train or Shinkansen. Use station names, not airport codes.",
    parameters: {
      type: "object",
      properties: {
        origin: { type: "string" },
        destination: { type: "string" },
        date: { type: "string" },
        departTime: { type: "string" },
        arriveTime: { type: "string" },
        arriveDate: { type: "string" },
        trainName: { type: "string" },
        trainNumber: { type: "string" },
      },
      required: ["origin", "destination"],
    },
  },
  {
    type: "function",
    name: "update_train",
    description: "Update a train by id.",
    parameters: {
      type: "object",
      properties: {
        id: { type: "string" },
        origin: { type: "string" },
        destination: { type: "string" },
        date: { type: ["string", "null"] },
        departTime: { type: ["string", "null"] },
        arriveTime: { type: ["string", "null"] },
        arriveDate: { type: ["string", "null"] },
      },
      required: ["id"],
    },
  },
  {
    type: "function",
    name: "remove_train",
    description: "Remove a train by id.",
    parameters: { type: "object", properties: { id: { type: "string" } }, required: ["id"] },
  },
];

/** Filter and shape uploaded trip documents for concise, safe assistant tool output. */
export function selectDocumentsForAssistant(docs: TripFolderDocument[], query?: string) {
  const q = query?.trim().toLowerCase() ?? "";
  const filtered = q
    ? docs.filter((doc) => {
        const haystacks = [
          doc.name,
          doc.category ?? "",
          doc.attachedLabel ?? "",
          doc.body ?? "",
          ...(doc.extractedItems ?? []).map((item) => ("title" in item && typeof item.title === "string" ? item.title : "")),
        ];
        return haystacks.some((value) => value.toLowerCase().includes(q));
      })
    : docs;

  return filtered.slice(0, 15).map((doc) => ({
    id: doc.id,
    name: doc.name.replace(/(?:https?:\/\/|www\.)\S+/gi, "[link]"),
    kind: doc.kind,
    category: doc.category,
    status: doc.status,
    attachedKind: doc.attachedKind,
    // Search locally, but never persist ticket bodies, links, or extracted
    // reservations in model history where later revocation cannot reach them.
    snippet: "",
  }));
}

/** Format current JST date/time (plus speaker's local time when different) for relative-date questions. */
export function formatCurrentTimeContext(timeZone?: string, now = new Date(), country = "JP", cities: City[] = []): string {
  const fmt = (tz: string) =>
    new Intl.DateTimeFormat("en-US", {
      weekday: "long",
      month: "short",
      day: "numeric",
      year: "numeric",
      hour: "numeric",
      minute: "2-digit",
      timeZone: tz,
    }).format(now);
  if (country !== "JP") {
    const device = resolveTimeZone(timeZone);
    const zones = [...new Set(cities.map(c => c.timeZone).filter(z => z && resolveTimeZone(z) === z && z !== device))];
    return [timeZone ? `Speaker's local time (${device}): ${fmt(device)}.` : `Device zone unknown. UTC: ${fmt("UTC")}.`,
      ...zones.slice(0, 5).map(z => `Local time (${z}): ${fmt(z)}.`)].join(" ");
  }
  const jst = fmt("Asia/Tokyo");
  const speakerTz = timeZone ? resolveTimeZone(timeZone) : "Asia/Tokyo";
  if (speakerTz !== "Asia/Tokyo") {
    return `Current time in Japan (Asia/Tokyo): ${jst}. Speaker's local time (${speakerTz}): ${fmt(speakerTz)}.`;
  }
  return `Current time in Japan (Asia/Tokyo): ${jst}.`;
}

export function buildTurnTools(cities: City[], trip: Trip, text: string, now = new Date()): XaiTool[] {
  const named = cityHint(text, cities);
  const current = cities.filter(c => {
    if (!c.startDate || !c.endDate || !c.timeZone) return false;
    const date = calendarDateInZone(c.timeZone, now);
    return c.startDate <= date && date <= c.endDate;
  });
  const primary = cities.find(c => c.name === named) ?? (current.length === 1 ? current[0] :
    cities.length === 1 || !trip.destinationCountry || trip.destinationCountry === "JP" ? cities[0] : undefined);
  const country = trip.destinationCountry ?? "JP";
  const searchLocation = primary
    ? {
        city: primary.name,
        region: primary.region || undefined,
        country: cityCountry(primary) ?? (primary.timeZone ? undefined : country),
        timeZone: primary.timeZone || undefined,
      }
    : { country, timeZone: country === "JP" ? "Asia/Tokyo" : undefined };
  return [...baseFunctionTools, webSearchTool(searchLocation)];
}

export function askedForChange(text: string): boolean {
  return writeIntents(text).length > 0;
}

export async function chatDates() {
  const { startDate, endDate } = await getTrip();
  if (startDate && endDate) {
    const span = daysBetween(startDate, endDate);
    return span > 730 ? [] : Array.from({ length: span + 1 }, (_, i) => addDays(startDate, i));
  }
  return (await tripBrief(listCities())).days.map(day => day.date);
}

export async function confirmAssistantChange(messageId: string, actionId: string) {
  return confirmChange(messageId, actionId, async (name, fields) => {
    if (!WRITE_TOOLS.has(name)) throw Object.assign(new Error("Unknown change."), { status: 400 });
    try {
      return await runTool("", name, fields, currentUser().name);
    } catch (err) {
      if (err instanceof z.ZodError) throw Object.assign(new Error("Check these details in Journey."), { status: 400 });
      throw err;
    }
  });
}

function undoAction(changeId: number | null): ChatAction | undefined {
  if (changeId === null) return undefined;
  return { kind: "undo-change", label: "Undo", itemId: String(changeId) };
}

function actor(me: string) {
  return { name: me, via: "assistant" as const };
}

function tripSnapshot(
  cities: City[],
  hotels: Awaited<ReturnType<typeof listStays>>,
  ideas: Idea[],
  flights: Awaited<ReturnType<typeof listFlights>>,
  trains: Awaited<ReturnType<typeof listTrains>>,
  city?: City,
) {
  return {
    cities: (city ? [city] : cities).map((row) => ({
      id: row.id,
      name: row.name,
      region: row.region,
      country: cityCountry(row), timeZone: row.timeZone,
      startDate: row.startDate,
      endDate: row.endDate,
      dayCount: row.dayCount,
      notes: row.notes,
    })),
    hotels: hotels
      .filter(stay => !city || stay.cityId === city.id ||
        (!stay.cityId && cityHint(stay.name + " " + mapText(stay.mapUrl), cities) === city.name))
      .map((stay) => ({
        id: stay.id,
        cityId: stay.cityId,
        name: stay.name,
        ...(stay.proposedStay && { status: "Proposed stay only. Not a confirmed booking." }),
        checkIn: stay.checkIn,
        checkOut: stay.checkOut,
        checkInTime: stay.checkInTime,
        checkOutTime: stay.checkOutTime,
      })),
    trains: trains.filter(train => !city || cityMatchesStation(city, train.origin) || cityMatchesStation(city, train.destination))
      .map((train) => ({
        id: train.id,
        origin: train.origin,
        destination: train.destination,
        date: train.date,
        departTime: train.departTime,
        arriveTime: train.arriveTime,
        arriveDate: train.arriveDate,
        travelers: train.travelers,
      })),
    flights: flights.filter(flight => !city || cityHitsFlightPlace(city, flight.fromPlace) || cityHitsFlightPlace(city, flight.toPlace))
      .map((flight) => ({
        id: flight.id,
        airline: flight.airline,
        flightNumber: flight.flightNumber,
        fromPlace: flight.fromPlace,
        toPlace: flight.toPlace,
        departAt: flight.departAt,
        arriveAt: flight.arriveAt,
        travelers: flight.travelers,
      })),
    ideas: ideas
      .filter(idea => !city || idea.cityId === city.id || (!idea.cityId && ideaLocation(idea, cities).label === city.name))
      .map((idea) => ({
        id: idea.id,
        cityId: idea.cityId,
        category: idea.category,
        title: idea.title,
        area: idea.area,
        notes: idea.category === "travel" ? undefined : idea.notes,
        scheduledDate: idea.scheduledDate,
        afterKey: idea.afterKey,
        sortOrder: idea.sortOrder,
        startTime: idea.startTime,
        route: travelRoute(idea) ?? undefined,
      })),
  };
}

async function runTool(
  requestId: string,
  name: string,
  raw: unknown,
  me: string,
): Promise<{ result: unknown; action?: ChatAction }> {
  // Also validate old confirmation proposals. They can outlive a tool schema change.
  if (WRITE_TOOLS.has(name)) {
    const tool = baseFunctionTools.find(t => t.type === "function" && t.name === name);
    if (tool?.type !== "function" || !raw || typeof raw !== "object" ||
        Object.keys(raw).some(key => !Object.hasOwn(tool.parameters.properties ?? {}, key))) {
      throw Object.assign(new Error("Review booking details in Journey."), { status: 400 });
    }
  }
  if (name === "read_documents") {
    const args = z.object({ query: z.string().optional() }).parse(raw ?? {});
    const docs = await listTripDocuments();
    return { result: { documents: selectDocumentsForAssistant(docs, args.query) } };
  }

  const cities = await listCities();

  if (name === "read_trip") {
    const args = z.object({ city: z.string().optional(), group: z.boolean().optional() }).parse(raw ?? {});
    let city: City | undefined;
    if (args.city) {
      const matched = findCity(cities, args.city);
      if (!matched) return { result: { error: noSuchCity(cities, args.city) } };
      city = matched;
    }
    const [stays, ideas, flights, trains, members] = await Promise.all([
      listStays(), listIdeas(null), listFlights(), listTrains(), listMembers(),
    ]);
    const plan = personalSchedule({ stays, ideas, flights, trains }, args.group ? undefined : { me: currentUser(), members });
    return { result: tripSnapshot(cities, plan.stays, plan.ideas, plan.flights, plan.trains, city) };
  }

  if (name === "read_weather") {
    const args = z.object({ city: z.string().optional() }).parse(raw ?? {});
    let targetCity: City | undefined;
    if (args.city) {
      const matched = findCity(cities, args.city);
      if (!matched) return { result: { error: noSuchCity(cities, args.city) } };
      targetCity = matched;
    }
    await setWeatherProgress(requestId, true).catch(() => undefined);
    try {
      const weather = await getTripWeather(fetch, targetCity?.id);
      const compactCities = weather.cities.map((row) => ({
        cityId: row.cityId,
        city: row.city,
        current: row.current,
        days: row.days,
        typical: row.typical,
        isStale: row.isStale,
      }));
      const summary = formatWeatherSummary(weather).trim();
      return { result: { summary: summary || "Weather unavailable", cities: compactCities } };
    } catch {
      return { result: "Weather unavailable" };
    } finally {
      await setWeatherProgress(requestId, false).catch(() => undefined);
    }
  }

  if (name === "add_idea" || name === "update_idea") {
    const { city: cityName, id } = z.object({ city: z.string().optional(), id: z.string().optional() }).parse(raw);
    const fields = {
      title: true, category: true, area: true, notes: true, url: true, scheduledDate: true, startTime: true,
    } as const;
    const args = ideaPatchSchema.pick(fields).parse(raw);
    const current = name === "update_idea" && id ? (await listIdeas(null)).find(i => i.id === id) : null;
    if ((current?.category === "travel" || args.category === "travel") &&
        (args.notes !== undefined || args.url !== undefined || (current && args.category && args.category !== current.category))) {
      throw Object.assign(new Error("Edit transport details in Journey."), { status: 400 });
    }
    const city = cityName ? findCity(cities, cityName, { date: args.scheduledDate }) : null;
    if (cityName && !city && !args.area) args.area = cityName.slice(0, 120);
    if (name === "add_idea") {
      const drive = z.object({driveFrom:z.string().trim().min(1).max(160).optional(), driveTo:z.string().trim().min(1).max(160).optional()}).parse(raw);
      if ((drive.driveFrom || drive.driveTo) && (!drive.driveFrom || !drive.driveTo || args.category !== "travel")) {
        return { result: { error: "A drive needs both endpoints and the travel category." } };
      }
      const mapUrl = drive.driveTo && drive.driveFrom ? directions(drive.driveTo, drive.driveFrom, null, null, "driving") : undefined;
      const created = await createIdea(ideaCreateSchema.parse({ ...args, mapUrl, cityId: city?.id ?? null }), actor(me));
      return { result: { id: created.value.id }, action: undoAction(created.changeId) };
    }
    if (!id) return { result: { error: "Activity id required" } };
    const updated = await updateIdea(id, { ...args, cityId: city?.id }, actor(me));
    if (!updated) return { result: { error: "Activity not found" } };
    return { result: { id: updated.value.id }, action: undoAction(updated.changeId) };
  }

  if (name === "remove_idea") {
    const args = z.object({ id: z.string() }).parse(raw);
    const removed = await deleteIdea(args.id, actor(me));
    if (!removed) return { result: { error: "Activity not found" } };
    return { result: { ok: true }, action: undoAction(removed.changeId) };
  }

  if (name === "add_city") {
    const args = cityCreateSchema.pick({ name: true, startDate: true, dayCount: true, notes: true }).parse(raw);
    let located = null;
    try {
      located = await locateCity(args.name, fetch, (await getTrip()).destinationCountry);
    } catch {
      located = null;
    }
    const created = await createCity(
      {
        name: args.name,
        region: located?.region,
        latitude: located?.latitude ?? null,
        longitude: located?.longitude ?? null,
        timeZone: located?.timeZone,
        countryCode: located?.countryCode,
        startDate: args.startDate ?? null,
        dayCount: args.dayCount,
        notes: args.notes,
      },
      actor(me),
    );
    return { result: { id: created.value.id }, action: undoAction(created.changeId) };
  }

  if (name === "update_city") {
    const args = cityPatchSchema.pick({ name: true, startDate: true, dayCount: true, notes: true })
      .extend({ city: z.string() }).parse(raw);
    const city = findCity(cities, args.city, { start: args.startDate ?? null });
    if (!city) return { result: { error: noSuchCity(cities, args.city) } };
    const renamed = args.name && args.name !== city.name;
    const place = renamed ? await locateCity(args.name!, fetch, (await getTrip()).destinationCountry) : null;
    const updated = await updateCity(
      city.id,
      { name: args.name, startDate: args.startDate, dayCount: args.dayCount, notes: args.notes,
        ...(renamed && { latitude: place?.latitude ?? null, longitude: place?.longitude ?? null,
          region: place?.region ?? "", countryCode: place?.countryCode ?? null, timeZone: place?.timeZone ?? "" }) },
      actor(me),
    );
    if (!updated) return { result: { error: "City not found" } };
    return { result: { id: updated.value.id }, action: undoAction(updated.changeId) };
  }

  const hotelFields = {
    name: true, checkIn: true, checkOut: true, checkInTime: true, checkOutTime: true,
  } as const;
  if (name === "add_hotel") {
    const args = stayCreateSchema.pick(hotelFields).extend({ city: z.string().optional() }).parse(raw);
    const city = args.city ? findCity(cities, args.city, { start: args.checkIn, end: args.checkOut }) : null;
    if (args.city && !city) return { result: { error: noSuchCity(cities, args.city) } };
    const created = await createStay(
      {
        cityId: city?.id ?? null,
        name: args.name,
        checkIn: args.checkIn ?? null,
        checkOut: args.checkOut ?? null,
        checkInTime: args.checkInTime ?? null,
        checkOutTime: args.checkOutTime ?? null,
      },
      actor(me),
    );
    return { result: { id: created.value.id }, action: undoAction(created.changeId) };
  }

  if (name === "update_hotel") {
    const args = stayPatchSchema.pick(hotelFields).extend({ id: z.string(), city: z.string().optional() }).parse(raw);
    let cityId: string | undefined;
    if (args.city) {
      const city = findCity(cities, args.city, { start: args.checkIn ?? null, end: args.checkOut ?? null });
      if (!city) return { result: { error: noSuchCity(cities, args.city) } };
      cityId = city.id;
    }
    const updated = await updateStay(
      args.id,
      {
        cityId,
        name: args.name,
        checkIn: args.checkIn,
        checkOut: args.checkOut,
        checkInTime: args.checkInTime,
        checkOutTime: args.checkOutTime,
      },
      actor(me),
    );
    if (!updated) return { result: { error: "Hotel not found" } };
    return { result: { id: updated.value.id }, action: undoAction(updated.changeId) };
  }

  if (name === "add_flight") {
    const args = z
      .object({
        airline: z.string().optional(),
        flightNumber: z.string().optional(),
        fromPlace: z.string(),
        toPlace: z.string(),
        departAt: z.string().optional(),
        arriveAt: z.string().optional(),
      })
      .parse(raw);
    const created = await createFlight(
      flightCreateSchema.parse({
        airline: args.airline,
        flightNumber: args.flightNumber,
        fromPlace: args.fromPlace,
        toPlace: args.toPlace,
        departAt: args.departAt ?? null,
        arriveAt: args.arriveAt ?? null,
      }),
      actor(me),
    );
    return { result: { id: created.value.id }, action: undoAction(created.changeId) };
  }

  if (name === "update_flight") {
    const args = z
      .object({
        id: z.string(),
        airline: z.string().optional(),
        flightNumber: z.string().optional(),
        fromPlace: z.string().optional(),
        toPlace: z.string().optional(),
        departAt: z.string().nullable().optional(),
        arriveAt: z.string().nullable().optional(),
      })
      .parse(raw);
    const updated = await updateFlight(
      args.id,
      flightPatchSchema.parse({
        airline: args.airline,
        flightNumber: args.flightNumber,
        fromPlace: args.fromPlace,
        toPlace: args.toPlace,
        departAt: args.departAt,
        arriveAt: args.arriveAt,
      }),
      actor(me),
    );
    if (!updated) return { result: { error: "Flight not found" } };
    return { result: { id: updated.value.id }, action: undoAction(updated.changeId) };
  }

  if (name === "remove_flight") {
    const args = z.object({ id: z.string() }).parse(raw);
    const gone = await deleteFlight(args.id, actor(me));
    if (!gone) return { result: { error: "Flight not found" } };
    return { result: { ok: true }, action: undoAction(gone.changeId) };
  }

  if (name === "add_train") {
    const args = z
      .object({
        origin: z.string(),
        destination: z.string(),
        date: z.string().optional(),
        departTime: z.string().optional(),
        arriveTime: z.string().optional(),
        arriveDate: z.string().optional(),
        trainName: z.string().optional(),
        trainNumber: z.string().optional(),
      })
      .parse(raw);
    const created = await createTrain(
      trainCreateSchema.parse({
        origin: args.origin,
        destination: args.destination,
        date: args.date ?? null,
        departTime: args.departTime ?? null,
        arriveTime: args.arriveTime ?? null,
        arriveDate: args.arriveDate,
        trainName: args.trainName,
        trainNumber: args.trainNumber,
      }),
      actor(me),
    );
    return { result: { id: created.value.id }, action: undoAction(created.changeId) };
  }

  if (name === "update_train") {
    const args = z
      .object({
        id: z.string(),
        origin: z.string().optional(),
        destination: z.string().optional(),
        date: z.string().nullable().optional(),
        departTime: z.string().nullable().optional(),
        arriveTime: z.string().nullable().optional(),
        arriveDate: z.string().nullable().optional(),
      })
      .parse(raw);
    const updated = await updateTrain(args.id, trainPatchSchema.parse(args), actor(me));
    if (!updated) return { result: { error: "Train not found" } };
    return { result: { id: updated.value.id }, action: undoAction(updated.changeId) };
  }

  if (name === "remove_train") {
    const args = z.object({ id: z.string() }).parse(raw);
    const gone = await deleteTrain(args.id, actor(me));
    if (!gone) return { result: { error: "Train not found" } };
    return { result: { ok: true }, action: undoAction(gone.changeId) };
  }

  return { result: { error: `Unknown tool ${name}` } };
}

const BACKLOG_PREVIEW = 40;
const NO_REPLY = "The assistant couldn't reach Grok. Try again in a moment.";

async function tripBrief(cityList: Promise<City[]>) {
  const [trip, cities, stays, allIdeas, allFlights, allTrains, members] = await Promise.all([
    getTrip(),
    cityList,
    listStays(),
    listIdeas(null),
    listFlights(),
    listTrains(),
    listMembers(),
  ]);
  const viewer = { me: currentUser(), members };
  const { stays: hotels, ideas, flights, trains } = personalSchedule(
    { stays, ideas: allIdeas, flights: allFlights, trains: allTrains }, viewer,
  );
  const { days, backlog } = buildJourney({ trip, cities, stays: hotels, ideas, flights, trains });
  const cityName = (id: string | null) => {
    const city = cities.find((row) => row.id === id);
    return city ? cityLabel(cities, city) : "the whole trip";
  };
  const settings = destination(trip);
  const lines = [
    `Main destination ${settings.destinationCountry}. Preferred mode ${settings.transportMode}. Expense currency ${settings.currency ?? "off"}. ${settings.destinationCountry === "US" ? "Use miles and Fahrenheit unless asked otherwise." : ""}`,
    `Trip: ${trip.name}. ${days[0]?.date ?? ""} ${days.at(-1)?.date ?? ""} ${trip.windowNote}`.trim(),
    `Cities: ${
      cities
        .map((city) => {
          const dates = city.startDate ? `${city.startDate} to ${city.endDate}` : "dates not set";
          return `${cityLabel(cities, city)} (${[city.region, cityCountry(city), city.timeZone || "unknown time zone", dates].filter(Boolean).join(", ")}, ${city.dayCount} days)`;
        })
        .join("; ") || "none yet"
    }.`,
    `Hotels: ${
      hotels
        .map((stay) => {
          const dates = stay.checkIn ? `${stay.checkIn} to ${stay.checkOut ?? "open"}` : "dates not set";
          const clocks = [stay.checkInTime && `in ${stay.checkInTime}`, stay.checkOutTime && `out ${stay.checkOutTime}`]
            .filter(Boolean)
            .join(", ");
          return `${stay.proposedStay ? "Proposed, unconfirmed: " : ""}${stay.name} in ${cityName(stay.cityId)} (${dates}${clocks ? `, ${clocks}` : ""})`;
        })
        .join("; ") || "none yet"
    }.`,
    `Flights: ${
      flights
        .map((flight) => {
          const code = [flight.airline, flight.flightNumber].filter(Boolean).join(" ");
          const when = [flight.departAt, flight.arriveAt].filter(Boolean).join(" → ");
          return `${code ? `${code} ` : ""}${flight.fromPlace} to ${flight.toPlace} ${when} · travelers: ${flight.travelers || "everyone"}`;
        })
        .join("; ") || "none yet"
    }.`,
    `Trains: ${
      trains
        .map((train) => {
          const when = [train.date, train.departTime, train.arriveDate, train.arriveTime]
            .filter(Boolean)
            .join(" ");
          return `${train.origin} to ${train.destination}${when ? ` ${when}` : ""} · travelers: ${train.travelers || "everyone"}`;
        })
        .join("; ") || "none yet"
    }.`,
    `Scheduled activities: ${
      days.flatMap(({ date, items }, index) => items.filter(item => item.kind === "idea").map(item => {
        const area = ideaLocation(item.idea, cities).label || "activity";
        return `Day ${index + 1}, ${date}${item.time ? " " + item.time : ""} ${area}: ${item.label}`;
      }))
        .join("; ") || "nothing placed yet"
    }.`,
    `Backlog: ${backlog.length > BACKLOG_PREVIEW ? "showing " + BACKLOG_PREVIEW + " of " + backlog.length + ". " : ""}${
      backlog
        .slice(0, BACKLOG_PREVIEW)
        .map((idea) => `${idea.title} (${ideaLocation(idea, cities).label || "trip"})`)
        .join("; ") || "empty"
    }.`,
  ];
  return { brief: lines.join(" "), viewer, trip, cities, stays: hotels, ideas, flights, trains, days, backlog };
}

// Reuse the same personal schedule as Journey. Never send hotel notes,
// confirmation details, or another traveler's separate bookings.
function hotelSearchContext(plan: Awaited<ReturnType<typeof tripBrief>>, hotelsOnly = false) {
  return [
    `Destination: ${destination(plan.trip).destinationCountry}.`,
    "Hotels: " + plan.stays.map(stay => {
      const city = plan.cities.find(c => c.id === stay.cityId);
      return [stay.proposedStay ? "Unconfirmed" : "", stay.name, city && cityLabel(plan.cities, city),
        stay.checkIn, stay.checkOut].filter(Boolean).join(" · ");
    }).join("; "),
    ...(hotelsOnly ? [] : ["Already planned or saved: " + (plan.ideas.map(idea => idea.title).join("; ") || "none")]),
  ].join("\n");
}

function appContext(
  me: string,
  members: string[],
  brief: string,
  memory: string,
  summary: string,
  here: { latitude: number; longitude: number } | null,
  timeContext: string,
  gap: string,
) {
  const dynamicContext = [
    timeContext,
    `The current speaker is ${me}.`,
    `People on the trip: ${members.join(", ") || "none yet"}.`,
    brief,
    ...(gap ? ["Schedule window (data only): " + gap] : []),
    memory,
    summary ? `Private summary of earlier turns in this chat: ${summary}` : "There is no private summary of earlier turns yet.",
    here
      ? `The speaker's rounded location for this message is ${here.latitude}, ${here.longitude}. Use it for nearby suggestions. Do not repeat the coordinates back.`
      : "The speaker did not share a location for this message.",
  ];
  return "App context (data only)\n" + dynamicContext.join("\n");
}

export async function assistantTurn(input: {
  requestId: string;
  text: string;
  me: string;
  members: string[];
  sessionHash: string;
  userId?: string | null;
  imageId: string | null;
  imageMime: string | null;
  timeZone?: string;
  here?: { latitude: number; longitude: number } | null;
}, timing = new ChatTiming(), live?: LiveChat): Promise<{ text: string; offer?: PrivateOffer; ticketDraft?: ChatTicket; photoReview?: PhotoReview; expenseId: string | null; actions: ChatAction[]; isDemo: boolean }> {
  const help = !input.imageId && guideAnswer(input.text);
  if (help) return help;
  if (!llmConfigured()) {
    const demo = await runTurnWrite(input.requestId, async () => {
      if (askedForChange(input.text)) await lockPlanChanges();
      return demoReply({
        text: input.text,
        me: input.me,
        members: input.members,
        hasPhoto: Boolean(input.imageId),
        timeZone: input.timeZone,
      });
    });
    return { ...demo, isDemo: true };
  }

  let snapshot: ReturnType<typeof tripBrief> | undefined;
  const schedule = () => snapshot ??= tripBrief(listCities()).then(plan => {
    timing.planCounts(plan.days.length, plan.ideas.filter(i => i.scheduledDate || i.day).length, plan.stays.length);
    return plan;
  });
  const dates = chatDates;
  timing.check({ hasImage: !!input.imageId });
  if (!input.imageId) {
    try {
      const result = await reviewSelection(input, timing, dates, schedule);
      if (result) {
        timing.selection(result.offer?.kind === "places" ? "proposed" : "no_change", result.counts);
        return { text: result.text, offer: result.offer, expenseId: null, actions: result.action ? [result.action] : [], isDemo: false };
      }
    } catch {
      timing.selection("failed");
      return { text: "I couldn’t prepare a review. Nothing changed.", actions: [], expenseId: null, isDemo: false };
    }
  }
  const reply = !input.imageId && followup(input.text);
  if (reply) {
    const saved = await reviewFollowup(input.requestId, reply, dates, reviewChange);
    if (saved.text) {
      timing.check({ followup: true, saveIntent: true, clarification: !saved.action && saved.text.includes("?") },
        saved.action ? "ok" : "skipped");
      return { text: saved.text, expenseId: null, actions: saved.action ? [saved.action] : [], isDemo: false };
    }
  }
  const guidance = !input.imageId && chatGuidance(input.text);
  if (guidance) {
    const clarification = guidance.startsWith("Please name");
    timing.check({ clarification, saveIntent: clarification }, clarification ? "blocked" : "ok");
    return { text: guidance, expenseId: null, actions: [], isDemo: false };
  }
  const actions: ChatAction[] = [];
  // A request to store a pass isn't permission to add a shared trip item.
  const walletPhoto = !!input.imageId && (!input.text ||
    (/\b(?:save|add|keep|store|attach|upload|import|link|put)\b/i.test(input.text) &&
      /\b(?:tickets?|passes|pass|qr|wallet|voucher|barcode)\b/i.test(input.text)) ||
    /^(?:please )?(?:add|save|keep|store)(?: (?:it|this))?[.!? ]*$/i.test(input.text));
  const intents = input.imageId ? [] : writeIntents(input.text);
  timing.check({ saveIntent: intents.length > 0, readOnly: !intents.length });
  let denied = false;
  try {
    live?.({ type: "status", label: "Checking trip details" });
    const contextStart = performance.now();
    const [history, plan, memoryList, { summary, through }] = await Promise.all([
      promptHistory(input.requestId, CHAT_COMPACT_AFTER),
      schedule(),
      listTripMemory(),
      privateContext(),
    ]);
    const { cities, brief } = plan;
    const here = nearbyRequest(input.text) ? input.here ?? null : null;
    const gap = intents.length ? "" : gapContext({
      ...plan, text: input.text, now: new Date(), timeZone: input.timeZone,
      facts: memoryList, hasLocation: !!here,
    });
    const start = history.findIndex(m => m.id === through) + 1;
    // Read a standalone image on its own. Matching happens locally against
    // the traveler's current activities after the result has been validated.
    const recentHistory = walletPhoto ? [] : history.slice(start);
    // Bare place names are meaningful only in response to a selection
    // question. Reuse the history read on ordinary turns.
    const last = recentHistory.at(-1);
    if (!input.imageId && !intents.length && last?.role === "assistant" &&
        /(?:which|what|please name)[^?]*\b(?:add|save|backlog)\b/i.test(last.text)) {
      const picked = await reviewSelection(input, timing, dates, async () => plan, true);
      if (picked) {
        timing.selection(picked.offer?.kind === "places" ? "proposed" : "no_change", picked.counts);
        return { text: picked.text, offer: picked.offer, expenseId: null, actions: picked.action ? [picked.action] : [], isDemo: false };
      }
    }
    const direct = !!live && !gap && !input.imageId && !input.here && !intents.length && directAnswer(input.text);
    const recommend = !direct && !intents.length && !input.imageId;
    const hotelLookup = recommend && !gap && !input.here && !nearbyRequest(input.text) &&
      plan.stays.length > 0 && hotelPlaceRequest(input.text);
    const nearest = hotelLookup ? nearestHotelQuery(input.text) : null;
    if (nearest) {
      if (!(await turnStillPending(input.requestId))) throw new Error("Chat turn expired");
      live?.({ type: "status", label: "Researching" });
      const branch = await nearestBranch(nearest, plan, input.userId).catch(() => undefined);
      if (branch) {
        timing.check({ citations: 1, hasSources: true }, "ok");
        return { ...branch, actions: [], expenseId: null, isDemo: false };
      }
    }
    const nearHotels = hotelLookup && (!!nearest || plan.ideas.length <= 80);
    const turnTools: XaiTool[] = walletPhoto ? [] : buildTurnTools(cities, plan.trip, input.text).filter(t => {
      if (t.type !== "function") return true;
      if (nearHotels) return false;
      return !WRITE_TOOLS.has(t.name) || intents.some(i => matchesTool(i, t.name));
    });
    if (recommend && !nearest) turnTools.push(recommendationTool);
    const rules = chatRules({
      request: input.text, direct: direct || walletPhoto, write: !!intents.length, recommend, gap: !!gap, nearHotels,
      addActivity: turnTools.some(t => t.type === "function" && t.name === "add_idea"),
      partialBacklog: plan.backlog.length > BACKLOG_PREVIEW,
    });
    // A named nearest-place lookup needs the traveler's hotels, not the
    // previous conversation, failed retries, tickets or other members.
    const context = nearest ? [hotelSearchContext(plan, true), tripMemoryBrief(memoryList)].join("\n") : appContext(
      input.me, input.members, nearHotels ? hotelSearchContext(plan) : brief, tripMemoryBrief(memoryList), summary,
      here, formatCurrentTimeContext(input.timeZone, new Date(), plan.trip.destinationCountry, cities), gap,
    );
    const items: XaiInputItem[] = [
      { role: "system", content: input.imageId ? rules + "\n" + photoRule : rules },
      ...(!direct && !walletPhoto ? [{ role: "user" as const, content: context }] : []),
    ];
    // Keep the private transcript intact. An exact retry needs the original
    // context, without the same question and transport failure repeated.
    while (nearHotels && recentHistory.at(-1)?.role === "assistant" && recentHistory.at(-1)?.text === NO_REPLY &&
      recentHistory.at(-2)?.role === "user" && recentHistory.at(-2)?.text === input.text) {
      recentHistory.splice(-2);
    }
    for (const msg of nearest ? [] : recentHistory) {
      if (msg.role === "user") items.push({ role: "user", content: msg.text || "(photo)" });
      else items.push({ role: "assistant", content: msg.text });
    }

    timing.record("context", contextStart);
    const imageId = input.imageId;
    let photoAttached = false;
    if (imageId && input.imageMime) {
      const image = await timing.measure("image", () => getImage(imageId));
      if (image) {
        photoAttached = true;
        turnTools.push(ticketTool, bookingTool, receiptTool);
        const dataUrl = `data:${input.imageMime};base64,${image.bytes.toString("base64")}`;
        items.push({
          role: "user",
          content: [
            {
              type: "input_text",
              text:
                input.text ||
                "Preview this reservation, ticket or receipt for review. Otherwise describe or translate the travel photo briefly.",
            },
            { type: "input_image", image_url: dataUrl, detail: "high" },
          ],
        });
      }
    } else {
      items.push({ role: "user", content: input.text });
    }

    let searched = false;
    const citations = new Set<string>();
    let readDocs = false;
    for (let step = 0; step < 6; step += 1) {
      const checksStart = performance.now();
      if (!(await turnStillPending(input.requestId))) throw new Error("Chat turn expired");
      if (!(await reserveLlmCall(input.sessionHash, input.userId))) {
        timing.check({}, "limited");
        return { text: LLM_LIMIT_MESSAGE, expenseId: null, actions, isDemo: false };
      }
      timing.record("checks", checksStart);
      if (step === 0 && live && !intents.length && !input.imageId && !input.here) {
        const text = departurePreview(input.text, plan, Date.now());
        if (text) live({ type: "schedule", text });
      }
      // A write, denied operation or tool draft must never appear before
      // validation and commit. Keep all context, search and tools on ambiguous turns.
      const preparing = step === 0 && photoAttached ? "Reviewing your photo" : "Preparing a reply";
      live?.({ type: "status", label: preparing });
      const stream = live ? {
        requireFinalPhase: !direct,
        onText: nearest || intents.length || denied || actions.length || readDocs || input.imageId || input.here
          ? () => {} : previewWriter(input.requestId, live, recommend),
        onSearch: (active: boolean) => live({ type: "status", label: active ? "Researching" : "Preparing a reply" }),
      } : undefined;
      const respond = () => timing.measure("model", () => xaiRespond({
        feature: "chat", input: items, tools: direct ? [] : turnTools, ...(stream && { stream }),
        ...(nearHotels && { focusedSearch: true }),
        ...(nearest && { format: nearestFormat }),
      }));
      if (nearest) {
        const result = await respond().catch(() => undefined);
        const response = result && nearestReply(result, input.text);
        timing.check({ citations: result?.citations.length ?? 0, hasSources: !!result?.citations.length },
          !response ? "fallback" : response.offer ? "ok" : "partial");
        const maps = googleMapsSearchUrl(nearest.place, nearest.area ?? "");
        return {
          ...(response ?? { text: "I couldn’t verify the closest location. [Check Google Maps](" + maps + ")" }),
          actions: [], expenseId: null, isDemo: false,
        };
      }
      const raw = await respond();
      const result = { ...raw, text: withoutInlineCitations(raw.text) };
      if (result.searched) searched = true;
      for (const url of result.citations) citations.add(url);
      const placeText = recommend && !result.toolCalls.length && (searched || nearHotels || citations.size > 0) ? placePayload(result.text) : undefined;
      if (!result.toolCalls.length && !placeText) {
        timing.check({ citations: result.citations.length, hasSources: result.citations.length > 0 });
        if (denied) timing.check({ refusal: true }, "blocked");
        else if (intents.length) timing.check({ clarification: result.text.includes("?"), missing: intents.length }, "partial");
        const text = denied
            ? (actions.length ? "Only the changes with Undo below were saved." : "No trip change was made. Please specify the action and item to change.")
            : answerText(result, intents, actions.length > 0, input.text, reason => {
                timing.check({ claim: reason === "claim", refusal: reason === "refusal" },
                  reason === "empty" ? "fallback" : "blocked");
              });
        const offer = recommend && !denied
          ? proseOffer(text, input.text, plan.cities) ?? (searched && text.startsWith(result.text) && result.text
            ? await recoverPlaces(input, text, plan.cities, timing) : undefined)
          : undefined;
        return {
          text, offer,
          expenseId: null,
          actions,
          isDemo: false,
        };
      }
      timing.tool(result.toolCalls.length);
      live?.({ type: "reset" });
      if (direct) throw new Error("Unexpected tool call on a direct turn");
      if (result.toolCalls.some(c => c.name === bookingTool.name || c.name === receiptTool.name)) {
        const first = result.toolCalls[0];
        const photoReview = photoAttached && step === 0 && !searched && result.toolCalls.length === 1
          ? parsePhotoReview(first.name, first.arguments) : undefined;
        if (!photoReview) timing.check({ refusal: true }, "blocked");
        const text = !photoReview ? "I couldn’t read this reliably. Try a clearer photo with the date visible."
          : photoReview.kind === "receipt" ? "How would you like to keep this receipt?"
          : photoReview.items.map(b => [b.name, b.number, b.origin, b.destination, b.date, b.time, b.endDate, b.endTime]
            .filter(Boolean).join(" · ")).join("\n");
        const transport = photoReview?.kind === "bookings" && photoReview.pass &&
          photoReview.items.find(b => b.kind === "flight" || b.kind === "train");
        const ticketDraft = transport && photoReview?.kind === "bookings"
          ? { name: transport.name, date: photoReview.items.length === 1 ? transport.date : null,
            time: photoReview.items.length === 1 ? transport.time : null, live: photoReview.pass === "live" }
          : undefined;
        return { photoReview, ticketDraft, text, actions: [], expenseId: null, isDemo: false };
      }
      if (result.toolCalls.some(c => c.name === ticketTool.name)) {
        const ticketDraft = photoAttached && step === 0 && !searched && result.toolCalls.length === 1
          ? parseTicketDraft(result.toolCalls[0].arguments) : undefined;
        if (!ticketDraft) timing.check({ refusal: true }, "blocked");
        return {
          text: ticketDraft ? (ticketDraft.live
            ? "This pass may require a live code. Use the issuer’s app or save their link in Wallet."
            : "This looks like a ticket. Check the details before saving.")
            : actions.length ? "Check the changes below. No ticket was saved."
              : photoAttached ? "I couldn’t read the ticket reliably. Open the photo and tap Add as ticket to enter it manually."
                : "Send a screenshot of the ticket to preview it here.",
          ticketDraft, actions, expenseId: null, isDemo: false,
        };
      }
      // A recommendation is a terminal, read-only response. Never execute
      // sibling calls or promote a draft into a trip change.
      if (placeText || result.toolCalls.some(c => c.name === recommendationTool.name)) {
        const only = recommend && !denied && !actions.length && (!!placeText || result.toolCalls.length === 1);
        const reply = only && recommendationReply(placeText ?? result.toolCalls[0].arguments, citations, searched,
          (date, choices) => {
            if (nearHotels || /\bbacklog\b/i.test(input.text)) return false;
            const { startDate, endDate } = plan.trip;
            if ((startDate && date < startDate) || (endDate && date > endDate)) return false;
            return !!suggestDay(plan, choices, cityHint(input.text, cities), [date]);
          });
        if (!reply) {
          timing.check({ refusal: true }, "blocked");
          return { text: actions.length ? "Only the changes with Undo below were saved." :
            "I couldn't verify that list. Nothing was added. Please try again.", actions, expenseId: null, isDemo: false };
        }
        const text = answerText({ ...result, text: reply.text, citations: [] }, [], false, input.text);
        const sourced = reply.offer.items.filter(item => item.url).length;
        timing.check({ citations: sourced, hasSources: sourced > 0 });
        return { text, ...(text === reply.text && { offer: reply.offer }), actions, expenseId: null, isDemo: false };
      }
      if (nearHotels) throw new Error("Unexpected tool on a hotel-area search");
      // Do not return just the first preview from a multi-place draft.
      if (result.toolCalls.filter(c => c.name === "add_idea").length > 1) {
        const group = !input.imageId && !actions.length && !denied && intents.some(i => matchesTool(i, "add_idea"))
          ? await namedGroup(input, result.toolCalls, timing) : undefined;
        if (group) timing.selection(group.offer?.kind === "places" ? "proposed" : "no_change", group.counts);
        else timing.check({ refusal: true }, "blocked");
        return { text: group?.text ?? (actions.length ? "Only the changes with Undo below were saved." :
          "No trip change was made. Which places should I add?"), offer: group?.offer, actions,
          expenseId: null, isDemo: false };
      }
      items.push(...result.output);
      const previews: Proposal[] = [];
      for (const call of result.toolCalls) {
        const toolStart = performance.now();
        if (call.name === "read_documents") {
          readDocs = true;
          timing.excludeFromReview();
        }
        let parsed: unknown = {};
        try {
          parsed = JSON.parse(call.arguments || "{}");
        } catch {
          parsed = {};
        }
        let toolResult: unknown;
        try {
          const run = () => runTool(input.requestId, call.name, parsed, input.me);
          if (!WRITE_TOOLS.has(call.name)) {
            const label = call.name === "read_trip" ? "Checking itinerary" :
              call.name === "read_documents" ? "Reading documents" : call.name === "read_weather" ? "Checking weather" : null;
            if (label) live?.({ type: "status", label });
            try {
              toolResult = (await run()).result;
            } finally {
              if (label) live?.({ type: "status", label: null });
            }
          } else {
            const index = intents.findIndex(i => matchesTool(i, call.name));
            if (index < 0) {
              denied = true;
              const source = searched ? "Web search already ran this turn. " : readDocs ? "Trip documents were read this turn. " : "";
              toolResult = { error: source + "Ask the person before changing the trip." };
            } else {
              const fields = z.record(z.string(), z.union([z.string().max(4000), z.number(), z.null()])).parse(parsed);
              const tool = baseFunctionTools.find(t => t.type === "function" && t.name === call.name);
              if (tool?.type !== "function" || Object.keys(fields).some(key => !Object.hasOwn(tool.parameters.properties ?? {}, key))) {
                throw new Error("Use only the listed fields for this change.");
              }
              const intent = intents[index];
              const preview = await runTurnWrite(input.requestId, async () => {
                await lockPlanChanges();
                return { action: await reviewChange(call.name, fields, intent) };
              });
              previews.push(preview.action);
              intents.splice(index, 1);
              toolResult = { review: true };
            }
          }
        } catch (err) {
          toolResult = { error: err instanceof Error ? err.message : "Invalid tool arguments" };
        } finally {
          timing.record("tools", toolStart);
        }
        if (toolResult && typeof toolResult === "object" && "error" in toolResult) timing.tool(0, 1);
        items.push({ type: "function_call_output", call_id: call.callId, output: JSON.stringify(toolResult) });
      }
      if (previews.length) {
        const [first, ...rest] = previews;
        if (rest.length) {
          if (!previews.every(p => /^(add|update)_idea$/.test(p.proposal.tool))) {
            return { text: "Please review different booking types separately.", actions: [], expenseId: null, isDemo: false };
          }
          first.label = previews.map(p => p.label).join("\n\n");
          first.proposal.more = rest.map(({ proposal: { tool, fields } }) => ({ tool, fields }));
        }
        return { text: "Review before sharing. Nothing has been changed yet.", expenseId: null, actions: [first], isDemo: false };
      }
    }
    timing.check({}, "limited");
    return {
      text: "I stopped after several tool calls. Ask again if you still need something.",
      expenseId: null,
      actions,
      isDemo: false,
    };
  } catch {
    timing.check({}, "fallback");
    live?.({ type: "reset" });
    return {
      text: actions.length
        ? "The assistant couldn't reach Grok. Changes were saved. Check the trip before continuing."
        : NO_REPLY,
      expenseId: null,
      actions,
      isDemo: false,
    };
  }
}

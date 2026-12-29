import { projectBooking, withOriginals } from "./bookings";
import { change, detachCityDependents, type Actor, type ChangeWriter } from "./changes";
import {
  CITY_DAYS_MAX,
  type City,
  type CityCreate,
  type CityPatch,
  normalizeIdeaCategory,
  type Idea,
  type IdeaCreate,
  type IdeaPatch,
  type Stay,
  type StayCreate,
  type StayPatch,
  type Trip,
  type TripPatch,
} from "./contract";
import { cityForHotel, type HotelPlace } from "./city-match";
import { addDays, daysBetween } from "./dates";
import { sql } from "./db";
import { documentsFromInput, firstImageId, parseDocuments, type TripDocument } from "./documents";
import { parseFlightWhen } from "./flight-display";
import { newId } from "./ids";
import { overnightArriveDate } from "./train-display";
import { currentTripId } from "./trip-context";

import { destination } from "./destination";

type Row = Record<string, unknown>;

export type Changed<T> = { value: T; changeId: number | null };

function badRequest(message: string): Error {
  return Object.assign(new Error(message), { status: 400 });
}

type CityRow = {
  id: string;
  name: string;
  region: string;
  latitude: number | null;
  longitude: number | null;
  time_zone: string;
  country_code: string | null;
  start_date: string | null;
  day_count: number;
  notes: string;
  sort_order: number;
  is_sample: boolean;
  updated_by: string | null;
};

function mapCity(row: CityRow): City {
  return {
    id: row.id,
    name: row.name,
    region: row.region,
    latitude: row.latitude,
    longitude: row.longitude,
    timeZone: row.time_zone,
    countryCode: row.country_code,
    startDate: row.start_date,
    endDate: row.start_date && row.day_count > 0 ? addDays(row.start_date, row.day_count - 1) : null,
    dayCount: row.day_count,
    notes: row.notes,
    sortOrder: row.sort_order,
    isSample: row.is_sample,
    updatedBy: row.updated_by,
  };
}

const CITY_COLUMNS = `id, name, region, latitude, longitude, country_code, time_zone, start_date::text, day_count, notes, sort_order,
  is_sample, updated_by`;

export async function listCities(): Promise<City[]> {
  const rows = await sql<CityRow>(
    `select ${CITY_COLUMNS} from cities where trip_id = $1 and deleted_at is null
     order by start_date nulls last, sort_order, created_at, id`,
    [currentTripId()],
  );
  return rows.map(mapCity);
}

export async function getCity(id: string): Promise<City | null> {
  const rows = await sql<CityRow>(
    `select ${CITY_COLUMNS} from cities where id = $1 and trip_id = $2 and deleted_at is null`,
    [id, currentTripId()],
  );
  return rows[0] ? mapCity(rows[0]) : null;
}

type StayRow = {
  proposed_stay: boolean | null;
  booking_data: unknown;
  id: string;
  city_id: string | null;
  name: string;
  check_in: string | null;
  check_out: string | null;
  check_in_time: string | null;
  check_out_time: string | null;
  url: string | null;
  map_url: string | null;
  confirmation_url: string | null;
  confirmation_image_id: string | null;
  documents: unknown;
  notes: string;
  updated_by: string | null;
};

const STAYS = `select s.proposed_stay, s.booking_data, s.id, s.city_id, s.name, s.check_in::text, s.check_out::text, s.check_in_time, s.check_out_time, s.url, s.map_url,
    s.confirmation_url, s.confirmation_image_id, s.documents, s.notes, s.updated_by
  from stays s left join cities c on c.id = s.city_id
  where s.deleted_at is null and s.trip_id = $1 and (s.city_id is null or c.deleted_at is null)`;

function mapStay(row: StayRow): Stay {
  return {
    ...(row.proposed_stay && { proposedStay: true }),
    id: row.id,
    cityId: row.city_id,
    name: row.name,
    checkIn: row.check_in,
    checkOut: row.check_out,
    checkInTime: row.check_in_time,
    checkOutTime: row.check_out_time,
    mapUrl: row.map_url,
    updatedBy: row.updated_by,
    ...projectBooking(row),
  };
}

export async function listStays(): Promise<Stay[]> {
  return withOriginals("stay", (await sql<StayRow>(`${STAYS} order by s.check_in nulls last, s.created_at, s.id`, [currentTripId()])).map(mapStay));
}

async function getStay(id: string): Promise<Stay | null> {
  const rows = await sql<StayRow>(`${STAYS} and s.id = $2`, [currentTripId(), id]);
  return rows[0] ? (await withOriginals("stay", [mapStay(rows[0])]))[0] : null;
}

type IdeaRow = {
  booking_data: unknown;
  id: string;
  city_id: string | null;
  category: string;
  needs_type_review: boolean;
  title: string;
  area: string;
  notes: string;
  url: string | null;
  map_url: string | null;
  reservation_url: string | null;
  ticket_url: string | null;
  confirmation_image_id: string | null;
  documents: unknown;
  day: number | null;
  scheduled_date: string | null;
  after_key: string | null;
  start_time: string | null;
  sort_order: number;
  is_sample: boolean;
  created_by: string | null;
  updated_by: string | null;
  score: string | number;
  my_vote: string | number;
};

// Legacy day-only writes and pre-Journey history can still supply a city-relative placement.
const IDEAS = `select i.booking_data, i.id, i.city_id, i.category, i.needs_type_review, i.title, i.area, i.notes, i.url, i.map_url, i.reservation_url,
    i.ticket_url, i.confirmation_image_id, i.documents, case when i.day <= c.day_count then i.day end as day, i.start_time, i.sort_order, i.is_sample,
    coalesce(i.scheduled_date, case when i.day <= c.day_count then c.start_date + (i.day - 1) end)::text as scheduled_date, i.after_key,
    i.created_by, i.updated_by,
    coalesce((select sum(v.vote) from idea_votes v where v.idea_id = i.id), 0) as score,
    coalesce((select v.vote from idea_votes v where v.idea_id = i.id and v.member_id = $1), 0) as my_vote
  from ideas i left join cities c on c.id = i.city_id
  where i.deleted_at is null and i.trip_id = $2 and (i.city_id is null or c.deleted_at is null)`;

function mapIdea(row: IdeaRow): Idea {
  const vote = Number(row.my_vote);
  const mapped = normalizeIdeaCategory(row.category);
  return {
    id: row.id,
    cityId: row.city_id,
    category: mapped.category,
    title: row.title,
    area: row.area,
    notes: row.notes,
    url: row.url,
    mapUrl: row.map_url,
    reservationUrl: row.reservation_url,
    ticketUrl: row.ticket_url,
    confirmationImageId: row.confirmation_image_id,
    documents: parseDocuments(row.documents, row.confirmation_image_id),
    day: row.day,
    scheduledDate: row.scheduled_date,
    afterKey: row.after_key,
    startTime: row.start_time,
    sortOrder: row.sort_order,
    score: Number(row.score),
    myVote: vote === 1 || vote === -1 ? vote : 0,
    createdBy: row.created_by,
    updatedBy: row.updated_by,
    isSample: row.is_sample,
    needsTypeReview: Boolean(row.needs_type_review) || mapped.needsTypeReview,
    ...(mapped.category === "travel" ? projectBooking(row) : {}),
  };
}

/** Calendar order for non-timeline consumers. Journey interleaves flexible items with bookings. */
export async function listIdeas(memberId: string | null): Promise<Idea[]> {
  const rows = await sql<IdeaRow>(
    `select * from (${IDEAS}) x
     order by scheduled_date nulls last, day nulls last, start_time nulls last, sort_order, score desc, title, id`,
    [memberId, currentTripId()],
  );
  return withOriginals("idea", rows.map(mapIdea));
}

export async function getIdea(id: string, memberId: string | null = null): Promise<Idea | null> {
  const rows = await sql<IdeaRow>(`${IDEAS} and i.id = $3`, [memberId, currentTripId(), id]);
  return rows[0] ? (await withOriginals("idea", [mapIdea(rows[0])]))[0] : null;
}

export async function getTrip(): Promise<Trip> {
  const rows = await sql<Trip>(
    `select name, window_note as "windowNote", month, start_date as "startDate", end_date as "endDate",
            destination_country as "destinationCountry", transport_mode as "transportMode", currency from trips where id = $1`,
    [currentTripId()],
  );
  return rows[0] ?? { name: "Trip", windowNote: "", month: null };
}

export async function patchTrip(patch: TripPatch, actor: Actor): Promise<Changed<Trip>> {
  const { changeId } = await change(actor, "plan", async (w) => {
    const changedCountry = patch.destinationCountry &&
      (await w.read("trip", currentTripId()))?.destination_country !== patch.destinationCountry;
    const settings = changedCountry ? destination(patch) : patch;
    await w.update("trip", currentTripId(), {
      name: patch.name,
      window_note: patch.windowNote,
      destination_country: patch.destinationCountry,
      transport_mode: settings.transportMode,
      currency: settings.currency,
      start_date: patch.startDate,
      end_date: patch.endDate,
      month: patch.startDate ? Number(patch.startDate.slice(5, 7)) : patch.startDate === null ? null : patch.month,
    });
    return { summary: "Edited the trip details", result: null };
  });
  return { value: await getTrip(), changeId };
}

function spanDays(start: string, end: string): number {
  const days = daysBetween(start, end) + 1;
  if (days < 1) throw badRequest("The end date is before the start date");
  if (days > CITY_DAYS_MAX) throw badRequest(`A city can be at most ${CITY_DAYS_MAX} days`);
  return days;
}

function cityName(row: Row | null): string {
  return typeof row?.name === "string" ? row.name : "the city";
}

async function liveCity(w: ChangeWriter, id: string): Promise<Row> {
  const row = await w.read("city", id);
  if (!row || row.deleted_at) throw badRequest("That city is no longer on the trip");
  return row;
}

function cityFromRow(row: Row): City {
  return mapCity({
    id: String(row.id),
    name: String(row.name),
    region: String(row.region ?? ""),
    latitude: (row.latitude as number | null) ?? null,
    longitude: (row.longitude as number | null) ?? null,
    time_zone: String(row.time_zone ?? ""),
    country_code: row.country_code as string | null,
    start_date: (row.start_date as string | null) ?? null,
    day_count: Number(row.day_count ?? 0),
    notes: String(row.notes ?? ""),
    sort_order: Number(row.sort_order ?? 0),
    is_sample: Boolean(row.is_sample),
    updated_by: (row.updated_by as string | null) ?? null,
  });
}

async function liveCities(w: ChangeWriter): Promise<City[]> {
  const rows = await w.q<Row>(
    `select ${CITY_COLUMNS} from cities where trip_id = $1 and deleted_at is null
     order by start_date nulls last, sort_order, created_at, id`,
    [currentTripId()],
  );
  return rows.map(cityFromRow);
}

function hotelFromStay(row: {
  name: string;
  notes?: string | null;
  map_url?: string | null;
  url?: string | null;
  check_in?: string | null;
  check_out?: string | null;
}): HotelPlace {
  return {
    name: row.name,
    notes: row.notes ?? "",
    mapUrl: row.map_url ?? null,
    url: row.url ?? null,
    checkIn: row.check_in ?? null,
    checkOut: row.check_out ?? null,
  };
}

async function rehomeStays(w: ChangeWriter, actor: Actor): Promise<number> {
  const cities = await liveCities(w);
  if (cities.length === 0) return 0;
  const stays = await w.q<{
    id: string;
    city_id: string;
    name: string;
    notes: string;
    map_url: string | null;
    url: string | null;
    check_in: string | null;
    check_out: string | null;
  }>(
    `select s.id, s.city_id, s.name, s.notes, s.map_url, s.url, s.check_in::text, s.check_out::text
     from stays s join cities c on c.id = s.city_id and c.deleted_at is null
     where s.deleted_at is null and s.trip_id = $1
     order by s.id`,
    [currentTripId()],
  );
  let moved = 0;
  for (const stay of stays) {
    const next = cityForHotel(cities, hotelFromStay(stay), stay.city_id, { explicit: true });
    if (next === stay.city_id) continue;
    await w.update("stay", stay.id, { city_id: next, updated_by: actor.name });
    moved += 1;
  }
  return moved;
}

function movedHotelsNote(moved: number): string {
  if (moved <= 0) return "";
  return moved === 1 ? ", moved 1 hotel" : `, moved ${moved} hotels`;
}

export async function createCity(input: CityCreate, actor: Actor): Promise<Changed<City>> {
  const id = newId();
  const start = input.startDate ?? null;
  if (!start && input.endDate) throw badRequest("Set a start date too");
  const dayCount = start && input.endDate ? spanDays(start, input.endDate) : (input.dayCount ?? (start ? 1 : 0));
  const { changeId } = await change(actor, "plan", async (w) => {
    const last = await w.q<{ n: number | null }>(
      "select max(sort_order) as n from cities where trip_id = $1 and deleted_at is null",
      [currentTripId()],
    );
    await w.insert("city", id, {
      trip_id: currentTripId(),
      name: input.name,
      region: input.region ?? "",
      latitude: input.latitude ?? null,
      longitude: input.longitude ?? null,
      time_zone: input.timeZone ?? "",
      country_code: input.countryCode ?? null,
      start_date: start,
      day_count: dayCount,
      notes: input.notes ?? "",
      sort_order: input.sortOrder ?? (last[0]?.n ?? 0) + 10,
      is_sample: false,
      updated_by: actor.name,
    });
    const moved = await rehomeStays(w, actor);
    return { summary: `Added ${input.name}${movedHotelsNote(moved)}`, result: null };
  });
  return { value: (await getCity(id))!, changeId };
}

function legacyDay(date: string, start: string | null, days: number): number | null {
  if (!start) return null;
  const day = daysBetween(start, date) + 1;
  return day >= 1 && day <= days ? day : null;
}

/** Recompute day for older clients without moving any Journey date. */
export async function updateCity(id: string, patch: CityPatch, actor: Actor): Promise<Changed<City> | null> {
  const { result, changeId } = await change(actor, "plan", async (w) => {
    const before = await w.read("city", id);
    if (!before || before.deleted_at) return { summary: "", result: false };
    const oldStart = (before.start_date as string | null) ?? null;
    const oldDays = Number(before.day_count);
    const start = patch.startDate === undefined ? oldStart : patch.startDate;
    let days = patch.dayCount ?? oldDays;
    if (patch.endDate) {
      if (!start) throw badRequest("Set a start date too");
      days = spanDays(start, patch.endDate);
    } else if (start && days === 0) days = 1;

    await w.update("city", id, {
      name: patch.name,
      region: patch.region,
      latitude: patch.latitude,
      longitude: patch.longitude,
      time_zone: patch.timeZone,
      country_code: patch.countryCode,
      start_date: start,
      day_count: days,
      notes: patch.notes,
      sort_order: patch.sortOrder,
      is_sample: false,
      updated_by: actor.name,
    });

    const shift = oldStart && start && days !== oldDays ? daysBetween(start, oldStart) : 0;
    let returned = 0;
    if (days !== oldDays || start !== oldStart) {
      const placed = await w.q<{ id: string; day: number | null; scheduled_date: string | null }>(
        `select id, day, scheduled_date::text from ideas where city_id = $1 and trip_id = $2
         and (day is not null or scheduled_date is not null) and deleted_at is null order by id`,
        [id, currentTripId()],
      );
      for (const idea of placed) {
        if (idea.scheduled_date) {
          const day = legacyDay(idea.scheduled_date, start, days);
          if (day !== idea.day) await w.update("idea", idea.id, { day, updated_by: actor.name });
          continue;
        }
        if (idea.day == null || days === oldDays) continue;
        const day = idea.day + shift;
        const fits = day >= 1 && day <= days;
        if (!fits) returned += 1;
        await w.update("idea", idea.id, { day: fits ? day : null, updated_by: actor.name });
      }
    }
    const name = patch.name ?? cityName(before);
    const datesChanged = start !== oldStart || days !== oldDays;
    const placeChanged = Boolean(patch.name || patch.region !== undefined || datesChanged);
    const moved = placeChanged ? await rehomeStays(w, actor) : 0;
    const back = returned > 0 ? `, ${returned} back to the backlog` : "";
    return { summary: `${datesChanged ? "Changed the dates for" : "Edited"} ${name}${back}${movedHotelsNote(moved)}`, result: true };
  });
  if (!result) return null;
  const city = await getCity(id);
  return city ? { value: city, changeId } : null;
}

/** Detach labels without losing bookings, legacy calendar dates, or the backlog. */
export async function deleteCity(id: string, actor: Actor): Promise<{ changeId: number | null } | null> {
  const { result, changeId } = await change(actor, "plan", async (w) => {
    const row = await w.read("city", id);
    if (!row || row.deleted_at) return { summary: "", result: false };
    await detachCityDependents(w, id);
    await w.update("city", id, { deleted_at: new Date().toISOString(), updated_by: actor.name });
    return { summary: `Removed ${cityName(row)}`, result: true };
  });
  return result ? { changeId } : null;
}

function checkStayDates(checkIn: unknown, checkOut: unknown): void {
  if (typeof checkIn === "string" && typeof checkOut === "string" && daysBetween(checkIn, checkOut) < 0) {
    throw badRequest("Check-out is before check-in");
  }
}

function stayDocuments(input: { documents?: TripDocument[]; confirmationImageId?: string | null }): {
  documents: TripDocument[];
  confirmation_image_id: string | null;
} {
  const documents = documentsFromInput(input.documents, input.confirmationImageId);
  return { documents, confirmation_image_id: firstImageId(documents) };
}

export async function createStay(input: StayCreate, actor: Actor): Promise<Changed<Stay>> {
  const id = newId();
  checkStayDates(input.checkIn, input.checkOut);
  const { changeId } = await change(actor, "plan", async (w) => {
    if (input.cityId) await liveCity(w, input.cityId);
    const cities = await liveCities(w);
    const cityId = !input.cityId ? null : cityForHotel(
      cities,
      {
        name: input.name,
        notes: input.notes ?? "",
        mapUrl: input.mapUrl ?? null,
        url: input.url ?? null,
        checkIn: input.checkIn ?? null,
        checkOut: input.checkOut ?? null,
      },
      input.cityId,
      { explicit: true },
    );
    const city = cityId ? await liveCity(w, cityId) : null;
    const attached = stayDocuments(input);
    await w.insert("stay", id, {
      trip_id: currentTripId(),
      city_id: cityId,
      name: input.name,
      proposed_stay: input.proposedStay ?? null,
      check_in: input.checkIn ?? null,
      check_out: input.checkOut ?? null,
      check_in_time: input.checkInTime ?? null,
      check_out_time: input.checkOutTime ?? null,
      url: input.url ?? null,
      map_url: input.mapUrl ?? null,
      confirmation_url: input.confirmationUrl ?? null,
      confirmation_image_id: attached.confirmation_image_id,
      documents: attached.documents,
      notes: input.notes ?? "",
      updated_by: actor.name,
    }, input);
    return { summary: `Added hotel ${input.name}${city ? ` to ${cityName(city)}` : ""}`, result: null };
  });
  return { value: (await getStay(id))!, changeId };
}

export async function updateStay(id: string, patch: StayPatch, actor: Actor): Promise<Changed<Stay> | null> {
  const { result, changeId } = await change(actor, "plan", async (w) => {
    const before = await w.read("stay", id);
    if (!before || before.deleted_at) return { summary: "", result: false };
    if (patch.cityId) await liveCity(w, patch.cityId);
    checkStayDates(
      patch.checkIn === undefined ? before.check_in : patch.checkIn,
      patch.checkOut === undefined ? before.check_out : patch.checkOut,
    );
    const assignedCityId = patch.cityId === undefined ? before.city_id as string | null : patch.cityId;
    const cities = await liveCities(w);
    const cityId = !assignedCityId ? null : cityForHotel(
      cities,
      {
        name: patch.name ?? String(before.name),
        notes: patch.notes ?? String(before.notes ?? ""),
        mapUrl: patch.mapUrl === undefined ? ((before.map_url as string | null) ?? null) : patch.mapUrl,
        url: patch.url === undefined ? ((before.url as string | null) ?? null) : patch.url,
        checkIn: patch.checkIn === undefined ? ((before.check_in as string | null) ?? null) : patch.checkIn,
        checkOut: patch.checkOut === undefined ? ((before.check_out as string | null) ?? null) : patch.checkOut,
      },
      assignedCityId,
      { explicit: true },
    );
    const attached =
      patch.documents !== undefined || patch.confirmationImageId !== undefined
        ? stayDocuments({
            documents: patch.documents,
            confirmationImageId:
              patch.confirmationImageId !== undefined
                ? patch.confirmationImageId
                : ((before.confirmation_image_id as string | null) ?? null),
          })
        : null;
    await w.update("stay", id, {
      city_id: cityId,
      name: patch.name,
      proposed_stay: patch.proposedStay,
      check_in: patch.checkIn,
      check_out: patch.checkOut,
      check_in_time: patch.checkInTime,
      check_out_time: patch.checkOutTime,
      url: patch.url,
      map_url: patch.mapUrl,
      confirmation_url: patch.confirmationUrl,
      confirmation_image_id: attached ? attached.confirmation_image_id : patch.confirmationImageId,
      documents: attached?.documents,
      notes: patch.notes,
      updated_by: actor.name,
    }, patch);
    const moved = cityId !== before.city_id;
    const hotelName = patch.name ?? String(before.name);
    const city = moved ? cities.find((entry) => entry.id === cityId) : null;
    return {
      summary: moved && city ? `Moved hotel ${hotelName} to ${city.name}` : `Edited hotel ${hotelName}`,
      result: true,
    };
  });
  if (!result) return null;
  const stay = await getStay(id);
  return stay ? { value: stay, changeId } : null;
}

export async function deleteStay(id: string, actor: Actor): Promise<{ changeId: number | null } | null> {
  const { result, changeId } = await change(actor, "plan", async (w) => {
    const row = await w.read("stay", id);
    if (!row || row.deleted_at) return { summary: "", result: false };
    await w.update("stay", id, { deleted_at: new Date().toISOString(), updated_by: actor.name });
    return { summary: `Removed hotel ${String(row.name)}`, result: true };
  });
  return result ? { changeId } : null;
}

async function checkDay(w: ChangeWriter, cityId: string | null, day: number | null): Promise<Row | null> {
  if (!cityId) {
    if (day !== null) throw badRequest("Pick a city before placing this on a day");
    return null;
  }
  const city = await liveCity(w, cityId);
  if (day !== null && day > Number(city.day_count)) throw badRequest(`${cityName(city)} has no Day ${day} yet`);
  return city;
}

export async function createIdea(input: IdeaCreate, actor: Actor): Promise<Changed<Idea>> {
  const id = newId();
  const cityId = input.cityId ?? null;
  const { changeId } = await change(actor, "plan", async (w) => {
    const date = input.scheduledDate ?? null;
    const legacy = input.scheduledDate === undefined ? input.day ?? null : null;
    const city = await checkDay(w, cityId, legacy);
    const day = date && city ? legacyDay(date, city.start_date as string | null, Number(city.day_count)) : legacy;
    const last = await w.q<{ n: number | null }>(
      "select max(sort_order) as n from ideas where trip_id = $1 and deleted_at is null",
      [currentTripId()],
    );
    const attached = stayDocuments(input);
    await w.insert("idea", id, {
      trip_id: currentTripId(),
      city_id: cityId,
      category: input.category,
      title: input.title,
      area: input.area ?? "",
      notes: input.notes ?? "",
      url: input.url ?? null,
      map_url: input.mapUrl ?? null,
      reservation_url: input.reservationUrl ?? null,
      ticket_url: input.ticketUrl ?? null,
      confirmation_image_id: attached.confirmation_image_id,
      documents: attached.documents,
      day,
      scheduled_date: date,
      after_key: date && !input.startTime ? input.afterKey ?? null : null,
      start_time: input.startTime ?? null,
      sort_order: input.sortOrder ?? (last[0]?.n ?? 0) + 1,
      is_sample: false,
      needs_type_review: false,
      created_by: actor.name,
      updated_by: actor.name,
    }, input);
    const place = city ? cityName(city) : "the whole trip";
    return { summary: `Added ${input.title} to ${date ?? place}${!date && day ? `, Day ${day}` : ""}`, result: null };
  });
  return { value: (await getIdea(id))!, changeId };
}

/** Flexible peers alone cannot detect a booking that moved to a different day.
 * Check only the selected anchor under the plan lock, using Journey's local dates. */
async function anchorOnDate(w: ChangeWriter, key: string, date: string): Promise<boolean> {
  if (key === "start") return true;
  const [kind, id, phase, extra] = key.split(":");
  if (!id || extra !== undefined) return false;
  if (kind === "idea") {
    const idea = await getIdea(id);
    return !phase && !!idea?.startTime && idea.scheduledDate === date;
  }
  if (kind === "stay") {
    const stay = await getStay(id);
    return (phase === "in" && stay?.checkIn === date) || (phase === "out" && stay?.checkOut === date);
  }
  if ((kind !== "flight" && kind !== "train") || (phase && phase !== "arrival")) return false;
  const leg = await w.read(kind, id);
  if (!leg || leg.deleted_at) return false;
  const departure = kind === "flight" ? parseFlightWhen(leg.depart_at as string | null).date : leg.ride_date as string | null;
  if (!phase) return departure === date;
  const arrival = kind === "flight" ? parseFlightWhen(leg.arrive_at as string | null).date :
    leg.arrive_date ?? overnightArriveDate(departure, leg.depart_time as string | null, leg.arrive_time as string | null);
  return arrival === date && arrival !== departure;
}

/** Validate peers against the same trip snapshot and record the entire move in one undo. */
async function orderSlot(
  w: ChangeWriter, id: string, ids: string[], date: string | null, patch: IdeaPatch,
): Promise<number> {
  if (!date || !ids.includes(id) || new Set(ids).size !== ids.length) {
    throw badRequest("Invalid activity order");
  }
  // change() serializes plan writes. Include the moving row in the date check
  // and resolve legacy city days exactly as the Journey read query does.
  const day = await w.q<Pick<IdeaRow, "id" | "after_key" | "sort_order">>(
    `select i.id, i.after_key, i.sort_order from ideas i
     left join cities c on c.id = i.city_id and c.trip_id = i.trip_id
     where i.trip_id = $1 and i.deleted_at is null and c.deleted_at is null and i.start_time is null
       and coalesce(i.scheduled_date, case when i.day <= c.day_count then c.start_date + (i.day - 1) end) = $2::date`,
    [currentTripId(), date],
  );
  const byId = new Map(day.map(row => [row.id, row]));
  const { expectedOrder: expected, afterKey } = patch;
  if (!afterKey || !await anchorOnDate(w, afterKey, date) || ids.some(key => !byId.has(key)) || (expected && (
    expected.length !== day.length || new Set(expected.map(item => item.id)).size !== day.length ||
    expected.some(item => {
      const row = byId.get(item.id);
      return !row || row.after_key !== item.afterKey || row.sort_order !== item.sortOrder;
    })
  ))) {
    throw Object.assign(new Error("This day changed. Review the latest order and try again."), { status: 409 });
  }
  const peers = ids.filter(key => key !== id).map(key => byId.get(key)!);
  const ranks = new Map(ids.map((key, index) => [key, index + 1]));
  for (const peer of peers) {
    const rank = ranks.get(peer.id)!;
    if (rank !== peer.sort_order) await w.update("idea", peer.id, { sort_order: rank, updated_by: w.actor.name });
  }
  return ranks.get(id)!;
}

export async function updateIdea(
  id: string,
  patch: IdeaPatch,
  actor: Actor,
  memberId: string | null = null,
): Promise<Changed<Idea> | null> {
  const { result, changeId } = await change(actor, "plan", async (w) => {
    const before = await w.read("idea", id);
    if (!before || before.deleted_at) return { summary: "", result: false };
    const oldCity = (before.city_id as string | null) ?? null;
    const cityId = patch.cityId === undefined ? oldCity : patch.cityId;
    const movedCity = cityId !== oldCity;
    const oldDate = before.scheduled_date as string | null;
    const oldDay = before.day as number | null;
    const oldTime = before.start_time as string | null;
    const time = patch.startTime === undefined ? oldTime : patch.startTime;
    let date = oldDate;
    let day = oldDay;
    if (patch.scheduledDate !== undefined) {
      date = patch.scheduledDate;
      day = null;
    } else if (patch.day !== undefined) {
      date = null;
      day = patch.day;
    } else if (!oldDate && oldDay && (movedCity || patch.afterKey !== undefined || patch.slotOrder)) {
      // Resolve a legacy day against its original city before retagging or reordering.
      date = (await getIdea(id))?.scheduledDate ?? null;
      day = null;
    }
    const city = movedCity || date || patch.day ? await checkDay(w, cityId, date ? null : day) : null;
    if (date) day = city ? legacyDay(date, city.start_date as string | null, Number(city.day_count)) : null;
    if ((patch.slotOrder || patch.afterKey) && (oldTime || time || !date)) {
      throw badRequest("Only flexible activities on a date can be reordered");
    }
    const sortOrder = patch.slotOrder ? await orderSlot(w, id, patch.slotOrder, date, patch) : patch.sortOrder;
    const clearAnchor = !date || time || (patch.afterKey === undefined && (date !== oldDate || time !== oldTime));
    const attached =
      patch.documents !== undefined || patch.confirmationImageId !== undefined
        ? stayDocuments({
            documents: patch.documents,
            confirmationImageId:
              patch.confirmationImageId !== undefined
                ? patch.confirmationImageId
                : ((before.confirmation_image_id as string | null) ?? null),
          })
        : null;
    await w.update("idea", id, {
      city_id: cityId,
      category: patch.category,
      title: patch.title,
      area: patch.area,
      notes: patch.notes,
      url: patch.url,
      map_url: patch.mapUrl,
      reservation_url: patch.reservationUrl,
      ticket_url: patch.ticketUrl,
      confirmation_image_id: attached ? attached.confirmation_image_id : patch.confirmationImageId,
      documents: attached?.documents,
      day,
      scheduled_date: date,
      after_key: clearAnchor ? null : patch.afterKey,
      start_time: patch.startTime,
      sort_order: sortOrder,
      is_sample: false,
      needs_type_review: patch.category !== undefined ? false : Boolean(before.needs_type_review),
      updated_by: actor.name,
    }, patch);
    const title = patch.title ?? String(before.title);
    const movedDay = day !== oldDay;
    let summary = `Edited ${title}`;
    if (patch.slotOrder) summary = `Reordered ${title} on ${date}`;
    else if (date !== oldDate) summary = `Moved ${title} to ${date ?? "the backlog"}`;
    else if (movedCity) summary = `Moved ${title} to ${city ? cityName(city) : "the whole trip"}`;
    else if (movedDay) summary = day === null ? `Moved ${title} to the backlog` : `Put ${title} on Day ${day}`;
    return { summary, result: true };
  });
  if (!result) return null;
  const idea = await getIdea(id, memberId);
  return idea ? { value: idea, changeId } : null;
}

export async function deleteIdea(id: string, actor: Actor): Promise<{ title: string; changeId: number | null } | null> {
  const { result, changeId } = await change(actor, "plan", async (w) => {
    const row = await w.read("idea", id);
    if (!row || row.deleted_at) return { summary: "", result: null };
    await w.update("idea", id, { deleted_at: new Date().toISOString(), updated_by: actor.name });
    return { summary: `Removed ${String(row.title)}`, result: String(row.title) };
  });
  return result === null ? null : { title: result, changeId };
}

/** Undo buttons saved in older chat messages point at an idea, not at a change. */
export async function restoreIdea(id: string, actor: Actor): Promise<Changed<Idea> | null> {
  const { changeId } = await change(actor, "plan", async (w) => {
    const row = await w.read("idea", id);
    if (!row || !row.deleted_at) return { summary: "", result: null };
    await w.update("idea", id, { deleted_at: null, updated_by: actor.name });
    return { summary: `Brought back ${String(row.title)}`, result: null };
  });
  const idea = await getIdea(id);
  return idea ? { value: idea, changeId } : null;
}

export async function voteIdea(
  id: string,
  member: { id: string; name: string },
  vote: -1 | 0 | 1,
): Promise<Changed<Idea> | null> {
  const { result, changeId } = await change({ name: member.name, via: "app" }, "vote", async (w) => {
    const idea = await w.read("idea", id);
    if (!idea || idea.deleted_at) return { summary: "", result: false };
    const voteId = `${id}:${member.id}`;
    const existing = await w.read("vote", voteId);
    if (existing) await w.update("vote", voteId, { vote });
    else if (vote !== 0) await w.insert("vote", voteId, { idea_id: id, member_id: member.id, vote });
    const verb = vote === 1 ? "Voted for" : vote === -1 ? "Voted against" : "Cleared a vote on";
    return { summary: `${verb} ${String(idea.title)}`, result: true };
  });
  if (!result) return null;
  const idea = await getIdea(id, member.id);
  return idea ? { value: idea, changeId } : null;
}

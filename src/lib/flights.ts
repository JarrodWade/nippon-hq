import { projectBooking, withOriginals } from "./bookings";
import { change, type Actor } from "./changes";
import type { Flight, FlightCreate, FlightPatch } from "./contract";
import { sql } from "./db";
import { documentsFromInput, parseDocuments } from "./documents";
import { compareFlightsByDeparture } from "./flight-display";
import { newId } from "./ids";
import type { Changed } from "./plan";
import { currentTripId } from "./trip-context";

type FlightRow = {
  booking_data: unknown;
  id: string;
  airline: string;
  flight_number: string;
  from_place: string;
  to_place: string;
  depart_at: string | null;
  arrive_at: string | null;
  confirmation: string;
  confirmation_url: string | null;
  documents: unknown;
  notes: string;
  travelers: string;
  updated_by: string | null;
};

const FLIGHTS = `select booking_data, id, airline, flight_number, from_place, to_place, depart_at, arrive_at, confirmation,
  confirmation_url, documents, notes, travelers, updated_by from flights where deleted_at is null and trip_id = $1`;

function mapFlight(row: FlightRow): Flight {
  return {
    id: row.id,
    airline: row.airline,
    flightNumber: row.flight_number,
    fromPlace: row.from_place,
    toPlace: row.to_place,
    departAt: row.depart_at,
    arriveAt: row.arrive_at,
    travelers: row.travelers,
    updatedBy: row.updated_by,
    ...projectBooking(row),
  };
}

export async function listFlights(): Promise<Flight[]> {
  const rows = await sql<FlightRow>(`${FLIGHTS} order by depart_at nulls last, created_at, id`, [currentTripId()]);
  return withOriginals("flight", rows.map(mapFlight).sort(compareFlightsByDeparture));
}

async function getFlight(id: string): Promise<Flight | null> {
  const rows = await sql<FlightRow>(`${FLIGHTS} and id = $2`, [currentTripId(), id]);
  return rows[0] ? (await withOriginals("flight", [mapFlight(rows[0])]))[0] : null;
}

function label(flight: { airline?: string; flightNumber?: string; fromPlace: string; toPlace: string }): string {
  const code = [flight.airline, flight.flightNumber].filter(Boolean).join(" ");
  return code ? `${code}, ${flight.fromPlace} to ${flight.toPlace}` : `${flight.fromPlace} to ${flight.toPlace}`;
}

export async function createFlight(input: FlightCreate, actor: Actor): Promise<Changed<Flight>> {
  const id = newId();
  const { changeId } = await change(actor, "plan", async (w) => {
    await w.insert("flight", id, {
      trip_id: currentTripId(),
      airline: input.airline ?? "",
      flight_number: input.flightNumber ?? "",
      from_place: input.fromPlace,
      to_place: input.toPlace,
      depart_at: input.departAt ?? null,
      arrive_at: input.arriveAt ?? null,
      confirmation: input.confirmation ?? "",
      confirmation_url: input.confirmationUrl ?? null,
      documents: documentsFromInput(input.documents, null),
      notes: input.notes ?? "",
      travelers: input.travelers ?? "",
      updated_by: actor.name,
    }, input);
    return {
      summary: `Added flight ${label({
        airline: input.airline,
        flightNumber: input.flightNumber,
        fromPlace: input.fromPlace,
        toPlace: input.toPlace,
      })}`,
      result: null,
    };
  });
  return { value: (await getFlight(id))!, changeId };
}

export async function updateFlight(id: string, patch: FlightPatch, actor: Actor): Promise<Changed<Flight> | null> {
  const { result, changeId } = await change(actor, "plan", async (w) => {
    const before = await w.read("flight", id);
    if (!before || before.deleted_at) return { summary: "", result: false };
    await w.update("flight", id, {
      airline: patch.airline,
      flight_number: patch.flightNumber,
      from_place: patch.fromPlace,
      to_place: patch.toPlace,
      depart_at: patch.departAt,
      arrive_at: patch.arriveAt,
      confirmation: patch.confirmation,
      confirmation_url: patch.confirmationUrl,
      documents: patch.documents,
      notes: patch.notes,
      travelers: patch.travelers,
      updated_by: actor.name,
    }, patch);
    return { summary: `Edited flight ${String(before.from_place)} to ${String(before.to_place)}`, result: true };
  });
  if (!result) return null;
  const flight = await getFlight(id);
  return flight ? { value: flight, changeId } : null;
}

export async function deleteFlight(id: string, actor: Actor): Promise<{ changeId: number | null } | null> {
  const { result, changeId } = await change(actor, "plan", async (w) => {
    const row = await w.read("flight", id);
    if (!row || row.deleted_at) return { summary: "", result: false };
    await w.update("flight", id, { deleted_at: new Date().toISOString(), updated_by: actor.name });
    return { summary: `Removed flight ${String(row.from_place)} to ${String(row.to_place)}`, result: true };
  });
  return result ? { changeId } : null;
}

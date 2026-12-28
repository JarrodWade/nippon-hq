import { projectBooking, withOriginals } from "./bookings";
import { change, type Actor } from "./changes";
import type { Train, TrainCreate, TrainPatch } from "./contract";
import { sql } from "./db";
import { documentsFromInput, parseDocuments } from "./documents";
import { newId } from "./ids";
import type { Changed } from "./plan";
import { overnightArriveDate } from "./train-display";
import { currentTripId } from "./trip-context";

type TrainRow = {
  booking_data: unknown;
  id: string;
  origin: string;
  destination: string;
  ride_date: string | Date | null;
  depart_time: string | null;
  arrive_time: string | null;
  arrive_date: string | Date | null;
  seat: string;
  train_name: string;
  train_number: string;
  car: string;
  confirmation: string;
  confirmation_url: string | null;
  documents: unknown;
  notes: string;
  travelers: string;
  updated_by: string | null;
};

const TRAINS = `select booking_data, id, origin, destination, ride_date::text as ride_date, depart_time, arrive_time,
  arrive_date::text as arrive_date, seat, train_name, train_number, car, confirmation, confirmation_url,
  documents, notes, travelers, updated_by from trains where deleted_at is null and trip_id = $1`;

function dateText(value: string | Date | null): string | null {
  if (!value) return null;
  if (value instanceof Date) {
    const y = value.getFullYear();
    const m = String(value.getMonth() + 1).padStart(2, "0");
    const d = String(value.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }
  return String(value).slice(0, 10);
}

function mapTrain(row: TrainRow): Train {
  return {
    id: row.id,
    origin: row.origin,
    destination: row.destination,
    date: dateText(row.ride_date),
    departTime: row.depart_time,
    arriveTime: row.arrive_time,
    arriveDate: dateText(row.arrive_date),
    seat: row.seat,
    trainName: row.train_name,
    trainNumber: row.train_number,
    car: row.car,
    travelers: row.travelers,
    updatedBy: row.updated_by,
    ...projectBooking(row),
  };
}

export async function listTrains(): Promise<Train[]> {
  const rows = await sql<TrainRow>(`${TRAINS} order by ride_date nulls last, depart_time nulls last, created_at, id`, [
    currentTripId(),
  ]);
  return withOriginals("train", rows.map(mapTrain));
}

async function getTrain(id: string): Promise<Train | null> {
  const rows = await sql<TrainRow>(`${TRAINS} and id = $2`, [currentTripId(), id]);
  return rows[0] ? (await withOriginals("train", [mapTrain(rows[0])]))[0] : null;
}

function label(train: { origin: string; destination: string }): string {
  return `${train.origin} to ${train.destination}`;
}

export async function createTrain(input: TrainCreate, actor: Actor): Promise<Changed<Train>> {
  const id = newId();
  const { changeId } = await change(actor, "plan", async (w) => {
    await w.insert("train", id, {
      trip_id: currentTripId(),
      origin: input.origin,
      destination: input.destination,
      ride_date: input.date ?? null,
      depart_time: input.departTime ?? null,
      arrive_time: input.arriveTime ?? null,
      arrive_date: input.arriveDate ?? overnightArriveDate(input.date ?? null, input.departTime ?? null, input.arriveTime ?? null),
      seat: input.seat ?? "",
      train_name: input.trainName ?? "",
      train_number: input.trainNumber ?? "",
      car: input.car ?? "",
      confirmation: input.confirmation ?? "",
      confirmation_url: input.confirmationUrl ?? null,
      documents: documentsFromInput(input.documents, null),
      notes: input.notes ?? "",
      travelers: input.travelers ?? "",
      updated_by: actor.name,
    }, input);
    return { summary: `Added train ${label(input)}`, result: null };
  });
  return { value: (await getTrain(id))!, changeId };
}

export async function updateTrain(id: string, patch: TrainPatch, actor: Actor): Promise<Changed<Train> | null> {
  const { result, changeId } = await change(actor, "plan", async (w) => {
    const before = await w.read("train", id);
    if (!before || before.deleted_at) return { summary: "", result: false };
    await w.update("train", id, {
      origin: patch.origin,
      destination: patch.destination,
      ride_date: patch.date,
      depart_time: patch.departTime,
      arrive_time: patch.arriveTime,
      arrive_date: patch.arriveDate,
      seat: patch.seat,
      train_name: patch.trainName,
      train_number: patch.trainNumber,
      car: patch.car,
      confirmation: patch.confirmation,
      confirmation_url: patch.confirmationUrl,
      documents: patch.documents,
      notes: patch.notes,
      travelers: patch.travelers,
      updated_by: actor.name,
    }, patch);
    return { summary: `Edited train ${String(before.origin)} to ${String(before.destination)}`, result: true };
  });
  if (!result) return null;
  const train = await getTrain(id);
  return train ? { value: train, changeId } : null;
}

export async function deleteTrain(id: string, actor: Actor): Promise<{ changeId: number | null } | null> {
  const { result, changeId } = await change(actor, "plan", async (w) => {
    const row = await w.read("train", id);
    if (!row || row.deleted_at) return { summary: "", result: false };
    await w.update("train", id, { deleted_at: new Date().toISOString(), updated_by: actor.name });
    return { summary: `Removed train ${String(row.origin)} to ${String(row.destination)}`, result: true };
  });
  return result ? { changeId } : null;
}

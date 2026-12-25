import { createHash } from "node:crypto";
import { z } from "zod";
import { groupPlanChanges, type Actor } from "./changes";
import {
  CITY_DAYS_MAX, cityCreateSchema, cityPatchSchema, flightCreateSchema, ideaCreateSchema,
  importItemSchema, stayCreateSchema, trainCreateSchema, tripPatchSchema, type City, type ImportItem,
} from "./contract";
import { daysBetween, isCalendarDate, tripDateContext, type ImportDateContext } from "./dates";
import { transaction } from "./db";
import { attachTripDocumentIfClear } from "./document-attach";
import { categoryForImportItems, DOCUMENT_CATEGORIES } from "./document-category";
import { sameFlightBooking } from "./flight-display";
import { createFlight, listFlights } from "./flights";
import { activityDay, bookingDates, expandedDates, IMPORT_FILE_MAX, importStops } from "./import-itinerary";
import { createCity, createIdea, createStay, getTrip, listCities, patchTrip, updateCity } from "./plan";
import { overnightArriveDate, sameTrainBooking } from "./train-display";
import { trainDateFromWhen, trainTimeFromWhen } from "./train-import";
import { createTrain, listTrains } from "./trains";
import { currentTripId, currentUser } from "./trip-context";
import { getTripDocument, updateTripDocument } from "./trip-documents";
import { locateCity } from "./weather/geocode";

export const importSaveSchema = z.object({
  documentIds: z.array(z.string().min(1).max(100)).min(1).max(IMPORT_FILE_MAX),
  waiting: z.boolean(),
  leaveCategory: z.enum(DOCUMENT_CATEGORIES).nullish(),
  items: z.array(importItemSchema).max(20),
  approved: z.array(z.string().max(100)).max(21),
});
type ImportSave = z.infer<typeof importSaveSchema>;

function calendar(value: string | null) {
  return value && isCalendarDate(value) ? value : null;
}

async function saveItems(items: ImportItem[], assigned: Map<number, City>, actor: Actor, dates: ImportDateContext) {
  const flights = items.some(item => item.kind === "flight") ? await listFlights() : [];
  const trains = items.some(item => item.kind === "train") ? await listTrains() : [];
  for (const [index, item] of items.entries()) {
    const city = assigned.get(index);
    const url = item.url && /^https?:\/\//i.test(item.url) ? item.url : null;
    const booking = {
      confirmation: item.confirmation ?? "", confirmationUrl: url, travelers: item.travelers ?? "", notes: item.notes,
    };
    if (item.kind === "flight") {
      const input = flightCreateSchema.parse({
        ...booking, airline: item.airline ?? "", flightNumber: item.flightNumber ?? "",
        fromPlace: item.fromPlace || item.title, toPlace: item.toPlace || "TBD",
        departAt: item.departAt, arriveAt: item.arriveAt,
      });
      if (!flights.some(existing => sameFlightBooking(existing, input))) {
        flights.push((await createFlight(input, actor)).value);
      }
    } else if (item.kind === "train") {
      const date = trainDateFromWhen(item.departAt, dates) ?? calendar(item.checkIn);
      const departTime = trainTimeFromWhen(item.departAt);
      const arriveTime = trainTimeFromWhen(item.arriveAt);
      const input = trainCreateSchema.parse({
        ...booking, origin: item.fromPlace || item.title, destination: item.toPlace || "TBD",
        date, departTime, arriveTime,
        arriveDate: trainDateFromWhen(item.arriveAt, dates) ?? overnightArriveDate(date, departTime, arriveTime),
        seat: item.seat ?? "", trainName: item.trainName ?? "", trainNumber: item.trainNumber ?? "", car: item.car ?? "",
      });
      if (!trains.some(existing => sameTrainBooking(existing, input))) {
        trains.push((await createTrain(input, actor)).value);
      }
    } else if (item.kind === "hotel") {
      await createStay(stayCreateSchema.parse({
        cityId: city?.id, name: item.title.slice(0, 160), checkIn: calendar(item.checkIn),
        checkOut: calendar(item.checkOut), url, confirmationUrl: url, notes: item.notes,
      }), actor);
    } else {
      await createIdea(ideaCreateSchema.parse({
        cityId: city?.id ?? null, day: activityDay(city, item), category: item.category ?? "events",
        title: item.title.slice(0, 200), area: item.area ?? "", notes: item.notes, url,
      }), actor);
    }
  }
}

export async function saveImport(input: ImportSave) {
  const { items, approved, documentIds } = input;
  const tripId = currentTripId();
  const actor: Actor = { name: currentUser().name, via: "app" };
  const hash = createHash("sha256").update(JSON.stringify({
    ...input, documentIds: [...documentIds].sort(), approved: [...approved].sort(),
  })).digest("hex");
  // Resolve coordinates before acquiring the history lock. Recompute stops inside it.
  const picked = items.map(() => true);
  const planned = importStops(items, picked, await listCities(), {});
  const places = new Map<string, Awaited<ReturnType<typeof locateCity>>>();
  for (const [key, stop] of planned.stops) {
    if (!stop.city && approved.includes(key)) places.set(key, await locateCity(stop.name));
  }
  return transaction(async (q) => {
    const { result: prior, changeId } = await groupPlanChanges(actor, "Imported trip details", async () => {
      const [receipt] = await q<{ change_id: string | null }>(
        "select change_id from import_saves where trip_id = $1 and request_hash = $2", [tripId, hash],
      );
      if (receipt) return { changeId: receipt.change_id === null ? null : Number(receipt.change_id) };

      const category = categoryForImportItems(items) ?? input.leaveCategory;
      for (const id of documentIds) {
        const doc = await getTripDocument(id);
        if (!doc || (input.waiting && doc.status !== "waiting")) {
          throw Object.assign(new Error("These documents changed. Reopen the review."), { status: 409 });
        }
        if (items.length > 0) await attachTripDocumentIfClear(id, actor);
        const updated = await updateTripDocument(id, { status: "kept", category: category ?? undefined });
        if (!updated) throw Object.assign(new Error("Document not found"), { status: 404 });
      }

      const assigned = new Map<number, City>();
      const { stops } = importStops(items, picked, await listCities(), {});
      for (const [key, stop] of stops) {
        let city = stop.city;
        const dates = expandedDates(city, stop.dates, city?.dayCount);
        const range = dates && daysBetween(dates.startDate, dates.endDate) < CITY_DAYS_MAX ? dates : null;
        if (!city) {
          if (!approved.includes(key)) throw Object.assign(new Error("Approve the new city first"), { status: 400 });
          const place = places.get(key);
          city = (await createCity(cityCreateSchema.parse({
            name: stop.name, ...range, latitude: place?.latitude, longitude: place?.longitude,
            region: place?.region, timeZone: place?.timeZone,
          }), actor)).value;
        } else if (range && approved.includes(key)) {
          const updated = await updateCity(city.id, cityPatchSchema.parse(range), actor);
          if (!updated) throw Object.assign(new Error("City not found"), { status: 404 });
          city = updated.value;
        }
        for (const index of stop.indexes) assigned.set(index, city);
      }
      const currentTrip = await getTrip();
      if (approved.includes("trip")) {
        const range = expandedDates(currentTrip, items.flatMap(bookingDates));
        if (range) await patchTrip(tripPatchSchema.parse(range), actor);
      }
      const dates = tripDateContext({
        cities: await listCities(),
        tripMonth: currentTrip.month,
        tripStartDate: currentTrip.startDate,
        tripEndDate: currentTrip.endDate,
      });
      await saveItems(items, assigned, actor, dates);
      return null;
    });
    if (prior) return prior;
    await q("insert into import_saves (trip_id, request_hash, change_id) values ($1, $2, $3)", [tripId, hash, changeId]);
    return { changeId };
  });
}

import { publicActivity } from "./import-privacy";
import { afterAiResponse, isAiPilotActive } from "./ai-health";
import { observeReview, type ImportObservation } from "./ai-import-review";
import { scheduleOnly } from "./import-recommendations";
import { repeatedStayPlan } from "./import-booking";
import { publishSources, readApprovedSources } from "./import-sources";
import { newId } from "./ids";
import { audit } from "./document-audit";
import { createHash } from "node:crypto";
import { z } from "zod";
import { groupPlanChanges, type Actor } from "./changes";
import {
  CITY_DAYS_MAX,
  cityCreateSchema,
  cityPatchSchema,
  flightCreateSchema,
  ideaCreateSchema,
  importItemSchema,
  stayCreateSchema,
  trainCreateSchema,
  tripPatchSchema,
  type City,
  type ImportItem,
} from "./contract";
import { daysBetween, isCalendarDate, tripDateContext, type ImportDateContext } from "./dates";
import { transaction } from "./db";
import { attachDocumentToCreatedTargets, type CreatedAttachmentTarget } from "./document-links";
import { categoryForImportItems, DOCUMENT_CATEGORIES } from "./document-category";
import { bookingItem } from "./import-booking";
import { reviewedBooking, saveBooking } from "./import-reservation";
import { listMembers } from "./store";
import { createFlight, listFlights } from "./flights";
import {
  bookingDates,
  expandedDates,
  IMPORT_FILE_MAX,
  IMPORT_ITEM_MAX,
  importStops,
  rangeCrossesAnotherCity,
} from "./import-itinerary";
import { importedDrive } from "./import-intent";
import { directions } from "./journey-places";
import { createCity, createIdea, createStay, getTrip, listCities, listIdeas, listStays, patchTrip, updateCity } from "./plan";
import { googleMapsSearchUrl } from "./places/links";
import { overnightArriveDate } from "./train-display";
import { trainDateFromWhen, trainTimeFromWhen } from "./train-import";
import { createTrain, listTrains } from "./trains";
import { currentTripId, currentUser } from "./trip-context";
import { WAITING_DOCUMENT_MAX, getTripDocument, listTripDocuments, saveDocumentExtraction, updateTripDocument } from "./trip-documents";
import { locateCity } from "./weather/geocode";

const deferredDocSchema = z.object({
  id: z.string().min(1).max(100),
  note: z.string().max(240).optional(),
});

const reviewRows = z.array(z.object({
  id: z.string().min(1).max(100),
  startedAt: z.string().nullable(),
  count: z.number().int().positive().max(IMPORT_ITEM_MAX),
  indexes: z.array(z.number().int().nonnegative()).min(1).max(IMPORT_ITEM_MAX),
})).max(WAITING_DOCUMENT_MAX).optional();

export const importSaveSchema = z.object({
  // The inbox is already stored. Only fresh uploads have the eight-file cap.
  keepWaiting: reviewRows,
  ignoredRows: reviewRows,
  documentIds: z.array(z.string().min(1).max(100)).min(1).max(WAITING_DOCUMENT_MAX),
  leaveDocumentIds: z.array(z.string().min(1).max(100)).max(WAITING_DOCUMENT_MAX).optional(),
  deferredDocuments: z.array(deferredDocSchema).max(IMPORT_FILE_MAX).optional(),
  waiting: z.boolean(),
  shareOriginals: z.array(z.string().max(100)).max(IMPORT_FILE_MAX).optional(),
  leaveCategory: z.enum(DOCUMENT_CATEGORIES).nullish(),
  items: z.array(importItemSchema.extend({ scheduleOnly: z.boolean().optional() })).max(IMPORT_ITEM_MAX),
  approved: z.array(z.string().max(100)).max(25),
});
type ImportSave = z.infer<typeof importSaveSchema>;

const CLOCK_TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

function calendar(value: string | null) {
  return value && isCalendarDate(value) ? value : null;
}

function clockTime(value: string | null | undefined) {
  return value && CLOCK_TIME_RE.test(value) ? value : null;
}

async function saveItems(
  items: ImportSave["items"],
  assigned: Map<number, City>,
  actor: Actor,
  dates: ImportDateContext,
  runId: string,
  sources: string[],
  observation?: ImportObservation,
): Promise<Map<string, CreatedAttachmentTarget[]>> {
  const cities = await listCities();
  const members = await listMembers();
  const exactInBatch = new Map<string, string>();
  const flights = items.some((item) => item.kind === "flight") ? await listFlights() : [];
  const trains = items.some((item) => item.kind === "train") ? await listTrains() : [];
  const stays = items.some(item => item.kind === "hotel") ? await listStays() : [];
  const ideas = items.some(item => item.kind === "idea") ? await listIdeas(null) : [];
  const transport = ideas.filter(row => row.category === "travel");
  const targetsByDoc = new Map<string, CreatedAttachmentTarget[]>();

  const recordTarget = (item: ImportItem, target: CreatedAttachmentTarget) => {
    for (const docId of [item.sourceDocumentId, item.attachmentDocumentId]) {
      if (!docId) continue;
      const list = targetsByDoc.get(docId) ?? [];
      if (!list.some(t => t.id === target.id && t.kind === target.kind && t.reservationId === target.reservationId)) list.push(target);
      targetsByDoc.set(docId, list);
    }
  };

  for (const [index, item] of items.entries()) {
    const recordSave = async (targetKind: "train" | "flight" | "stay" | "idea", targetId: string, reused = false) => {
      if (reused) observation?.reused.add(index);
      for (const id of item.sourceDocumentId ? [item.sourceDocumentId, item.attachmentDocumentId] : sources) {
        if (!id) continue;
        await audit(id, reused ? "reused" : "created", { runId, index, targetKind, targetId, items: [item] });
      }
    };
    const city = assigned.get(index);
    const location = city ? null : item.city?.trim();
    const url = item.url && /^https?:\/\//i.test(item.url) ? item.url : null;
    const booking = bookingItem(item) ? reviewedBooking(item, members) : undefined;
    if (!booking && (item.targetId || item.reservation || item.participantIds !== undefined)) {
      throw Object.assign(new Error("Activities are shared. Check the selected type."), { status: 400 });
    }

    if (item.kind === "flight") {
      const input = flightCreateSchema.parse({
        ...booking,
        airline: item.airline ?? "",
        flightNumber: item.flightNumber ?? "",
        fromPlace: item.fromPlace || "TBD",
        toPlace: item.toPlace || "TBD",
        departAt: item.departAt,
        arriveAt: item.arriveAt,
      });
      const saved = await saveBooking(flights, item, booking!, cities, members, actor,
        async () => (await createFlight(input, actor)).value, exactInBatch);
      await recordSave("flight", saved.id, saved.reused);
      if (!item.scheduleOnly) recordTarget(item, { ...saved, kind: "flight", confirmation: booking?.reservation.confirmation, label: [input.airline, input.flightNumber,
        input.fromPlace + " → " + input.toPlace].filter(Boolean).join(" · ") });
    } else if (item.kind === "train") {
      const date = trainDateFromWhen(item.departAt, dates) ?? calendar(item.checkIn);
      const departTime = trainTimeFromWhen(item.departAt);
      const arriveTime = trainTimeFromWhen(item.arriveAt);
      const input = trainCreateSchema.parse({
        ...booking,
        origin: item.fromPlace || "TBD",
        destination: item.toPlace || "TBD",
        date,
        departTime,
        arriveTime,
        arriveDate: trainDateFromWhen(item.arriveAt, dates) ?? (arriveTime ? overnightArriveDate(date, departTime, arriveTime) : null),
        trainName: item.trainName ?? "",
        trainNumber: item.trainNumber ?? "",
      });
      const saved = await saveBooking(trains, item, booking!, cities, members, actor,
        async () => (await createTrain(input, actor)).value, exactInBatch);
      await recordSave("train", saved.id, saved.reused);
      recordTarget(item, { ...saved, kind: "train", label: input.origin + " → " + input.destination });
    } else if (item.kind === "hotel") {
      const input = stayCreateSchema.parse({
        proposedStay: item.proposedStay,
        cityId: city?.id ?? null,
        mapUrl: googleMapsSearchUrl(item.title, city?.name ?? location ?? ""),
        name: item.title.slice(0, 160),
        checkIn: calendar(item.checkIn),
        checkOut: calendar(item.checkOut),
        checkInTime: clockTime(item.checkInTime),
        checkOutTime: clockTime(item.checkOutTime),
        ...booking,
      });
      const saved = await saveBooking(stays, { ...item, city: city?.name ?? location ?? null }, booking!, cities, members, actor,
        async () => (await createStay(input, actor)).value, exactInBatch);
      await recordSave("stay", saved.id, saved.reused);
      recordTarget(item, { ...saved, kind: "stay", label: input.name });
    } else {
      const drive = importedDrive(item);
      const mapUrl = drive ? directions(drive.to, drive.from, null, null, "driving") : null;
      const input = ideaCreateSchema.parse({
        mapUrl,
        cityId: city?.id ?? null,
        scheduledDate: calendar(item.checkIn) ?? calendar(item.departAt?.slice(0, 10) ?? null),
        startTime: clockTime(item.startTime) ?? clockTime(trainTimeFromWhen(item.departAt)),
        category: item.category ?? "events",
        title: item.title.slice(0, 200),
        area: [item.area, location && !item.area?.includes(location) && location].filter(Boolean).join(", ").slice(0, 120),
        ...(booking ?? { notes: item.notes, url }),
      });
      if (booking) {
        const saved = await saveBooking(transport,
          { ...item, area: input.area ?? null }, booking, cities, members, actor,
          async () => (await createIdea(input, actor)).value, exactInBatch);
        await recordSave("idea", saved.id, saved.reused);
        recordTarget(item, { ...saved, kind: "idea", label: input.title });
        continue;
      }
      const existing = ideas.find(row => row.title === input.title &&
        row.cityId === input.cityId && row.area === input.area && row.category === input.category &&
        row.scheduledDate === input.scheduledDate && row.startTime === input.startTime &&
        row.notes === input.notes && row.url === url && (!mapUrl || mapUrl === row.mapUrl));
      const created = existing ?? (await createIdea(input, actor)).value;
      if (!existing) ideas.push(created);
      await recordSave("idea", created.id, Boolean(existing));
      recordTarget(item, {
        kind: "idea",
        id: created.id,
        label: created.title,
      });
    }
  }

  return targetsByDoc;
}

export async function saveImport(input: ImportSave, form?: FormData) {
  if (!isAiPilotActive() || !input.items.length) return commitImport(input, form);
  // In a mixed batch, a document with only dismissed rows was not imported.
  const observed = input.ignoredRows?.length ? {
    items: input.items,
    documentIds: input.documentIds.filter(id => input.items.some(item => item.sourceDocumentId === id)),
  } : input;
  const observation: ImportObservation = { originals: new Map(), reused: new Set() };
  const result = await commitImport(input, form, observation).catch(async error => {
    await afterAiResponse(() => observeReview(observed, observation, { error }));
    throw error;
  });
  await afterAiResponse(() => observeReview(observed, observation));
  return result;
}

async function commitImport(input: ImportSave, form?: FormData, observation?: ImportObservation) {
  const { approved } = input;
  let { items, documentIds } = input;
  items = items.map(item => item.kind === "flight" && item.scheduleOnly ? scheduleOnly(item) : publicActivity(item));
  if (items.some((item, index) => items.slice(0, index).some(other => repeatedStayPlan(item, other)))) {
    throw Object.assign(new Error("Choose one copy of each repeated stay before saving."), { status: 400 });
  }
  for (const item of items) {
    if (item.kind !== "hotel" || !item.yearRequired) continue;
    if (!calendar(item.checkIn) || !calendar(item.checkOut) || item.checkIn! >= item.checkOut!) {
      throw Object.assign(new Error("Confirm the year or enter both stay dates before saving."), { status: 400 });
    }
  }
  const draft = documentIds.some(id => id.startsWith("preview:"));
  const keep = new Map(input.keepWaiting?.map(entry => [entry.id, entry]));
  const ignored = new Map(input.ignoredRows?.map(entry => [entry.id, entry]));
  if ((keep.size || ignored.size) && (!input.waiting || draft ||
      keep.size !== (input.keepWaiting?.length ?? 0) || ignored.size !== (input.ignoredRows?.length ?? 0) ||
      input.leaveDocumentIds?.length || input.deferredDocuments?.length ||
      [...keep.keys()].some(id => !items.some(item => item.sourceDocumentId === id)))) {
    throw Object.assign(new Error("Check the remaining documents and reopen review."), { status: 400 });
  }
  if (ignored.size && (
    new Set(documentIds).size !== documentIds.length ||
    [...ignored.keys()].some(id => !documentIds.includes(id)) ||
    documentIds.some(id => !ignored.has(id) && !items.some(item => item.sourceDocumentId === id)) ||
    items.some(item => !item.sourceDocumentId || (item.attachmentDocumentId && ignored.has(item.attachmentDocumentId)))
  )) {
    throw Object.assign(new Error("Check the ignored plans and reopen review."), { status: 400 });
  }
  const share = input.shareOriginals ?? [];
  if ((draft && (documentIds.length > IMPORT_FILE_MAX || input.waiting || input.leaveDocumentIds?.length || input.deferredDocuments?.length ||
      !documentIds.every(id => /^preview:[0-9a-f-]{36}:\d+$/.test(id)) ||
      items.some(item => !item.sourceDocumentId || item.attachmentDocumentId) ||
      (!items.length && !share.length))) ||
      share.some(id => !draft || !documentIds.includes(id))) {
    throw Object.assign(new Error("Review the selected originals again."), { status: 400 });
  }
  const sources = await readApprovedSources(form, share);
  if (items.some(item => (item.sourceDocumentId && !documentIds.includes(item.sourceDocumentId)) ||
    (item.attachmentDocumentId && !item.sourceDocumentId))) {
    throw Object.assign(new Error("Check the source documents and reopen the review."), { status: 400 });
  }
  const runId = newId();
  const reviewed = new Set<string>();
  let leaveDocumentIds = input.leaveDocumentIds ?? [];
  const deferredDocuments = input.deferredDocuments ?? [];
  const tripId = currentTripId();
  const actor: Actor = { name: currentUser().name, via: "app" };
  const hash = createHash("sha256")
    .update(
      JSON.stringify({
        ...input,
        reviewer: currentUser().id,
        documentIds: [...documentIds].sort(),
        leaveDocumentIds: [...leaveDocumentIds].sort(),
        approved: [...approved].sort(),
      }),
    )
    .digest("hex");

  // Resolve coordinates before acquiring the history lock. Recompute stops inside it.
  const picked = items.map(() => true);
  const planned = importStops(items, picked, await listCities(), {});
  const places = new Map<string, Awaited<ReturnType<typeof locateCity>>>();
  const { destinationCountry } = await getTrip();
  for (const [key, stop] of planned.stops) {
    if (!stop.city && approved.includes(key)) {
      places.set(key, await locateCity(stop.name, fetch, destinationCountry));
    }
  }

  return transaction(async (q) => {
    const { result: prior, changeId } = await groupPlanChanges(actor, "Imported trip details", async () => {
      const [receipt] = await q<{ change_id: string | null }>(
        "select change_id from import_saves where trip_id = $1 and request_hash = $2",
        [tripId, hash],
      );
      if (receipt) return { changeId: receipt.change_id === null ? null : Number(receipt.change_id) };

      if (draft) {
        ({ items, documentIds, leaveDocumentIds } = await publishSources(items, sources));
      }

      // Verify every document we are acting on still exists and is waiting (when reviewing folder).
      const hasPerDocTracking =
        ignored.size > 0 ||
        items.some((item) => Boolean(item.sourceDocumentId)) ||
        leaveDocumentIds.length > 0 ||
        deferredDocuments.length > 0;

      const appliedDocIds = new Set<string>();
      const skippedDocIds = new Set<string>(leaveDocumentIds);
      const deferredById = new Map<string, string | undefined>();
      for (const entry of deferredDocuments) {
        deferredById.set(entry.id, entry.note);
      }

      if (hasPerDocTracking) {
        for (const item of items) {
          if (item.sourceDocumentId) appliedDocIds.add(item.sourceDocumentId);
        }
        // A reviewed attachment must belong to this same inbound message on this trip.
        // Other attachments can be unrelated or still reading. Leave them alone.
        if (items.some(item => item.attachmentDocumentId)) {
          const docs = new Map((await listTripDocuments()).map(doc => [doc.id, doc]));
          for (const item of items) {
            if (!item.attachmentDocumentId) continue;
            const primary = docs.get(item.sourceDocumentId!);
            const file = docs.get(item.attachmentDocumentId);
            if (!primary?.sourceInboundId || primary.kind !== "email" || file?.kind !== "file" ||
              file.sourceInboundId !== primary.sourceInboundId || file.extractionStatus !== "ready") {
              throw Object.assign(new Error("The attachment changed. Reopen the review."), { status: 409 });
            }
            appliedDocIds.add(file.id);
          }
        }
        // Only act on documents explicitly applied or explicitly left in Documents.
        // Never flip unread, failed, deferred, or unselected documents to kept!
        for (const deferredId of deferredById.keys()) {
          appliedDocIds.delete(deferredId);
          skippedDocIds.delete(deferredId);
        }
      } else if (items.length === 0) {
        for (const id of documentIds) skippedDocIds.add(id);
      } else {
        for (const id of documentIds) appliedDocIds.add(id);
      }

      const leftovers = new Map<string, { items: ImportItem[]; warnings: string[] }>();
      const actedIds = new Set([...appliedDocIds, ...skippedDocIds, ...ignored.keys()]);
      // Lock the folder before its rows, like requeueDocumentForExtraction.
      // Keep retries from replacing the reviewed extraction until commit.
      if (keep.size || ignored.size) {
        await q("select pg_advisory_xact_lock(87231404, hashtext($1))", [tripId]);
        await q(
          "select id from trip_documents where trip_id=$1 and created_by=$2 and id=any($3::text[]) order by id for update",
          [tripId, currentUser().id, [...actedIds]],
        );
      }
      for (const id of actedIds) {
        const doc = await getTripDocument(id);
        if (!doc || (input.waiting && doc.status !== "waiting")) {
          throw Object.assign(new Error("These documents changed. Reopen the review."), { status: 409 });
        }
        if (!draft && doc.extractedItems) observation?.originals.set(id, doc.extractedItems);
        const pending = keep.get(id);
        const dismiss = ignored.get(id);
        if (!pending && !dismiss) continue;
        const rows = doc.extractedItems ?? [];
        const selected = items.filter(item => item.sourceDocumentId === id).length;
        const indexes = [...(pending?.indexes ?? []), ...(dismiss?.indexes ?? [])];
        if (!["ready", "needs_attention"].includes(doc.extractionStatus ?? "") ||
            [pending, dismiss].some(entry => entry && (entry.startedAt !== (doc.extractionStartedAt ?? null) ||
              entry.count !== rows.length)) ||
            new Set(indexes).size !== indexes.length || indexes.some(i => !rows[i]) ||
            indexes.length + selected > rows.length) {
          throw Object.assign(new Error("These documents changed. Reopen review."), { status: 409 });
        }
        // Without any selection, ignoring rows must leave every other proposal
        // intact. With a selection, quick save names the rows to review later.
        const remaining = rows.filter((_, i) => selected ? pending?.indexes.includes(i) : !dismiss?.indexes.includes(i));
        const unfinished = doc.sectionProgress?.pending || doc.sectionProgress?.failed;
        if (remaining.length || unfinished) {
          const warnings = new Set(doc.extractionWarnings);
          if (selected && remaining.length) warnings.add("The other plans were saved. Review these remaining items.");
          leftovers.set(id, {
            items: remaining.map(row => row.attachmentDocumentId && appliedDocIds.has(row.attachmentDocumentId)
              ? { ...row, attachmentDocumentId: null } : row),
            warnings: [...warnings],
          });
        } else if (!selected) skippedDocIds.add(id);
      }

      // 1. Create or update approved cities first (never silently, never stretching across another city).
      const assigned = new Map<number, City>();
      const existingCities = await listCities();
      const { stops } = importStops(items, picked, existingCities, {});
      for (const [key, stop] of stops) {
        let city = stop.city;
        const dates = expandedDates(city, stop.dates, city?.dayCount);
        const crosses = rangeCrossesAnotherCity(existingCities, city, dates);
        const range =
          dates && !crosses && daysBetween(dates.startDate, dates.endDate) < CITY_DAYS_MAX ? dates : null;

        if (!city) {
          if (!approved.includes(key)) continue;
          const place = places.get(key);
          city = (
            await createCity(
              cityCreateSchema.parse({
                name: stop.name,
                ...range,
                latitude: place?.latitude,
                longitude: place?.longitude,
                region: place?.region,
                timeZone: place?.timeZone,
                countryCode: place?.countryCode,
              }),
              actor,
            )
          ).value;
        } else if (range && approved.includes(key)) {
          const updated = await updateCity(city.id, cityPatchSchema.parse(range), actor);
          if (!updated) throw Object.assign(new Error("City not found"), { status: 404 });
          city = updated.value;
        }
        for (const index of stop.indexes) assigned.set(index, city);
      }

      // 2. Update trip dates if explicitly approved.
      const currentTrip = await getTrip();
      if (approved.includes("trip")) {
        const range = expandedDates(currentTrip, items.flatMap(bookingDates));
        if (range) await patchTrip(tripPatchSchema.parse(range), actor);
      }

      // 3. Create itinerary items BEFORE attaching documents so stays/flights/ideas exist!
      const dates = tripDateContext({
        cities: await listCities(),
        tripMonth: currentTrip.month,
        tripStartDate: currentTrip.startDate,
        tripEndDate: currentTrip.endDate,
      });
      // Only legacy batches without source mapping use every document as a
      // fallback. A null source on a draft means its original stayed private.
      const legacySources = hasPerDocTracking || draft ? [] : [...appliedDocIds];
      for (const id of appliedDocIds) {
        reviewed.add(id);
        await audit(id, "review_confirmed", {
          runId, items: items.filter(item => legacySources.length || item.sourceDocumentId === id || item.attachmentDocumentId === id),
        });
      }
      const targetsByDoc = await saveItems(items, assigned, actor, dates, runId, legacySources, observation);

      // 4. Attach and transition ONLY the acted-upon documents.
      const fallbackCategory = categoryForImportItems(items) ?? input.leaveCategory;
      for (const id of appliedDocIds) {
        const docItems = items.filter((item) => item.sourceDocumentId === id || item.attachmentDocumentId === id);
        const docCategory = (docItems.length > 0 ? categoryForImportItems(docItems) : fallbackCategory) ?? undefined;
        const createdTargets = targetsByDoc.get(id) ?? [];

        if (createdTargets.length) await attachDocumentToCreatedTargets(id, createdTargets, actor);
        if (leftovers.has(id)) continue;
        const updated = await updateTripDocument(id, { status: "kept", extractionStatus: "applied", category: docCategory });
        if (!updated) throw Object.assign(new Error("Document not found"), { status: 404 });
      }

      for (const [id, remaining] of leftovers) {
        reviewed.add(id);
        const updated = await saveDocumentExtraction(id, {
          reviewed: true, extractionStatus: "needs_attention", extractedItems: remaining.items,
          extractionMeta: { warnings: remaining.warnings },
        });
        if (!updated) throw Object.assign(new Error("Document not found"), { status: 404 });
      }

      for (const id of skippedDocIds) {
        if (appliedDocIds.has(id)) continue;
        reviewed.add(id);
        await audit(id, "skipped", { runId });
        const updated = await updateTripDocument(id, {
          status: "kept",
          extractionStatus: "skipped",
          category: input.leaveCategory ?? undefined,
        });
        if (!updated) throw Object.assign(new Error("Document not found"), { status: 404 });
      }

      // Keep deferred documents waiting with an explicit needs_attention note.
      for (const [id, note] of deferredById.entries()) {
        const doc = await getTripDocument(id);
        if (!doc || doc.status !== "waiting") continue;
        reviewed.add(id);
        await audit(id, "deferred", { runId });
        const warnings = [...(doc.extractionWarnings ?? [])];
        if (note && !warnings.includes(note)) warnings.push(note);
        await saveDocumentExtraction(id, {
          reviewed: true,
          extractionStatus: "needs_attention",
          extractedItems: doc.extractedItems ?? [],
          extractionMeta: { warnings },
          extractionError: null,
        });
      }

      return null;
    });
    if (prior) {
      if (observation) observation.replay = true;
      for (const id of documentIds) await audit(id, "replayed", { runId, changeId: prior.changeId });
      return prior;
    }
    for (const id of reviewed) await audit(id, "saved", { runId, changeId });
    await q("insert into import_saves (trip_id, request_hash, change_id) values ($1, $2, $3)", [tripId, hash, changeId]);
    return { changeId };
  });
}

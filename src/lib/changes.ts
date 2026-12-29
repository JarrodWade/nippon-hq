import { attachedFileIds, prepareBooking, bookingRow, privateColumns, type BookingInput } from "./bookings";
import { assertShareableImages } from "./chat-images";
import { auditFileChanges } from "./document-audit";
import { parseDocuments } from "./documents";
import { AsyncLocalStorage } from "node:async_hooks";
import { normalizeIdeaCategory, type Change, type ChangeKind, type ChangesResponse, type ChangeVia, type RestorePreview } from "./contract";
import { sql, transaction, type Query } from "./db";
import { currentTripId } from "./trip-context";

export type Entity = "trip" | "city" | "stay" | "idea" | "vote" | "flight" | "train";
type Row = Record<string, unknown>;

export type Actor = { name: string | null; via: ChangeVia };

const COMMON = ["updated_by", "deleted_at"];
const TABLES: Record<Entity, { table: string; columns: string[] }> = {
  trip: { table: "trips", columns: ["destination_country", "currency", "transport_mode", "name", "window_note", "month", "start_date", "end_date"] },
  city: {
    table: "cities",
    columns: [
      "trip_id", "name", "country_code", "region", "latitude", "longitude", "time_zone", "start_date", "day_count", "notes", "sort_order",
      "is_sample", ...COMMON,
    ],
  },
  stay: {
    table: "stays",
    columns: [
      "trip_id", "city_id", "name", "proposed_stay", "check_in", "check_out", "check_in_time", "check_out_time", "url", "map_url",
      "confirmation_url", "confirmation_image_id", "booking_data", "documents", "notes", ...COMMON,
    ],
  },
  idea: {
    table: "ideas",
    columns: [
      "trip_id", "city_id", "category", "title", "area", "notes", "url", "map_url", "reservation_url", "ticket_url",
      "confirmation_image_id", "booking_data", "documents", "day", "scheduled_date", "after_key", "start_time", "sort_order",
      "is_sample", "needs_type_review", "created_by", ...COMMON,
    ],
  },
  flight: {
    table: "flights",
    columns: [
      "trip_id", "airline", "flight_number", "from_place", "to_place", "depart_at", "arrive_at", "confirmation",
      "confirmation_url", "booking_data", "documents", "notes", "travelers", ...COMMON,
    ],
  },
  train: {
    table: "trains",
    columns: [
      "trip_id", "origin", "destination", "ride_date", "depart_time", "arrive_time", "arrive_date", "seat",
      "train_name", "train_number", "car", "confirmation", "confirmation_url", "booking_data", "documents", "notes", "travelers",
      ...COMMON,
    ],
  },
  vote: { table: "idea_votes", columns: ["idea_id", "member_id", "vote"] },
};

/** Who touched a row last is bookkeeping, so it never makes an undo conflict. */
const IGNORED_IN_DIFF = new Set(["updated_by", "updated_at", "created_at"]);

// Writers queue here, so change ids follow commit order and "restore to this point" has no gaps.
const CHANGE_LOCK = 87231403;

/** Within a transaction, lock plan writes before taking the folder lock. */
export async function lockPlanChanges() {
  await sql("select pg_advisory_xact_lock($1)", [CHANGE_LOCK]);
}

const NOUN: Record<Entity, string> = {
  trip: "trip",
  city: "city",
  stay: "hotel",
  idea: "activity",
  vote: "vote",
  flight: "flight",
  train: "train",
};

function same(a: unknown, b: unknown): boolean {
  return JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
}

export class ChangeConflict extends Error {
  status = 409;
  constructor(readonly names: string[]) {
    super(`Changed again since then: ${names.join(", ")}`);
  }
}

async function readRow(q: Query, entity: Entity, id: string): Promise<Row | null> {
  const { table } = TABLES[entity];
  const tripId = currentTripId();
  const rows =
    entity === "trip"
      ? await q<{ row: Row | string }>(`select to_jsonb(t) as row from ${table} t where t.id::text = $1`, [id])
      : entity === "vote"
        ? await q<{ row: Row | string }>(
            `select to_jsonb(t) as row from ${table} t
             join ideas i on i.id = t.idea_id
             where t.id::text = $1 and i.trip_id = $2`,
            [id, tripId],
          )
        : await q<{ row: Row | string }>(
            `select to_jsonb(t) as row from ${table} t where t.id::text = $1 and t.trip_id = $2`,
            [id, tripId],
          );
  const row = rows[0]?.row;
  if (!row) return null;
  return typeof row === "string" ? (JSON.parse(row) as Row) : row;
}

function labelOf(entity: Entity, row: Row | null): string {
  const text =
    row?.title ??
    row?.name ??
    (row?.from_place && row?.to_place
      ? `${row.from_place} to ${row.to_place}`
      : row?.origin && row?.destination
        ? `${row.origin} to ${row.destination}`
        : null);
  return typeof text === "string" && text !== "" ? text : NOUN[entity];
}

export class ChangeWriter {
  readonly rows: { entity: Entity; id: string; before: Row | null; after: Row }[] = [];
  constructor(
    readonly q: Query,
    readonly actor: Actor,
  ) {}

  read(entity: Entity, id: string): Promise<Row | null> {
    return readRow(this.q, entity, id);
  }

  async insert(entity: Entity, id: string, values: Row, input: BookingInput = {}): Promise<Row> {
    await prepareBooking(this.q, entity, null, values, input, this.actor.via);
    const { table, columns } = TABLES[entity];
    await assertShareableImages(this.q, values);
    const used = columns.filter((c) => values[c] !== undefined);
    await this.q(
      `insert into ${table} (id, ${used.join(", ")})
       select $1, ${used.map((c) => `r.${c}`).join(", ")} from jsonb_populate_record(null::${table}, $2::jsonb) r`,
      [id, JSON.stringify(values)],
    );
    const after = (await this.read(entity, id))!;
    this.rows.push({ entity, id, before: null, after });
    return after;
  }

  async update(entity: Entity, id: string, patch: Row, input: BookingInput = {}): Promise<Row | null> {
    const before = await this.read(entity, id);
    if (!before) return null;
    await prepareBooking(this.q, entity, before, patch, input, this.actor.via);
    const { table, columns } = TABLES[entity];
    const used = columns.filter((c) => patch[c] !== undefined && !same(patch[c], before[c]));
    if (!used.some((c) => !IGNORED_IN_DIFF.has(c))) return before;
    await assertShareableImages(this.q, patch);
    const touch = "updated_at" in before ? ", updated_at = now()" : "";
    if (entity === "trip" || entity === "vote") {
      await this.q(
        `update ${table} as t set ${used.map((c) => `${c} = r.${c}`).join(", ")}${touch}
         from jsonb_populate_record(null::${table}, $2::jsonb) r where t.id::text = $1`,
        [id, JSON.stringify(patch)],
      );
    } else {
      await this.q(
        `update ${table} as t set ${used.map((c) => `${c} = r.${c}`).join(", ")}${touch}
         from jsonb_populate_record(null::${table}, $3::jsonb) r where t.id::text = $1 and t.trip_id = $2`,
        [id, currentTripId(), JSON.stringify(patch)],
      );
    }
    const after = (await this.read(entity, id))!;
    this.rows.push({ entity, id, before, after });
    return after;
  }
}

const groupedWriter = new AsyncLocalStorage<ChangeWriter>();

/** Collect the existing plan operations into one history entry and one undo. */
export function groupPlanChanges<R>(actor: Actor, summary: string, run: () => Promise<R>) {
  return change(actor, "plan", async (writer) => ({
    result: await groupedWriter.run(writer, run),
    summary,
  }));
}

/**
 * The only way plan rows are written. `run` makes its writes through the writer and returns the
 * sentence shown in History. Nothing is logged when nothing changed.
 */
export async function change<R>(
  actor: Actor,
  kind: ChangeKind,
  run: (w: ChangeWriter) => Promise<{ summary: string; result: R; undoes?: number }>,
): Promise<{ result: R; changeId: number | null }> {
  const parent = groupedWriter.getStore();
  if (parent) return { result: (await run(parent)).result, changeId: null };
  return transaction(async (q) => {
    await lockPlanChanges();
    const writer = new ChangeWriter(q, actor);
    const { summary, result, undoes } = await run(writer);
    if (writer.rows.length === 0) return { result, changeId: null };
    return { result, changeId: await save(q, actor, kind, summary, writer.rows, undoes) };
  });
}

async function save(
  q: Query,
  actor: Actor,
  kind: ChangeKind,
  summary: string,
  rows: ChangeWriter["rows"],
  undoes?: number,
): Promise<number> {
  const made = await q<{ id: string }>(
    "insert into change_sets (trip_id, actor, via, kind, summary, undoes) values ($1, $2, $3, $4, $5, $6) returning id::text",
    [currentTripId(), actor.name, actor.via, kind, summary, undoes ?? null],
  );
  const setId = Number(made[0]!.id);
  for (const row of rows) {
    await q(
      "insert into change_rows (set_id, entity, entity_id, before, after) values ($1, $2, $3, $4::jsonb, $5::jsonb)",
      [setId, row.entity, row.id, row.before === null ? null : JSON.stringify(row.before), JSON.stringify(row.after)],
    );
    if ("documents" in row.after) {
      await auditFileChanges(row.entity, row.id, setId, attachedFileIds(row.before), attachedFileIds(row.after));
    }
  }
  return setId;
}

/** For things History should show but cannot take back, such as an expense already sent. */
export async function logOnly(actor: Actor, kind: ChangeKind, summary: string): Promise<void> {
  await transaction(async (q) => {
    await lockPlanChanges();
    await save(q, actor, kind, summary, []);
  });
}

type SetRow = {
  id: string;
  at: string;
  actor: string | null;
  via: ChangeVia;
  kind: ChangeKind;
  summary: string;
  undone_by: string | null;
  rows: { entity: Entity; before: Row | null; after: Row }[] | string | null;
};

const LABELS: Record<string, string> = {
  scheduled_date: "Date",
  title: "Title", name: "Name", area: "Area", notes: "Notes", category: "Type", day: "Day", start_time: "Time",
  url: "Link", map_url: "Map link", reservation_url: "Reservation link", ticket_url: "Ticket link",
  start_date: "Start", end_date: "End", day_count: "Days", check_in: "Check-in", check_out: "Check-out",
  proposed_stay: "Proposed stay", check_in_time: "Check-in time", check_out_time: "Check-out time", window_note: "When",
  ride_date: "Date", arrive_date: "Arrival date", depart_time: "Departs", arrive_time: "Arrives",
  destination_country: "Destination", transport_mode: "Travel mode", currency: "Currency", country_code: "Country", time_zone: "Time zone",
  region: "Region", month: "Month", confirmation_url: "Confirmation", confirmation: "Confirmation",
  airline: "Airline", flight_number: "Flight", from_place: "From", to_place: "To", depart_at: "Departs",
  arrive_at: "Arrives", travelers: "Travelers", documents: "Documents",
};

function show(value: unknown): string {
  if (value === null || value === undefined || value === "") return "none";
  if (Array.isArray(value)) return value.length === 0 ? "none" : `${value.length}`;
  const text = String(value);
  return text.length > 80 ? `${text.slice(0, 77)}...` : text;
}

function detailsOf(rows: { entity: Entity; before: Row | null; after: Row }[]): string[] {
  const lines: string[] = [];
  for (const row of rows) {
    if (!row.before || !same(row.before.deleted_at, row.after.deleted_at)) continue;
    const prefix = rows.length > 1 ? `${labelOf(row.entity, row.after)}: ` : "";
    for (const [key, label] of Object.entries(LABELS)) {
      if (privateColumns.has(key) && (bookingRow(row.entity,row.after) || bookingRow(row.entity,row.before))) continue;
      if (!(key in row.after) || same(row.before[key], row.after[key])) continue;
      if (key === "day" && (row.before.scheduled_date || row.after.scheduled_date)) continue;
      const placement = key === "day" || key === "scheduled_date";
      const from = placement && row.before[key] == null ? "backlog" : show(row.before[key]);
      const to = placement && row.after[key] == null ? "backlog" : show(row.after[key]);
      lines.push(`${prefix}${label}: ${from} → ${to}`);
    }
  }
  return lines;
}

function mapSet(row: SetRow): Change {
  const rows = typeof row.rows === "string" ? (JSON.parse(row.rows) as Exclude<SetRow["rows"], string>) : row.rows;
  return {
    id: Number(row.id),
    at: new Date(row.at).toISOString(),
    actor: row.actor,
    via: row.via,
    kind: row.kind,
    summary: row.summary,
    details: detailsOf(rows ?? []),
    // A reservation-only edit has no public schedule change to undo.
    undoable: (rows ?? []).some(({entity,before,after}) => {
      if (!before || !(bookingRow(entity,before) || bookingRow(entity,after))) return true;
      return TABLES[entity].columns.some(key => {
        if (IGNORED_IN_DIFF.has(key) || privateColumns.has(key)) return false;
        if (key === "booking_data") return !same((before.booking_data as BookingInput | null)?.participantIds,
          (after.booking_data as BookingInput | null)?.participantIds);
        return !same(before[key],after[key]);
      });
    }),
    undoneBy: row.undone_by === null ? null : Number(row.undone_by),
  };
}

export async function listChanges(input: { before?: number | null; limit?: number }): Promise<ChangesResponse> {
  const limit = Math.min(Math.max(input.limit ?? 50, 1), 100);
  const rows = await sql<SetRow>(
    `select s.id::text, s.at::text, s.actor, s.via, s.kind, s.summary,
            (select max(u.id)::text from change_sets u where u.undoes = s.id) as undone_by,
            (select jsonb_agg(jsonb_build_object('entity', r.entity, 'before', r.before, 'after', r.after) order by r.id)
             from change_rows r where r.set_id = s.id) as rows
     from change_sets s
     where s.trip_id = $3 and ($1::bigint is null or s.id < $1::bigint)
     order by s.id desc
     limit $2`,
    [input.before ?? null, limit + 1, currentTripId()],
  );
  const page = rows.slice(0, limit).map(mapSet);
  return { changes: page, nextBefore: rows.length > limit ? (page.at(-1)?.id ?? null) : null };
}

type StoredRow = { entity: Entity; entity_id: string; before: Row | string | null; after: Row | string };

function parse<T>(value: T | string): T {
  return typeof value === "string" ? (JSON.parse(value) as T) : value;
}

/** Rows are never hard-deleted, so "did not exist yet" means hidden again. */
function hidden(entity: Entity): Row {
  return entity === "vote" ? { vote: 0 } : { deleted_at: new Date().toISOString() };
}

/** Preserve later bookings when a city is removed, even by undoing its creation.
 * Include soft-deleted children so a separate undelete can still display them. */
export async function detachCityDependents(w: ChangeWriter, id: string) {
  const params = [id, currentTripId()];
  const activities = await w.q<{ id: string; date: string | null }>(
    `select i.id, coalesce(i.scheduled_date,
       case when i.day <= c.day_count then c.start_date + (i.day - 1) end)::text as date
     from ideas i join cities c on c.id = i.city_id and c.trip_id = i.trip_id
     where i.city_id = $1 and i.trip_id = $2 order by i.id`,
    params,
  );
  for (const idea of activities) {
    await w.update("idea", idea.id, {
      city_id: null, day: null, scheduled_date: idea.date, updated_by: w.actor.name,
    });
  }
  const hotels = await w.q<{ id: string }>(
    "select id from stays where city_id = $1 and trip_id = $2 order by id", params,
  );
  for (const stay of hotels) await w.update("stay", stay.id, { city_id: null, updated_by: w.actor.name });
}

function revertPatch(entity: Entity, before: Row | null): Row {
  if (before === null) return hidden(entity);
  // Older history predates multi-trip, attached files and explicit Journey dates.
  // Never move a row between trips or null out columns added after the snapshot.
  const patch: Row = Object.fromEntries(TABLES[entity].columns
    .filter(c => c !== "trip_id" && c in before).map(c => [c, before[c]]));
  if (TABLES[entity].columns.includes("documents") && !("documents" in before)) {
    patch.documents = parseDocuments([], before.confirmation_image_id as string | undefined);
  }
  if (entity === "idea") {
    if (!("needs_type_review" in before)) {
      const legacy = normalizeIdeaCategory(before.category);
      patch.category = legacy.category;
      patch.needs_type_review = legacy.needsTypeReview;
    }
    if (!("scheduled_date" in before)) {
      patch.scheduled_date = null;
      patch.after_key = null;
    }
  }
  return patch;
}

/**
 * Takes back one change and leaves later work alone: only the fields it changed go back.
 * If someone has since changed those same fields, it stops unless `force` is set.
 */
export async function undoChange(id: number, name: string | null, force = false): Promise<number | null> {
  const done = await change({ name, via: "undo" }, "plan", async (w) => {
    const sets = await w.q<{ summary: string }>("select summary from change_sets where id = $1 and trip_id = $2", [
      id,
      currentTripId(),
    ]);
    if (!sets[0]) throw Object.assign(new Error("Change not found"), { status: 404 });
    const rows = await w.q<StoredRow>(
      "select entity, entity_id, before, after from change_rows where set_id = $1 order by id desc",
      [id],
    );
    if (rows.length === 0) throw Object.assign(new Error("This one can't be undone"), { status: 400 });
    const conflicts: string[] = [];
    const hiddenCities = new Set<string>();
    for (const row of rows) {
      const before = row.before === null ? null : parse<Row>(row.before);
      const after = parse<Row>(row.after);
      const current = await w.read(row.entity, row.entity_id);
      if (!current) continue;
      const changed = TABLES[row.entity].columns.filter(
        (c) => !IGNORED_IN_DIFF.has(c) && c in after && (before === null || !same(before[c], after[c])),
      );
      const patch: Row =
        before === null ? hidden(row.entity) : Object.fromEntries(changed.map((c) => [c, before[c] ?? null]));
      // Before migration 032 a placement was entirely defined by the city/day pair.
      // Reverting it must also release the date backfilled from the newer pair.
      if (row.entity === "idea" && before && !("scheduled_date" in after) && (changed.includes("day") || changed.includes("city_id"))) {
        if (!force) {
          // Migration 032 only backfilled the matching calendar day, never an anchor.
          // Do not erase a later reorder or an independently scheduled date.
          const [legacy] = current.scheduled_date ? await w.q<{ date: string | null }>(
            `select (start_date + ($3::int - 1))::text as date from cities
             where id = $1 and trip_id = $2 and $3::int between 1 and day_count`,
            [after.city_id, currentTripId(), after.day],
          ) : [];
          if (current.after_key || (current.scheduled_date && current.scheduled_date !== legacy?.date)) {
            conflicts.push(labelOf(row.entity, current));
            continue;
          }
        }
        patch.scheduled_date = null;
        patch.after_key = null;
      }
      const alreadyBack = Object.keys(patch).every((c) => (c === "deleted_at" ? !patch[c] === !current[c] : same(patch[c], current[c])));
      if (alreadyBack) continue;
      if (!force && changed.some((c) => !same(current[c], after[c]))) {
        conflicts.push(labelOf(row.entity, current));
        continue;
      }
      await w.update(row.entity, row.entity_id, { ...patch, updated_by: name });
      if (row.entity === "city" && patch.deleted_at) hiddenCities.add(row.entity_id);
    }
    if (conflicts.length > 0) throw new ChangeConflict([...new Set(conflicts)]);
    // Undo all grouped edits first, so only surviving dependents are detached.
    for (const cityId of hiddenCities) {
      if ((await w.read("city", cityId))?.deleted_at) await detachCityDependents(w, cityId);
    }
    return { summary: `Undid: ${sets[0].summary}`, result: null, undoes: id };
  });
  return done.changeId;
}

async function firstRowsAfter(q: Query, to: number): Promise<StoredRow[]> {
  return q<StoredRow>(
    `select distinct on (r.entity, r.entity_id) r.entity, r.entity_id, r.before, r.after
     from change_rows r
     join change_sets s on s.id = r.set_id
     where r.set_id > $1 and s.trip_id = $2
     order by r.entity, r.entity_id, r.set_id, r.id`,
    [to, currentTripId()],
  );
}

export async function previewRestore(to: number): Promise<RestorePreview> {
  const sets = await sql<{ id: string; summary: string }>(
    `select s.id::text, s.summary from change_sets s
     where s.trip_id = $2 and s.id > $1 and exists (select 1 from change_rows r where r.set_id = s.id)
     order by s.id desc`,
    [to, currentTripId()],
  );
  const rows = await firstRowsAfter(sql, to);
  let rowCount = 0;
  for (const row of rows) {
    const current = await readRow(sql, row.entity, row.entity_id);
    if (!current) continue;
    const patch = revertPatch(row.entity, row.before === null ? null : parse<Row>(row.before));
    const differs = Object.keys(patch).some((c) => {
      if (IGNORED_IN_DIFF.has(c)) return false;
      return c === "deleted_at" ? !patch[c] !== !current[c] : !same(patch[c], current[c]);
    });
    if (differs) rowCount += 1;
  }
  return { to, revision: Number(sets[0]?.id ?? to), changeCount: sets.length, rowCount, summaries: sets.slice(0, 20).map((s) => s.summary) };
}

/** Puts every plan row back to how it stood right after change `to`. The restore is itself one undoable change. */
export async function restoreTo(to: number, name: string | null, revision?: number): Promise<number | null> {
  const done = await change({ name, via: "restore" }, "plan", async (w) => {
    if (revision !== undefined) {
      const [latest] = await w.q<{ id: string }>(
        `select s.id::text from change_sets s where s.trip_id = $1 and s.id > $2
         and exists (select 1 from change_rows r where r.set_id = s.id) order by s.id desc limit 1`,
        [currentTripId(), to],
      );
      if (Number(latest?.id ?? to) !== revision) {
        throw Object.assign(new Error("The trip changed. Review the updated preview before restoring."), { status: 409 });
      }
    }
    let when = "the start";
    if (to > 0) {
      const sets = await w.q<{ summary: string }>("select summary from change_sets where id = $1 and trip_id = $2", [
        to,
        currentTripId(),
      ]);
      if (!sets[0]) throw Object.assign(new Error("Change not found"), { status: 404 });
      when = `just after "${sets[0].summary}"`;
    }
    for (const row of await firstRowsAfter(w.q, to)) {
      const before = row.before === null ? null : parse<Row>(row.before);
      const current = await w.read(row.entity, row.entity_id);
      if (!current) continue;
      const patch = revertPatch(row.entity, before);
      if (patch.deleted_at && current.deleted_at) delete patch.deleted_at;
      await w.update(row.entity, row.entity_id, patch);
    }
    return { summary: `Restored the trip to ${when}`, result: null };
  });
  return done.changeId;
}

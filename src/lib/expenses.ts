import { expensePayloadSchema, type Expense, type ExpensePayload } from "./contract";
import { calendarDateInZone, isCalendarDate } from "./dates";
import { sql, transaction } from "./db";
import { getFxQuote } from "./fx";
import { newId } from "./ids";
import { splitEqual, splitUsd, usdFromJpy } from "./money";
import { logOnly, type Actor } from "./changes";
import { getTrip } from "./plan";
import { currentTripId, currentUser } from "./trip-context";
import { clearMemberNotesToken, getNotesConnection } from "./notes-tokens";
import { formatPaymentNote, requestIdFor, sendToTracker, TrackerSendError } from "./tracker";

type ExpenseRow = {
  id: string;
  status: Expense["status"];
  payload: ExpensePayload | string;
  error: string | null;
  confirmed_by: string | null;
  tracker_note: string | null;
  tracker_request_id: string | null;
  tracker_retry_at: Date | string | null;
  tracker_error_code: string | null;
};

const fields = `id, status, payload, error, confirmed_by, tracker_note, tracker_request_id,
  tracker_retry_at, tracker_error_code`;

const permanent = new Set(["invalid_json", "invalid_text", "invalid_request_id", "method_not_allowed",
  "request_id_reused", "too_large", "trip_locked"]);

function mapExpense(row: ExpenseRow): Expense {
  const payload = typeof row.payload === "string" ? (JSON.parse(row.payload) as ExpensePayload) : row.payload;
  const retry = row.tracker_retry_at ? new Date(row.tracker_retry_at) : null;
  const interrupted = row.status === "sending" && (!retry || retry.getTime() <= Date.now());
  const status = interrupted ? "failed" : row.status;
  return {
    id: row.id, status, payload,
    trackerNote: row.tracker_note ?? formatPaymentNote(payload, currentUser().name),
    error: interrupted ? "Delivery was interrupted. Retry to check for an existing draft." : row.error,
    canSendToTracker: row.confirmed_by === currentUser().id && (status === "logged" || status === "failed")
      && !permanent.has(row.tracker_error_code ?? ""),
    retryAt: retry && retry.getTime() > Date.now() ? retry.toISOString() : null,
  };
}

export async function getExpense(id: string): Promise<Expense | null> {
  const rows = await sql<ExpenseRow>(`select ${fields} from expenses where id = $1 and trip_id = $2`, [
    id,
    currentTripId(),
  ]);
  return rows[0] ? mapExpense(rows[0]) : null;
}

export async function getDraftByRequestId(requestId: string, createdBy: string): Promise<Expense | null> {
  const rows = await sql<ExpenseRow>(
    `select ${fields} from expenses where trip_id = $1 and created_by = $2 and draft_request_id = $3`,
    [currentTripId(), createdBy, requestId],
  );
  return rows[0] ? mapExpense(rows[0]) : null;
}

export async function listExpenses(): Promise<Expense[]> {
  const rows = await sql<ExpenseRow>(
    `select ${fields} from expenses where trip_id = $1 order by created_at desc, id desc`,
    [currentTripId()],
  );
  return rows.map(mapExpense);
}

export async function buildPayload(input: {
  description: string;
  merchantName?: string;
  merchantOriginal?: string;
  date?: string;
  paidBy: string;
  participants: string[];
  totalJpy: number;
  taxJpy?: number;
  lineItems?: ExpensePayload["lineItems"];
  notes?: string;
  submittedBy: string;
  timeZone?: string;
}): Promise<ExpensePayload> {
  const trip = await getTrip();
  const fx = await getFxQuote();
  const totalJpy = Math.trunc(input.totalJpy);
  const names = input.participants.length > 0 ? input.participants : [input.paidBy];
  const jpyParts = splitEqual(totalJpy, names.length);
  const totalUsd = usdFromJpy(totalJpy, fx.rate);
  const usdParts = splitUsd(jpyParts, totalUsd);
  const id = newId();
  const givenDate = input.date?.trim() ?? "";
  const date = isCalendarDate(givenDate) ? givenDate : calendarDateInZone(input.timeZone ?? "UTC");
  return {
    schema: "nippon-hq.expense.v1",
    id,
    trip: trip.name,
    description: input.description,
    merchant: { name: input.merchantName ?? "", originalName: input.merchantOriginal ?? "" },
    date,
    paidBy: input.paidBy,
    participants: names,
    splits: names.map((name, i) => ({ name, jpy: jpyParts[i] ?? 0, usd: usdParts[i] ?? 0 })),
    lineItems: input.lineItems ?? [],
    taxJpy: Math.trunc(input.taxJpy ?? 0),
    totalJpy,
    totalUsd,
    fx,
    notes: input.notes ?? "",
    submittedBy: input.submittedBy,
    createdAt: new Date().toISOString(),
  };
}

function label(payload: ExpensePayload): string {
  return `${payload.description || "an expense"} (¥${payload.totalJpy.toLocaleString("en-US")})`;
}

export async function createDraft(
  payload: ExpensePayload,
  via: Actor["via"] = "assistant",
  meta?: { requestId?: string; createdBy?: string },
): Promise<Expense> {
  const tripId = currentTripId();
  if (meta?.requestId && meta.createdBy) {
    return transaction(async (q) => {
      const lockKey = `${tripId}:${meta.createdBy}:${meta.requestId}`;
      await q("select pg_advisory_xact_lock(27, hashtext($1))", [lockKey]);
      const existing = await q<ExpenseRow>(
        `select ${fields} from expenses where trip_id = $1 and created_by = $2 and draft_request_id = $3`,
        [tripId, meta.createdBy, meta.requestId],
      );
      if (existing[0]) return mapExpense(existing[0]);
      await q(
        `insert into expenses (id, trip_id, status, payload, draft_request_id, created_by)
         values ($1, $2, 'draft', $3::jsonb, $4, $5)`,
        [payload.id, tripId, JSON.stringify(payload), meta.requestId, meta.createdBy],
      );
      await logOnly({ name: payload.submittedBy, via }, "expense", `Drafted ${label(payload)}`);
      return (await getExpense(payload.id))!;
    });
  }
  await sql("insert into expenses (id, trip_id, status, payload) values ($1, $2, 'draft', $3::jsonb)", [
    payload.id,
    tripId,
    JSON.stringify(payload),
  ]);
  await logOnly({ name: payload.submittedBy, via }, "expense", `Drafted ${label(payload)}`);
  return (await getExpense(payload.id))!;
}

export async function patchExpense(
  id: string,
  patch: Partial<ExpensePayload>,
  name: string | null = null,
): Promise<Expense | null> {
  const current = await getExpense(id);
  if (!current || current.status !== "draft") return current;
  const merged = expensePayloadSchema.parse({ ...current.payload, ...patch, id: current.id, schema: "nippon-hq.expense.v1" });
  const totalChanged = patch.totalJpy !== undefined && patch.totalJpy !== current.payload.totalJpy;
  const participantsChanged =
    patch.participants !== undefined &&
    JSON.stringify(patch.participants) !== JSON.stringify(current.payload.participants);
  if (patch.splits) {
    merged.splits = patch.splits;
    merged.totalJpy = patch.splits.reduce((sum, s) => sum + s.jpy, 0);
    merged.totalUsd = Math.round(patch.splits.reduce((sum, s) => sum + s.usd, 0) * 100) / 100;
  } else if (totalChanged || participantsChanged) {
    const names = merged.participants;
    const jpyParts = splitEqual(merged.totalJpy, names.length);
    const totalUsd = usdFromJpy(merged.totalJpy, merged.fx.rate);
    const usdParts = splitUsd(jpyParts, totalUsd);
    merged.totalUsd = totalUsd;
    merged.splits = names.map((name, i) => ({ name, jpy: jpyParts[i] ?? 0, usd: usdParts[i] ?? 0 }));
  } else {
    merged.splits = current.payload.splits;
    merged.totalJpy = current.payload.totalJpy;
    merged.totalUsd = current.payload.totalUsd;
  }
  await sql("update expenses set payload = $2::jsonb, updated_at = now() where id = $1 and trip_id = $3 and status = 'draft'", [
    id,
    JSON.stringify(merged),
    currentTripId(),
  ]);
  if (JSON.stringify(merged) !== JSON.stringify(current.payload)) {
    await logOnly({ name, via: "app" }, "expense", `Edited the draft for ${label(merged)}`);
  }
  return getExpense(id);
}

export async function discardExpense(id: string, name: string | null = null): Promise<Expense | null> {
  const rows = await sql<ExpenseRow>(
    `update expenses set status = 'discarded', updated_at = now()
     where id = $1 and trip_id = $2 and status = 'draft'
     returning ${fields}`,
    [id, currentTripId()],
  );
  if (!rows[0]) return getExpense(id);
  const expense = mapExpense(rows[0]);
  await logOnly({ name, via: "app" }, "expense", `Discarded ${label(expense.payload)}`);
  return expense;
}

/** Claim locally before the HTTP call. An interrupted attempt can be retried
 * after the lease expires using the exact text and ID stored at first send. */
export async function confirmExpense(
  id: string,
  options: { send: boolean; expectedNote?: string; retry?: boolean },
): Promise<Expense | null> {
  const member = currentUser();
  const tripId = currentTripId();
  const delivery = await transaction(async q => {
    const [row] = await q<ExpenseRow>(
      `select ${fields} from expenses where id = $1 and trip_id = $2 for update`, [id, tripId],
    );
    if (!row) return;
    const expense = mapExpense(row);
    if (options.retry) {
      if (row.confirmed_by !== member.id) {
        throw Object.assign(new Error("Only the traveler who recorded this expense can send it."), { status: 403 });
      }
      if (!expense.canSendToTracker || expense.retryAt) return;
    } else if (expense.status !== "draft") return;

    const note = expense.trackerNote;
    if (!note || (options.send && note.length > 4000)) {
      throw Object.assign(new Error("Check the date, full yen amount and description length."), { status: 400 });
    }
    if ((options.send || options.expectedNote !== undefined) && options.expectedNote !== note) {
      throw Object.assign(new Error("This expense changed. Review it again before confirming."), { status: 409 });
    }
    if (!options.retry) {
      await q(`update expenses set status = 'logged', confirmed_by = $3, error = null, updated_at = now()
               where id = $1 and trip_id = $2`, [id, tripId, member.id]);
      await logOnly({ name: member.name, via: "app" }, "expense", `Logged ${label(expense.payload)}`);
    }
    if (!options.send) return;

    const connection = await getNotesConnection(member.id);
    if (!connection) {
      if (options.retry) throw Object.assign(new Error("Connect your tracker first."), { status: 409 });
      return;
    }
    if (!connection.token) {
      await q(`update expenses set status = 'failed', tracker_error_code = 'connection_unavailable',
               error = 'Could not open your tracker connection. Reconnect or contact the trip organizer.'
               where id = $1 and trip_id = $2`, [id, tripId]);
      return;
    }
    if (connection.retryAt && connection.retryAt.getTime() > Date.now()) {
      await q(`update expenses set status = 'failed', tracker_error_code = 'rate_limited',
               error = 'Tracker limit reached. Wait before retrying.', tracker_retry_at = $3
               where id = $1 and trip_id = $2`, [id, tripId, connection.retryAt]);
      return;
    }
    const attempt = newId();
    const requestId = row.tracker_request_id ?? requestIdFor(id, note);
    await q(`update expenses set status = 'sending', tracker_note = $3, tracker_request_id = $4,
             tracker_attempt = $5, tracker_retry_at = now() + interval '60 seconds',
             tracker_error_code = null, error = null, updated_at = now()
             where id = $1 and trip_id = $2`, [id, tripId, note, requestId, attempt]);
    return { connection, note, requestId, attempt };
  });

  if (delivery) {
    let failure: TrackerSendError | null = null;
    try {
      await sendToTracker(delivery.connection.token, delivery.note, delivery.requestId);
    } catch (error) {
      failure = error instanceof TrackerSendError ? error :
        new TrackerSendError("Could not verify draft delivery. Retry later.", "server_error");
    }
    const retryAt = failure?.retryAfterSeconds == null ? null :
      new Date(Date.now() + Math.min(failure.retryAfterSeconds, 2147483647) * 1000);
    await transaction(async q => {
      const updated = await q(
        `update expenses set status = $4, tracker_attempt = null, tracker_retry_at = $5,
         tracker_error_code = $6, error = $7, updated_at = now()
         where id = $1 and trip_id = $2 and tracker_attempt = $3 returning id`,
        [id, tripId, delivery.attempt, failure ? "failed" : "sent", retryAt, failure?.code ?? null, failure?.message ?? null],
      );
      if (!updated.length) return;
      if (failure?.code === "unauthorized") {
        await clearMemberNotesToken(member.id, delivery.connection.id);
      }
      if (retryAt) {
        await q(`update trip_notes_connections set retry_at = greatest(retry_at, $4)
                 where trip_id = $1 and member_id = $2 and connection_id = $3`,
          [tripId, member.id, delivery.connection.id, retryAt]);
      }
    });
  }
  return getExpense(id);
}

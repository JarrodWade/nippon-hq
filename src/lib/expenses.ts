import { isAiPilotActive, recordAiOutcome } from "./ai-health";
import { expenseChanges, expenseChecks, failureStatus } from "./ai-review-checks";
import type { AiEvidence } from "./ai-health-types";
import { z } from "zod";
import { expensePayloadSchema, yenPayloadSchema, usdPayloadSchema, expenseSplitSchema, type Expense, type ExpensePayload } from "./contract";
import { calendarDateInZone, isCalendarDate } from "./dates";
import { sql, transaction } from "./db";
import { getFxQuote } from "./fx";
import { newId } from "./ids";
import { expenseCurrency, formatMinor, splitEqual, splitUsd, usdFromJpy } from "./money";
import { logOnly, type Actor } from "./changes";
import { getTrip } from "./plan";
import { currentTripId, currentUser } from "./trip-context";
import { clearMemberNotesToken, getNotesConnection } from "./notes-tokens";
import { formatPaymentNote, requestIdFor, sendToTracker, TrackerSendError } from "./tracker";

type ExpenseRow = {
  created_by: string | null;
  revision: string;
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

const fields = `id, created_by, extract(epoch from updated_at)::text as revision, status, payload, error, confirmed_by, tracker_note, tracker_request_id,
  tracker_retry_at, tracker_error_code`;

const permanent = new Set(["invalid_json", "invalid_text", "invalid_request_id", "method_not_allowed",
  "request_id_reused", "too_large", "trip_locked"]);

function mapExpense(row: ExpenseRow): Expense {
  const payload = typeof row.payload === "string" ? (JSON.parse(row.payload) as ExpensePayload) : row.payload;
  const yen = payload.schema === "nippon-hq.expense.v1" && (payload.currency ?? "JPY") === "JPY";
  const retry = row.tracker_retry_at ? new Date(row.tracker_retry_at) : null;
  const interrupted = row.status === "sending" && (!retry || retry.getTime() <= Date.now());
  const status = interrupted ? "failed" : row.status;
  return {
    id: row.id, revision: row.revision, status, payload,
    trackerNote: yen ? row.tracker_note ?? formatPaymentNote(payload, currentUser().name) : "",
    error: interrupted ? "Delivery was interrupted. Retry to check for an existing draft." : row.error,
    canSendToTracker: yen && row.confirmed_by === currentUser().id && (status === "logged" || status === "failed")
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
  notes?: string;
  submittedBy: string;
  timeZone?: string;
} & ({
  totalJpy: number;
  taxJpy?: number;
  lineItems?: z.infer<typeof yenPayloadSchema>["lineItems"];
} | {
  totalCents: number;
  taxCents?: number;
  lineItems?: z.infer<typeof usdPayloadSchema>["lineItems"];
})): Promise<ExpensePayload> {
  const trip = await getTrip();
  const currency = "totalCents" in input ? "USD" : "JPY";
  if (expenseCurrency(trip) !== currency) {
    throw Object.assign(new Error("Check the trip currency before adding this expense."), { status: 409 });
  }
  const names = input.participants.length > 0 ? input.participants : [input.paidBy];
  const id = newId();
  const givenDate = input.date?.trim() ?? "";
  const date = isCalendarDate(givenDate) ? givenDate : calendarDateInZone(input.timeZone ?? "UTC");
  const common = {
    id,
    trip: trip.name,
    description: input.description,
    merchant: { name: input.merchantName ?? "", originalName: input.merchantOriginal ?? "" },
    date,
    paidBy: input.paidBy,
    participants: names,
    notes: input.notes ?? "",
    submittedBy: input.submittedBy,
    createdAt: new Date().toISOString(),
  };
  if ("totalCents" in input) {
    const parts = splitEqual(input.totalCents, names.length);
    return usdPayloadSchema.parse({
      ...common, schema: "nippon-hq.expense.v2", currency: "USD",
      totalCents: input.totalCents, taxCents: input.taxCents ?? 0,
      splits: names.map((name, i) => ({ name, cents: parts[i] })),
      lineItems: input.lineItems ?? [],
    });
  }
  const fx = await getFxQuote();
  const totalJpy = input.totalJpy;
  const jpyParts = splitEqual(totalJpy, names.length);
  const totalUsd = usdFromJpy(totalJpy, fx.rate);
  const usdParts = splitUsd(jpyParts, totalUsd);
  return yenPayloadSchema.parse({
    ...common, schema: "nippon-hq.expense.v1", currency: "JPY",
    splits: names.map((name, i) => ({ name, jpy: jpyParts[i], usd: usdParts[i] })),
    lineItems: input.lineItems ?? [],
    taxJpy: input.taxJpy ?? 0, totalJpy, totalUsd, fx,
  });
}

function label(payload: ExpensePayload): string {
  const amount = payload.currency === "USD" ? formatMinor(payload.totalCents, "USD") : formatMinor(payload.totalJpy, "JPY");
  return `${payload.description || "an expense"} (${amount})`;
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

const editable = {
  description: true, merchant: true, date: true, paidBy: true, participants: true, lineItems: true, notes: true,
} as const;
const yenPatch = yenPayloadSchema.pick({ ...editable, taxJpy: true, totalJpy: true }).partial().extend({
  splits: z.array(expenseSplitSchema.partial({ usd: true }).strict()).optional(),
}).strict();
const usdPatch = usdPayloadSchema.pick({ ...editable, taxCents: true, totalCents: true, splits: true }).partial().strict();
type DraftPatch = z.infer<typeof yenPatch> | z.infer<typeof usdPatch>;

function editedPayload(payload: ExpensePayload, patch: DraftPatch): ExpensePayload {
  const checked = (payload.currency === "USD" ? usdPatch : yenPatch).safeParse(patch);
  if (!checked.success) throw Object.assign(new Error("Invalid expense or currency."), { status: 400 });
  const { splits, ...edits } = checked.data;
  const merged = expensePayloadSchema.parse({ ...payload, ...edits });
  const names = merged.participants;
  const total = merged.currency === "USD" ? merged.totalCents : merged.totalJpy;
  const previous = payload.currency === "USD" ? payload.totalCents : payload.totalJpy;
  if (!names.length || names.some(n => !n.trim()) || new Set(names.map(n => n.trim())).size !== names.length || total <= 0) {
    throw Object.assign(new Error("Check the bill and select each participant once."), { status: 400 });
  }
  if (!splits && total === previous && JSON.stringify(names) === JSON.stringify(payload.participants)) return merged;
  const parts = splits ? splits.map(s => "cents" in s ? s.cents : s.jpy) : splitEqual(total, names.length);
  if (splits && (splits.length !== names.length || splits.some((s, i) => s.name !== names[i] || parts[i] < 0) ||
      parts.reduce((sum, value) => sum + value, 0) !== total)) {
    throw Object.assign(new Error("Match each participant and make the shares add up to the full bill."), { status: 400 });
  }
  if (merged.currency === "USD") {
    merged.splits = names.map((name, i) => ({ name, cents: parts[i] }));
  } else {
    merged.totalUsd = usdFromJpy(total, merged.fx.rate);
    const usd = splitUsd(parts, merged.totalUsd);
    merged.splits = names.map((name, i) => ({ name, jpy: parts[i], usd: usd[i] }));
  }
  return merged;
}

function assertRevision(expense: Expense, expected?: string) {
  if (expected !== undefined && expense.revision !== expected) {
    throw Object.assign(new Error("This draft changed. Reopen it to review the latest split."), { status: 409 });
  }
}

export async function patchExpense(
  id: string,
  patch: DraftPatch,
  name: string | null = null,
  expectedRevision?: string,
): Promise<Expense | null> {
  let changes: AiEvidence | undefined;
  const result = await transaction(async q => {
    const [row] = await q<ExpenseRow>(
      `select ${fields} from expenses where id = $1 and trip_id = $2 for update`, [id, currentTripId()],
    );
    if (!row) return null;
    const current = mapExpense(row);
    if (current.status !== "draft") return current;
    assertRevision(current, expectedRevision);
    const merged = editedPayload(current.payload, patch);
    // Embedded databases can complete consecutive edits in the same clock tick.
    const [saved] = await q<ExpenseRow>(
      `update expenses set payload = $2::jsonb,
         updated_at = greatest(clock_timestamp(), updated_at + interval '1 microsecond')
       where id = $1 and trip_id = $3 and status = 'draft' and payload is distinct from $2::jsonb
       returning ${fields}`, [id, JSON.stringify(expensePayloadSchema.parse(merged)), currentTripId()],
    );
    if (!saved) return current;
    await logOnly({ name, via: "app" }, "expense", `Edited the draft for ${label(merged)}`);
    if (isAiPilotActive() && row.created_by === currentUser().id) changes = expenseChanges(current.payload, merged);
    return mapExpense(saved);
  });
  if (changes && result) recordAiOutcome("expense", "ok", { ...changes, ...expenseChecks(result.payload) }, id);
  return result;
}

export async function discardExpense(id: string, name: string | null, expectedRevision: string): Promise<Expense | null> {
  let discarded = false;
  const result = await transaction(async q => {
    const [row] = await q<ExpenseRow>(
      `update expenses set status = 'discarded', updated_at = now()
       where id = $1 and trip_id = $2 and status = 'draft' and extract(epoch from updated_at)::text = $3
       returning ${fields}`,
      [id, currentTripId(), expectedRevision],
    );
    if (!row) {
      const current = await getExpense(id);
      if (!current || current.status === "discarded") return current;
      throw Object.assign(new Error("This expense changed. Reopen it before discarding."), { status: 409 });
    }
    const expense = mapExpense(row);
    await logOnly({ name, via: "app" }, "expense", `Discarded ${label(expense.payload)}`);
    discarded = isAiPilotActive() && row.created_by === currentUser().id;
    return expense;
  });
  if (discarded) recordAiOutcome("expense", "ok", { discarded: true }, id);
  return result;
}

/** Claim locally before the HTTP call. An interrupted attempt can be retried
 * after the lease expires using the exact text and ID stored at first send. */
export async function confirmExpense(
  id: string,
  options: { send: boolean; expectedNote?: string; expectedRevision?: string; retry?: boolean },
): Promise<Expense | null> {
  const member = currentUser();
  const tripId = currentTripId();
  let own = false;
  let accepted = false;
  const delivery = await transaction(async q => {
    const [row] = await q<ExpenseRow & { edited: boolean }>(
      `select ${fields}, created_at <> updated_at as edited from expenses where id = $1 and trip_id = $2 for update`, [id, tripId],
    );
    if (!row) return;
    own = isAiPilotActive() && row.created_by === member.id;
    const expense = mapExpense(row);
    if ((options.send || options.retry) && (expense.payload.schema !== "nippon-hq.expense.v1" ||
        (expense.payload.currency ?? "JPY") !== "JPY" || expenseCurrency(await getTrip()) !== "JPY")) {
      throw Object.assign(new Error("Tracker delivery is available only for yen expenses on JPY trips."), { status: 409 });
    }
    if (options.retry) {
      if (row.confirmed_by !== member.id) {
        throw Object.assign(new Error("Only the traveler who recorded this expense can send it."), { status: 403 });
      }
      if (!expense.canSendToTracker || expense.retryAt) return;
    } else if (expense.status !== "draft") return;

    // Legacy local-only confirmation sent an empty body. Once edited, the
    // note alone cannot distinguish two drafts with different custom splits.
    if (!options.retry && row.edited && !options.expectedRevision) {
      throw Object.assign(new Error("This draft changed. Refresh it and review the split before confirming."), { status: 409 });
    }
    assertRevision(expense, options.expectedRevision);
    const note = expense.trackerNote ?? "";
    if (expense.payload.currency === "USD") {
      if (!options.expectedRevision || !isCalendarDate(expense.payload.date) || !Number.isSafeInteger(expense.payload.totalCents) || expense.payload.totalCents <= 0) {
        throw Object.assign(new Error("Review the draft date and dollar total."), { status: 400 });
      }
    } else if (!note || (options.send && note.length > 4000)) {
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
    accepted = true;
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
  }).catch(error => {
    if (own) recordAiOutcome("expense", failureStatus(error), {
      reviewed: true, committed: false, retried: !!options.retry, requested: options.send,
    }, id);
    throw error;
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
  const result = await getExpense(id);
  if (own && accepted && result) {
    const posted = result.status === "sent";
    const failed = result.status === "failed";
    recordAiOutcome("expense", failed ? "failed" : options.send && !posted ? "partial" : "ok", {
      ...expenseChecks(result.payload), reviewed: true, confirmed: !options.retry,
      committed: true, requested: options.send, retried: !!options.retry, posted, failed,
    }, id);
  }
  return result;
}

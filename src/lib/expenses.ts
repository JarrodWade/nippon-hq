import { expensePayloadSchema, type Expense, type ExpensePayload } from "./contract";
import { calendarDateInZone, isCalendarDate } from "./dates";
import { sql } from "./db";
import { getFxQuote } from "./fx";
import { newId } from "./ids";
import { splitEqual, splitUsd, usdFromJpy } from "./money";
import { logOnly, type Actor } from "./changes";
import { getTrip } from "./plan";
import { listMembers } from "./store";
import { currentTripId } from "./trip-context";
import { getMemberNotesToken, memberHasNotesToken } from "./notes-tokens";
import { sendToTracker, TrackerSendError } from "./tracker";

type ExpenseRow = {
  id: string;
  status: Expense["status"];
  payload: ExpensePayload | string;
  error: string | null;
};

function mapExpense(row: ExpenseRow): Expense {
  const payload = typeof row.payload === "string" ? (JSON.parse(row.payload) as ExpensePayload) : row.payload;
  return { id: row.id, status: row.status, payload, error: row.error };
}

export async function getExpense(id: string): Promise<Expense | null> {
  const rows = await sql<ExpenseRow>("select id, status, payload, error from expenses where id = $1 and trip_id = $2", [
    id,
    currentTripId(),
  ]);
  return rows[0] ? mapExpense(rows[0]) : null;
}

export async function listExpenses(): Promise<Expense[]> {
  const rows = await sql<ExpenseRow>(
    "select id, status, payload, error from expenses where trip_id = $1 order by created_at desc, id desc",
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

export async function createDraft(payload: ExpensePayload, via: Actor["via"] = "assistant"): Promise<Expense> {
  await sql("insert into expenses (id, trip_id, status, payload) values ($1, $2, 'draft', $3::jsonb)", [
    payload.id,
    currentTripId(),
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
     where id = $1 and trip_id = $2 and status in ('draft', 'failed')
     returning id, status, payload, error`,
    [id, currentTripId()],
  );
  if (!rows[0]) return getExpense(id);
  const expense = mapExpense(rows[0]);
  await logOnly({ name, via: "app" }, "expense", `Discarded ${label(expense.payload)}`);
  return expense;
}

export async function confirmExpense(
  id: string,
  name: string | null = null,
  memberId: string | null = null,
): Promise<Expense | null> {
  const current = await getExpense(id);
  if (!current) return null;
  if (current.status === "draft" || current.status === "failed") {
    if (!isCalendarDate(current.payload.date.trim())) {
      throw Object.assign(new Error("Set a date before confirming"), { status: 400 });
    }
  }
  const live = memberId ? await memberHasNotesToken(memberId) : false;
  const nextStatus = live ? "sending" : "logged";
  const claimed = await sql<ExpenseRow>(
    `update expenses set status = $2, error = null, updated_at = now()
     where id = $1 and trip_id = $3 and status in ('draft', 'failed')
     returning id, status, payload, error`,
    [id, nextStatus, currentTripId()],
  );
  if (!claimed[0]) return getExpense(id);
  const expense = mapExpense(claimed[0]);
  await logOnly({ name, via: "app" }, "expense", `Confirmed ${label(expense.payload)}`);
  if (!live) return expense;

  try {
    const token = memberId ? await getMemberNotesToken(memberId) : null;
    if (!token) throw new TrackerSendError("Save your payment tracker token before confirming");
    await sendToTracker(expense.payload, token);
    const sent = await sql<ExpenseRow>(
      `update expenses set status = 'sent', error = null, updated_at = now()
       where id = $1 and trip_id = $2 returning id, status, payload, error`,
      [id, currentTripId()],
    );
    return sent[0] ? mapExpense(sent[0]) : expense;
  } catch (err) {
    const message = trackerFailureMessage(err);
    const failed = await sql<ExpenseRow>(
      `update expenses set status = 'failed', error = $2, updated_at = now()
       where id = $1 and trip_id = $3 returning id, status, payload, error`,
      [id, message, currentTripId()],
    );
    return failed[0] ? mapExpense(failed[0]) : expense;
  }
}

export function trackerFailureMessage(err: unknown): string {
  if (err instanceof TrackerSendError) return err.message;
  const raw = err instanceof Error ? err.message : "";
  if (raw.includes("timed out")) return "The payment tracker timed out and may have received this note. Retry to check.";
  if (raw.includes("redirect")) return "The payment tracker redirected; the draft was not confirmed as received";
  return "The payment tracker send failed";
}

export async function knownNames(): Promise<string[]> {
  return (await listMembers()).map((m) => m.name);
}

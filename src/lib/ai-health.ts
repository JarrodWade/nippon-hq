import { AsyncLocalStorage } from "node:async_hooks";
import { createHmac, randomUUID } from "node:crypto";
import { after } from "next/server";
import { z } from "zod";
import { currentTripId } from "./trip-context";
import type { Session } from "./auth";
import { outsideTransaction, sql } from "./db";
import {
  aiFeatures,
  aiMetrics,
  aiStatuses,
  type AiEvent,
  type AiEvidence,
  type AiFeature,
  type AiStatus,
} from "./ai-health-types";

const number = z.number().int().min(0).max(10_000_000);
const model = z
  .string()
  .regex(/^(?:other|grok-\d(?:\.\d{1,2})?(?:-(?:fast|mini|reasoning|non-reasoning|latest))?)$/);
const schema = z.object({
  traceId: z.uuid(),
  at: z.iso.datetime(),
  kind: z.enum(["call", "outcome"]),
  feature: z.enum(aiFeatures),
  status: z.enum(aiStatuses),
  operationId: z
    .string()
    .regex(/^[a-f0-9]{32}$/)
    .optional(),
  model: model.optional(),
  latencyMs: number.optional(),
  searches: number.optional(),
  inputTokens: number.optional(),
  outputTokens: number.optional(),
  cachedTokens: number.optional(),
  reasoningTokens: number.optional(),
  evidence: z.partialRecord(z.enum(aiMetrics), z.union([number, z.boolean()])),
});

type Scope = {
  userId: string;
  pilot: boolean;
  traceId: string;
  key: Buffer;
  pending: AiEvent[];
  count: number;
  scheduled: boolean;
};
const scope = new AsyncLocalStorage<Scope | undefined>();

// Only pass the server session from requireSession. It verifies Clerk's subject,
// verified address, fixed profile binding and readiness. No trip role is trusted.
export function isAiPilot(session: Session): boolean {
  return session.member?.id === "m-jarrod" && !!session.tokenHash;
}

export function isAiPilotActive() {
  return !!scope.getStore()?.pilot;
}

export function withAiPilot<T>(session: Session, run: () => T): T {
  if (!session.member || !session.tokenHash) return scope.run(undefined, run);
  return scope.run(
    {
      userId: session.member.id,
      pilot: isAiPilot(session),
      traceId: randomUUID(),
      key: createHmac("sha256", session.tokenHash).update("nippon/ai-health/v1").digest(),
      pending: [],
      count: 0,
      scheduled: false,
    },
    run,
  );
}

// Never use a plan transaction or retain a connection while the provider runs.
// Best effort, including background turns which may finish after POST closes.
async function drain(ctx: Scope): Promise<void> {
  ctx.scheduled = false;
  const batch = ctx.pending.splice(0);
  if (!batch.length) return;
  try {
    await outsideTransaction(async () => {
      if (!ctx.pilot) {
        // Separate from the private pilot. No operation/trace IDs, text, or
        // per-turn evidence from other travelers in the owner review packet.
        const rows = batch.map(e => ({
          feature: e.feature, kind: e.kind, status: e.status, model: e.model,
          latencyMs: e.latencyMs, inputTokens: e.inputTokens, outputTokens: e.outputTokens,
          cachedTokens: e.cachedTokens, retry: e.evidence.retried === true,
        }));
        await sql(`insert into quality_metrics(user_id,metric)
          select $1,value from jsonb_array_elements($2::jsonb)`, [ctx.userId, JSON.stringify(rows)]);
        return;
      }
      await sql(
        `with expired as (
          delete from ai_health_events where recorded_at < now() - interval '14 days'
          or seq <= (select seq from ai_health_events order by seq desc offset 9999 limit 1)
        )
        insert into ai_health_events(event)
        select value from jsonb_array_elements($1::jsonb)`,
        [JSON.stringify(batch)],
      );
    });
  } catch {
    // Observation cannot affect the underlying action or print provider data.
  }
}

export async function flushAiEvents() {
  const ctx = scope.getStore();
  if (ctx) await drain(ctx);
}

// Extra lookups needed for review evidence belong off the save path too.
// Bind both pilot and trip contexts, even when the callback runs after POST.
export async function afterAiResponse(observe: () => Promise<void>) {
  if (!isAiPilotActive()) return;
  const run = AsyncLocalStorage.bind(async () => {
    try {
      await observe();
    } catch {
      // Missing evidence is preferable to changing a user action.
    } finally {
      await flushAiEvents();
    }
  });
  if (process.env.VITEST === "true") return run();
  try {
    after(run);
  } catch {
    // No request lifecycle available.
  }
}

// Request IDs can be reused in another trip or for a different operation.
function operationKey(ctx: Scope, feature: AiFeature, id: string) {
  let trip: string | null = null;
  try {
    trip = currentTripId();
  } catch {
    /* account-level operation */
  }
  const family = feature === "selection" ? "chat" : feature;
  return createHmac("sha256", ctx.key)
    .update(JSON.stringify([trip, family, id]))
    .digest("hex")
    .slice(0, 32);
}

function append(fields: Omit<AiEvent, "traceId" | "at" | "operationId">, operation?: string) {
  const ctx = scope.getStore();
  if (!ctx || ctx.count >= 128) return;
  try {
    const operationId =
      typeof operation === "string" && operation.length > 0 && operation.length <= 256
        ? operationKey(ctx, fields.feature, operation)
        : undefined;
    // Optional measurements may be omitted (for example final-only answers).
    const evidence = Object.fromEntries(
      Object.entries(fields.evidence).filter(([, value]) => value !== undefined),
    );
    const event = schema.safeParse({
      ...fields,
      evidence,
      operationId,
      traceId: ctx.traceId,
      at: new Date().toISOString(),
    });
    if (!event.success) return;
    ctx.count++;
    ctx.pending.push(event.data);
    if (!ctx.scheduled && process.env.VITEST !== "true") {
      ctx.scheduled = true;
      after(() => drain(ctx));
    }
  } catch {
    // No synchronous fallback query on the response path.
  }
}

export function recordAiOutcome(
  feature: AiFeature,
  status: AiStatus,
  evidence: AiEvidence,
  operationId?: string,
) {
  if (!scope.getStore()) return;
  append({ kind: "outcome", feature, status, evidence }, operationId);
}

function count(n: unknown) {
  return typeof n === "number" && number.safeParse(n).success ? n : undefined;
}
function object(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" ? (value as Record<string, unknown>) : {};
}

export function recordAiCall(
  feature: AiFeature | undefined,
  requestedModel: string,
  status: AiStatus,
  started: number,
  usage: unknown,
  searches?: number,
  evidence: AiEvidence = {},
) {
  if (!feature || !scope.getStore()) return;
  const u = object(usage);
  append({
    kind: "call",
    feature,
    status,
    evidence,
    model: model.safeParse(requestedModel).success ? requestedModel : "other",
    latencyMs: Math.max(0, Math.round(performance.now() - started)),
    inputTokens: count(u.input_tokens),
    outputTokens: count(u.output_tokens),
    cachedTokens: count(object(u.input_tokens_details).cached_tokens),
    reasoningTokens: count(object(u.output_tokens_details).reasoning_tokens),
    searches: count(searches),
  });
}

export async function readAiEvents(session: Session): Promise<AiEvent[]> {
  if (!isAiPilot(session)) throw Object.assign(new Error("Not found"), { status: 404 });
  const rows = await sql<{ event: unknown }>(`select event from ai_health_events
    where recorded_at >= now() - interval '14 days' order by recorded_at desc, seq desc limit 2000`);
  return rows.flatMap((row) => {
    const parsed = schema.safeParse(row.event);
    return parsed.success ? [parsed.data] : [];
  });
}

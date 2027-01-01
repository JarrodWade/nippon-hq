import { noteActivity } from "./quality-activity";
import { withAiPilot, flushAiEvents } from "./ai-health";
import { NextResponse } from "next/server";
import type { ZodError } from "zod";
import { assertSameSite, requireSession, type Session } from "./auth";
import { getTripMembership } from "./trips";
import { readTripId, runWithTrip } from "./trip-context";

export function json(data: unknown, status = 200, headers?: HeadersInit) {
  const merged = new Headers(headers);
  if (!merged.has("cache-control")) merged.set("cache-control", "private, no-store");
  return NextResponse.json(data, { status, headers: merged });
}

export function error(message: string, status: number) {
  return NextResponse.json({ error: message }, { status });
}

export function issue(err: ZodError): string {
  const first = err.issues[0];
  if (!first) return "Invalid request";
  const field = first.path.join(".");
  return field ? `${field}: ${first.message}` : first.message;
}

export function handleError(err: unknown) {
  const status = typeof err === "object" && err && "status" in err ? Number((err as { status: number }).status) : 500;
  const message = err instanceof Error ? err.message : "Server error";
  if (status >= 500) console.error(message);
  return error(status === 500 ? "Server error" : message, status || 500);
}

export async function withSession(
  request: Request,
  options: { mutate?: boolean },
  handler: (session: Session) => Promise<Response>,
): Promise<Response> {
  try {
    if (options.mutate) assertSameSite(request);
    const session = await requireSession(request);
    return await withAiPilot(session, async () => {
      try {
        const response = await handler(session);
        if (session.member && response.ok) await noteActivity(session.member.id, request);
        return response;
      } finally {
        if (process.env.VITEST === "true") await flushAiEvents();
      }
    });
  } catch (err) {
    return handleError(err);
  }
}

export async function withTrip(
  request: Request,
  options: { mutate?: boolean },
  handler: (session: Session) => Promise<Response>,
): Promise<Response> {
  return withSession(request, options, async (session) => {
    if (!session.member) {
      throw Object.assign(new Error("Locked"), { status: 401 });
    }
    const tripId = readTripId(request);
    if (!tripId) {
      throw Object.assign(new Error("Need a trip"), { status: 400 });
    }
    const membership = await getTripMembership(tripId, session.member.id);
    if (!membership) {
      throw Object.assign(new Error("Trip not found"), { status: 404 });
    }
    return runWithTrip({ tripId, user: session.member, role: membership.role }, () => handler(session));
  });
}

export async function readJson(request: Request, maxBytes = 1_000_000): Promise<unknown> {
  const text = await request.text();
  if (text.length > maxBytes) {
    throw Object.assign(new Error("Request is too large"), { status: 413 });
  }
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw Object.assign(new Error("Invalid JSON"), { status: 400 });
  }
}

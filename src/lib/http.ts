import { NextResponse } from "next/server";
import type { ZodError } from "zod";
import { assertSameSite, requireSession, type Session } from "./auth";

export function json(data: unknown, status = 200, headers?: HeadersInit) {
  return NextResponse.json(data, { status, headers });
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
    return await handler(session);
  } catch (err) {
    return handleError(err);
  }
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

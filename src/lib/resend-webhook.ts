import { createHmac, timingSafeEqual } from "node:crypto";

const TIMESTAMP_TOLERANCE_SEC = 5 * 60;
const WEBHOOK_BODY_MAX = 1_000_000;

export function resendWebhookSecret(): string {
  return process.env.RESEND_WEBHOOK_SECRET?.trim() ?? "";
}

export function resendApiKey(): string {
  return process.env.RESEND_API_KEY?.trim() ?? "";
}

export function resendConfigured(): boolean {
  return resendWebhookSecret() !== "" && resendApiKey() !== "";
}

export function readWebhookHeaders(request: Request): { id: string; timestamp: string; signature: string } {
  return {
    id: request.headers.get("svix-id") ?? request.headers.get("webhook-id") ?? "",
    timestamp: request.headers.get("svix-timestamp") ?? request.headers.get("webhook-timestamp") ?? "",
    signature: request.headers.get("svix-signature") ?? request.headers.get("webhook-signature") ?? "",
  };
}

export async function readWebhookBody(request: Request): Promise<string> {
  const text = await request.text();
  if (text.length > WEBHOOK_BODY_MAX) {
    throw Object.assign(new Error("Request is too large"), { status: 413 });
  }
  return text;
}

/** Verify a Resend/Svix signature. Missing secret, headers, or a bad signature all fail closed. */
export function verifyResendWebhook(payload: string, headers: { id: string; timestamp: string; signature: string }, nowSec = Math.floor(Date.now() / 1000)): boolean {
  const secret = resendWebhookSecret();
  if (!secret || !headers.id || !headers.timestamp || !headers.signature) return false;
  const timestamp = Number(headers.timestamp);
  if (!Number.isFinite(timestamp) || Math.abs(nowSec - timestamp) > TIMESTAMP_TOLERANCE_SEC) return false;
  const expected = signResendPayload(secret, headers.id, headers.timestamp, payload);
  if (!expected) return false;
  for (const part of headers.signature.split(" ")) {
    const value = part.includes(",") ? part.slice(part.indexOf(",") + 1) : part;
    if (safeEqual(value, expected)) return true;
  }
  return false;
}

export function signResendPayload(secret: string, id: string, timestamp: string, payload: string): string | null {
  const key = webhookKey(secret);
  if (!key) return null;
  return createHmac("sha256", key).update(`${id}.${timestamp}.${payload}`).digest("base64");
}

function webhookKey(secret: string): Buffer | null {
  const raw = secret.startsWith("whsec_") ? secret.slice("whsec_".length) : secret;
  try {
    const bytes = Buffer.from(raw, "base64");
    return bytes.length > 0 ? bytes : null;
  } catch {
    return null;
  }
}

function safeEqual(given: string, expected: string): boolean {
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

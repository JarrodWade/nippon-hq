import { resendApiKey } from "./resend-webhook";

const DEFAULT_BASE = "https://api.resend.com";
const ATTACHMENT_MAX = 8;

export type ReceivedEmail = {
  id: string;
  receivedAt: string;
  to: string[];
  from: string;
  subject: string;
  text: string;
  html: string;
  headerFrom: string;
  returnPath: string;
};

export type ReceivedEmailSummary = {
  id: string;
  from: string;
  to: string[];
  subject: string;
};

export type ReceivedAttachment = {
  name: string;
  mime: string;
  bytes: Buffer;
};

export function resendApiBase(): string {
  const raw = (process.env.RESEND_API_BASE?.trim() || DEFAULT_BASE).replace(/\/+$/, "");
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw Object.assign(new Error("RESEND_API_BASE is not a valid URL"), { status: 500 });
  }
  const loopback = url.hostname === "127.0.0.1" || url.hostname === "localhost";
  if (loopback && (url.protocol === "http:" || url.protocol === "https:")) return raw;
  if (url.protocol === "https:" && url.hostname === "api.resend.com") return raw;
  throw Object.assign(new Error("RESEND_API_BASE must be the Resend API host"), { status: 500 });
}

export async function fetchReceivingDomains(): Promise<string[]> {
  const data = await resendGet("/domains?limit=100");
  const record = asRecord(data);
  const list = Array.isArray(record?.data) ? record.data : [];
  // A partial result cannot establish a unique fallback domain.
  if (record?.has_more) return [];
  const domains: string[] = [];
  for (const item of list) {
    const row = asRecord(item);
    const name = stringField(row?.name).trim().toLowerCase();
    if (!name) continue;
    const capabilities = asRecord(row?.capabilities);
    const receiving = stringField(capabilities?.receiving);
    const managed = name.endsWith(".resend.app");
    if ((managed && !receiving) || receiving === "enabled") domains.push(name);
  }
  return domains;
}

function recipientList(value: unknown): string[] {
  if (typeof value === "string") return [value];
  return Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === "string") : [];
}

export async function fetchReceivedEmail(emailId: string): Promise<ReceivedEmail> {
  const data = await resendGet(`/emails/receiving/${encodeURIComponent(emailId)}`);
  const record = asRecord(data);
  if (!record) throw Object.assign(new Error("Could not read that email"), { status: 502 });
  const headers = asRecord(record.headers) ?? {};
  return {
    id: stringField(record.id),
    receivedAt: stringField(record.created_at),
    from: stringField(record.from),
    to: recipientList(record.to),
    subject: stringField(record.subject),
    text: stringField(record.text),
    html: stringField(record.html),
    headerFrom: headerField(headers, "from"),
    returnPath: headerField(headers, "return-path"),
  };
}

export async function listReceivedEmails(to: string, after = ""): Promise<{
  emails: ReceivedEmailSummary[];
  hasMore: boolean;
  lastId: string;
}> {
  const params = new URLSearchParams({ limit: "100" });
  if (to) params.set("to", to);
  if (after) params.set("after", after);
  const data = await resendGet(`/emails/receiving?${params.toString()}`);
  const record = asRecord(data);
  const list = Array.isArray(record?.data) ? record.data : [];
  const emails: ReceivedEmailSummary[] = [];
  for (const item of list) {
    const row = asRecord(item);
    const id = stringField(row?.id).trim();
    if (!id) continue;
    emails.push({
      id,
      from: stringField(row?.from),
      to: recipientList(row?.to),
      subject: stringField(row?.subject),
    });
  }
  const lastId = emails[emails.length - 1]?.id ?? "";
  return { emails, hasMore: Boolean(record?.has_more) && Boolean(lastId), lastId };
}

export async function fetchReceivedAttachments(emailId: string): Promise<ReceivedAttachment[]> {
  const data = await resendGet(`/emails/receiving/${encodeURIComponent(emailId)}/attachments`);
  const record = asRecord(data);
  const list = Array.isArray(record?.data) ? record.data : Array.isArray(data) ? data : null;
  if (!list) throw attachmentFailure();
  const saved: ReceivedAttachment[] = [];
  for (const item of list.slice(0, ATTACHMENT_MAX)) {
    const row = asRecord(item);
    if (!row) throw attachmentFailure();
    const bytes = await downloadAttachment(stringField(row.download_url));
    saved.push({
      name: stringField(row.filename) || "Attachment",
      mime: stringField(row.content_type),
      bytes,
    });
  }
  return saved;
}

async function resendGet(path: string): Promise<unknown> {
  const key = resendApiKey();
  if (!key) throw Object.assign(new Error("Mail receiving is not configured"), { status: 503 });
  const response = await fetch(`${resendApiBase()}${path}`, {
    signal: AbortSignal.timeout(path.startsWith("/domains?") ? 4000 : 15000),
    headers: { authorization: `Bearer ${key}` },
    redirect: "error",
  });
  if (!response.ok) {
    throw Object.assign(new Error("Could not fetch that email"), { status: response.status === 429 ? 429 : 502 });
  }
  return response.json() as Promise<unknown>;
}

// Leave the message unrecorded so the next webhook delivery or inbox pull retries it.
function attachmentFailure() {
  return Object.assign(new Error("Could not download that email attachment"), { status: 502 });
}

async function downloadAttachment(url: string): Promise<Buffer> {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw attachmentFailure();
  }
  const loopback = parsed.hostname === "127.0.0.1" || parsed.hostname === "localhost";
  if (!(parsed.protocol === "https:" || (loopback && parsed.protocol === "http:"))) throw attachmentFailure();
  const response = await fetch(parsed, { redirect: "error", signal: AbortSignal.timeout(15000) });
  if (!response.ok) throw attachmentFailure();
  const bytes = Buffer.from(await response.arrayBuffer());
  if (!bytes.length) throw attachmentFailure();
  return bytes;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function stringField(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function headerField(headers: Record<string, unknown>, name: string): string {
  const direct = stringField(headers[name]) || stringField(headers[name.toLowerCase()]);
  if (direct) return direct;
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() === name.toLowerCase()) return stringField(value);
  }
  return "";
}

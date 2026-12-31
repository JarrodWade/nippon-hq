import { isAiPilotActive, recordAiCall } from "./ai-health";
import type { AiEvidence, AiFeature, AiStatus } from "./ai-health-types";
import { answerMessage, readXaiStream, validStreamOutput, type XaiStream } from "./xai-stream";

const DEFAULT_MODEL = "grok-4.7";
/** Documented xAI API host: https://api.x.ai/v1 */
const DEFAULT_BASE = "https://api.x.ai/v1";
const ALLOWED_HOSTS = new Set(["api.grok.com", "us.api.grok.com", "api.x.ai"]);
const TIMEOUT_MS = 60_000;

/** Tabelog's terms bar reusing its content, so Grok never searches or opens it. */
export const EXCLUDED_DOMAINS = ["tabelog.com"];
/** The API caps search rounds, not single searches: one round can hold a few. */
export const MAX_SEARCH_TURNS = 4;

export type XaiFunctionTool = {
  type: "function";
  name: string;
  description: string;
  parameters: Record<string, unknown>;
};

export type XaiUserLocation = {
  type: "approximate";
  country?: string;
  city?: string;
  region?: string;
  timezone?: string;
};

export type XaiWebSearchTool = {
  type: "web_search";
  filters: { excluded_domains: string[] };
  user_location?: XaiUserLocation;
};

export type XaiTool = XaiFunctionTool | XaiWebSearchTool;

export type XaiContentPart =
  | { type: "input_text"; text: string }
  | { type: "input_image"; image_url: string; detail: "high" }
  | { type: "input_file"; file_id: string };

/** Items Grok returned go back exactly as they came: altered encrypted reasoning is rejected. */
export type XaiOutputItem = { type: string } & Record<string, unknown>;

export type XaiInputItem =
  | { role: "system" | "assistant"; content: string }
  | { role: "user"; content: string | XaiContentPart[] }
  | { type: "function_call_output"; call_id: string; output: string }
  | XaiOutputItem;

export type XaiToolCall = { callId: string; name: string; arguments: string };

export type XaiResult = {
  text: string;
  toolCalls: XaiToolCall[];
  output: XaiOutputItem[];
  citations: string[];
  searched: boolean;
};

export function xaiModel(): string {
  return process.env.XAI_MODEL?.trim() || DEFAULT_MODEL;
}

export function xaiBaseUrl(): string {
  const raw = (process.env.XAI_BASE_URL?.trim() || DEFAULT_BASE).replace(/\/+$/, "");
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error("XAI_BASE_URL is not a valid URL");
  }
  const loopback = url.hostname === "127.0.0.1" || url.hostname === "localhost";
  if (loopback && (url.protocol === "http:" || url.protocol === "https:")) return raw;
  if (url.protocol === "https:" && ALLOWED_HOSTS.has(url.hostname)) return raw;
  throw new Error("XAI_BASE_URL must be the Grok API host");
}

export function webSearchTool(place?: { country?: string; city?: string; region?: string; timeZone?: string } | null): XaiWebSearchTool {
  const tool: XaiWebSearchTool = { type: "web_search", filters: { excluded_domains: EXCLUDED_DOMAINS } };
  if (!place) return tool;
  const location: XaiUserLocation = { type: "approximate" };
  if (place.country) location.country = place.country;
  else if (!place.timeZone || place.timeZone === "Asia/Tokyo") location.country = "JP";
  if (place.city) location.city = place.city;
  if (place.region) location.region = place.region;
  if (place.timeZone) location.timezone = place.timeZone;
  return { ...tool, user_location: location };
}

export function isExcludedUrl(value: string): boolean {
  try {
    const host = new URL(value).hostname.toLowerCase();
    return EXCLUDED_DOMAINS.some((domain) => host === domain || host.endsWith(`.${domain}`));
  } catch {
    return true;
  }
}

type RawResponse = {
  usage?: unknown;
  status?: unknown;
  error?: unknown;
  output?: unknown;
  citations?: unknown;
};

function readOutput(body: RawResponse, chatStream: boolean): XaiResult {
  const output = (Array.isArray(body.output) ? body.output : []) as XaiOutputItem[];
  const texts: string[] = [];
  const toolCalls: XaiToolCall[] = [];
  const citations = new Set<string>();
  for (const item of output) {
    if (item.type === "function_call") {
      toolCalls.push({
        callId: String(item.call_id ?? ""),
        name: String(item.name ?? ""),
        arguments: typeof item.arguments === "string" ? item.arguments : "",
      });
    }
    if (item.type !== "message" || !Array.isArray(item.content)) continue;
    if (chatStream && !answerMessage(item)) continue;
    for (const part of item.content as { type?: string; text?: unknown; annotations?: unknown }[]) {
      if (part.type !== "output_text") continue;
      if (typeof part.text === "string") texts.push(part.text);
      for (const note of Array.isArray(part.annotations) ? part.annotations : []) {
        if (note?.type === "url_citation" && typeof note.url === "string") citations.add(note.url);
      }
    }
  }
  for (const url of Array.isArray(body.citations) ? body.citations : []) {
    if (typeof url === "string") citations.add(url);
  }
  return {
    text: texts.join("\n").trim(),
    toolCalls,
    output,
    citations: [...citations],
    searched: output.some((item) => item.type === "web_search_call"),
  };
}

// Keep timings even on a stream timeout. Search activity can overlap, so
// measure the active intervals reported by the reader, not individual calls.
function measuredStream(stream: XaiStream, started: number, evidence: AiEvidence): XaiStream {
  let activeAt: number | undefined;
  return {
    ...stream,
    onFirstEvent() {
      evidence.firstEventMs = Math.round(performance.now() - started);
      stream.onFirstEvent?.();
    },
    onSearch(active) {
      const now = performance.now();
      if (active) {
        evidence.firstSearchMs ??= Math.round(now - started);
        activeAt ??= now;
      } else if (activeAt !== undefined) {
        evidence.searchMs = Number(evidence.searchMs ?? 0) + Math.round(now - activeAt);
        activeAt = undefined;
      }
      stream.onSearch(active);
    },
  };
}

export async function xaiRespond(input: {
  feature: AiFeature;
  input: XaiInputItem[];
  tools: XaiTool[];
  /** A focused, read-only place lookup can finish with fewer hosted search turns. */
  focusedSearch?: boolean;
  stream?: XaiStream;
  format?: { name: string; schema: Record<string, unknown> };
  fetchImpl?: typeof fetch;
}): Promise<XaiResult> {
  const started = performance.now();
  const requestedModel = xaiModel();
  let body: RawResponse | null = null;
  let status: AiStatus = "failed";
  const timing: AiEvidence | undefined = input.feature === "chat" && isAiPilotActive() ? {} : undefined;
  try {
    const key = process.env.XAI_API_KEY?.trim() ?? "";
    if (!key) throw new Error("XAI_API_KEY is not set");
    const request: Record<string, unknown> = {
      model: requestedModel,
      input: input.input,
      tools: input.tools,
      store: false,
      // Low keeps a turn with a few searches inside the timeout; the model's default is high.
      reasoning: { effort: "low" },
      // Only a subsequent client tool round needs the encrypted continuation.
      ...(input.focusedSearch ? {} : { include: ["reasoning.encrypted_content"] }),
    };
    if (input.stream) request.stream = true;
    if (input.tools.some((tool) => tool.type === "web_search")) {
      const limit = input.focusedSearch ? 2 : MAX_SEARCH_TURNS;
      request.max_turns = limit;
      if (timing) timing.searchLimit = limit;
    }
    if (input.format) {
      request.text = {
        format: { type: "json_schema", name: input.format.name, schema: input.format.schema, strict: true },
      };
      // Inline markers would land inside the JSON strings. Annotations then list the sources met during search.
      request.include = ["reasoning.encrypted_content", "no_inline_citations"];
    }

    let response: Response;
    // A single nearby lookup has a useful Maps fallback. Avoid waiting a
    // full minute for that case; keep every other feature's deadline intact.
    const quickLookup = input.feature === "chat" && input.focusedSearch && input.format?.name === "nearest_place";
    const deadline = AbortSignal.timeout(quickLookup ? 20_000 : TIMEOUT_MS);
    try {
      response = await (input.fetchImpl ?? fetch)(`${xaiBaseUrl()}/responses`, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
        body: JSON.stringify(request),
        signal: deadline,
      });
    } catch (err) {
      // The original message is dropped because a malformed header error quotes the key.
      const timedOut = deadline.aborted || (err instanceof Error && err.name === "TimeoutError");
      status = timedOut ? "timeout" : "failed";
      throw new Error(timedOut ? "xAI timed out" : "xAI could not be reached");
    }
    if (timing) {
      timing.headersMs = Math.round(performance.now() - started);
      timing.providerStatus = response.status;
    }
    if (response.status === 429) status = "limited";
    if (response.status === 408 || response.status === 504) status = "timeout";
    if (!response.ok) throw new Error(`xAI returned ${response.status}`);
    try {
      const mime = input.stream && response.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
      body = input.stream && mime === "text/event-stream" && response.body
        ? await readXaiStream(response.body, timing ? measuredStream(input.stream, started, timing) : input.stream)
        : await response.json();
      if (input.stream && !validStreamOutput(body?.output)) throw new Error("Invalid completion");
    } catch (err) {
      status = deadline.aborted || (err instanceof Error && err.name === "TimeoutError") ? "timeout" : "invalid";
      throw new Error("xAI returned an unreadable response");
    }
    if (!body || body.error) throw new Error("xAI reported an error");
    if (body.status !== "completed") throw new Error("xAI did not finish the response");
    const result = readOutput(body, !!input.stream);
    status = "ok";
    return result;
  } finally {
    const searches = Array.isArray(body?.output)
      ? body.output.filter(item => item?.type === "web_search_call").length : undefined;
    recordAiCall(input.feature, requestedModel, status, started, body?.usage, searches, timing);
  }
}

/** Upload a PDF or document to xAI's Files API for `input_file` Responses calls. Returns null on error. */
export async function uploadXaiFile(
  bytes: Buffer,
  filename: string,
  mime = "application/pdf",
  fetchImpl?: typeof fetch,
): Promise<string | null> {
  const key = process.env.XAI_API_KEY?.trim() ?? "";
  if (!key) return null;
  try {
    const form = new FormData();
    form.append("purpose", "user_data");
    form.append("file", new File([new Uint8Array(bytes)], filename || "document.pdf", { type: mime }));
    const response = await (fetchImpl ?? fetch)(`${xaiBaseUrl()}/files`, {
      method: "POST",
      headers: { authorization: `Bearer ${key}` },
      body: form,
      signal: AbortSignal.timeout(30_000),
    });
    if (!response.ok) return null;
    const data = (await response.json()) as { id?: unknown } | null;
    return typeof data?.id === "string" && data.id.trim() ? data.id.trim() : null;
  } catch {
    return null;
  }
}

/** Best-effort deletion of a temporary file uploaded to xAI's Files API. */
export async function deleteXaiFile(fileId: string, fetchImpl?: typeof fetch): Promise<void> {
  const key = process.env.XAI_API_KEY?.trim() ?? "";
  if (!key || !fileId) return;
  try {
    await (fetchImpl ?? fetch)(`${xaiBaseUrl()}/files/${encodeURIComponent(fileId)}`, {
      method: "DELETE",
      headers: { authorization: `Bearer ${key}` },
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    // Best effort cleanup only.
  }
}

import { failureCodes } from "./import-diagnostics";
export const aiFeatures = ["chat", "selection", "memory", "places", "expense", "import", "document"] as const;
export type AiFeature = (typeof aiFeatures)[number];
export const aiStatuses = [
  "ok",
  "failed",
  "timeout",
  "limited",
  "invalid",
  "fallback",
  "blocked",
  "skipped",
  "partial",
] as const;
export type AiStatus = (typeof aiStatuses)[number];

export const aiMetrics = [
  ...failureCodes.map(code => `section_${code}` as const),
  "requested",
  "matched",
  "existing",
  "created",
  "saved",
  "skipped",
  "removed",
  "changed",
  "confirmed",
  "undone",
  "failed",
  "retried",
  "duplicate",
  "ambiguous",
  "unsupported",
  "refusal",
  "clarification",
  "committed",
  "verified",
  "readOnly",
  "claim",
  "hasReceipt",
  "toolCalls",
  "toolErrors",
  "searches",
  "citations",
  "recommendations",
  "selected",
  "words",
  "characters",
  "firstTextMs",
  "firstDeltaMs",
  "streamed",
  "reset",
  "elapsedMs",
  "acceptMs",
  "contextMs",
  "checksMs",
  "imageMs",
  "modelMs",
  "toolsMs",
  "commitMs",
  "headersMs",
  "providerStatus",
  "firstEventMs",
  "firstSearchMs",
  "searchMs",
  "searchLimit",
  "rounds",
  "summary",
  "items",
  "issues",
  "missing",
  "corrected",
  "edited",
  "discarded",
  "posted",
  "lineItems",
  "hasTax",
  "balanced",
  "currencyValid",
  "dateValid",
  "hasImage",
  "hasText",
  "hasFile",
  "hasSource",
  "reused",
  "reviewed",
  "flights",
  "trains",
  "stays",
  "activities",
  "participants",
  "amountChanged",
  "taxChanged",
  "linesChanged",
  "splitChanged",
  "categoryChanged",
  "dateChanged",
  "manual",
  "proposal",
  "followup",
  "saveIntent",
  "hasSources",
] as const;
export type AiMetric = (typeof aiMetrics)[number];
export type AiEvidence = Partial<Record<AiMetric, number | boolean>>;

export type AiEvent = {
  traceId: string;
  at: string;
  feature: AiFeature;
  kind: "call" | "outcome";
  status: AiStatus;
  evidence: AiEvidence;
  operationId?: string;
  model?: string;
  latencyMs?: number;
  inputTokens?: number;
  outputTokens?: number;
  cachedTokens?: number;
  reasoningTokens?: number;
  searches?: number;
};

import type { AiEvidence } from "./ai-health-types";
export const failureCodes = [
  "timeout",
  "provider",
  "schema",
  "coverage",
  "evidence",
  "booking",
  "privacy",
  "budget",
  "deadline",
  "empty",
] as const;
export type FailureCounts = Partial<Record<(typeof failureCodes)[number], number>>;

// Allow only fixed counters, even if upstream exceptions contain source material.
export function sectionFailures(value: unknown): FailureCounts {
  const out: FailureCounts = {};
  if (value && typeof value === "object")
    for (const k of failureCodes) {
      const n = (value as FailureCounts)[k];
      if (typeof n === "number" && Number.isSafeInteger(n) && n > 0) out[k] = Math.min(n, 10000);
    }
  return out;
}
export function sectionEvidence(counts?: FailureCounts): AiEvidence {
  return Object.fromEntries(Object.entries(sectionFailures(counts)).map(([k, n]) => ["section_" + k, n]));
}

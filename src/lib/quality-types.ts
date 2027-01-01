export type QualityScores = Record<"intent" | "accuracy" | "action" | "clarity" | "brevity", number | null>;
export type QualityWeek = {
  activeUsers: number;
  calls: number;
  failures: number;
  retries: number;
  medianMs: number | null;
  p95Ms: number | null;
  tokens: number;
  metered: number;
  costUsd: number | null;
  pricedCalls: number;
  judged: number;
  score: number | null;
};
export type QualityReport = {
  asOf: string;
  current: QualityWeek;
  previous: QualityWeek;
  members: Array<{ name: string; lastActive: string | null; grok: number; maps: number; features: string[] }>;
  features: Array<{
    name: string;
    users: number;
    calls: number;
    failures: number;
    retries: number;
    p95Ms: number | null;
    outcomes: number;
  }>;
  judge: {
    enabled: boolean;
    health?: "ready" | "access" | "unavailable";
    model: string;
    pending: number;
    failed: number;
    skipped: number;
    tokens: number;
    costUsd: number | null;
    scores: QualityScores;
    lastRun: string | null;
  };
  regressions: Array<{ id: string; title: string; scenario: string; expected: string; count: number }>;
  highlights: string[];
};
export type QualityResponse = { consent: boolean; report?: QualityReport };

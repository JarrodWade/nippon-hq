import { sql } from "./db";
import { FALLBACK_USD_PER_JPY } from "./money";

export type FxQuote = {
  rate: number;
  source: string;
  asOf: string;
  isFallback: boolean;
};

const FRANKFURTER = "https://api.frankfurter.dev/v2/rates?base=JPY&quotes=USD";

export function parseFrankfurterQuote(body: unknown): { rate: number; asOf: string } | null {
  if (Array.isArray(body)) {
    const row = body.find(
      (item) =>
        item &&
        typeof item === "object" &&
        (item as { quote?: unknown }).quote === "USD" &&
        typeof (item as { rate?: unknown }).rate === "number" &&
        typeof (item as { date?: unknown }).date === "string",
    ) as { rate: number; date: string } | undefined;
    if (row && row.rate > 0 && row.date) return { rate: row.rate, asOf: row.date };
    return null;
  }
  if (body && typeof body === "object") {
    const legacy = body as { date?: string; rates?: { USD?: number } };
    const rate = legacy.rates?.USD;
    if (typeof rate === "number" && rate > 0 && legacy.date) return { rate, asOf: legacy.date };
  }
  return null;
}

export async function getFxQuote(fetchImpl: typeof fetch = fetch): Promise<FxQuote> {
  const cached = await sql<{ rate: string; source: string; as_of: string; fetched_at: string }>(
    "select rate::text, source, as_of::text, fetched_at::text from fx_cache where id = 1",
  );
  const row = cached[0];
  if (row) {
    const ageMs = Date.now() - new Date(row.fetched_at).getTime();
    if (ageMs < 24 * 60 * 60 * 1000) {
      return { rate: Number(row.rate), source: row.source, asOf: row.as_of, isFallback: false };
    }
  }

  try {
    const response = await fetchImpl(FRANKFURTER, { redirect: "error", signal: AbortSignal.timeout(8000) });
    if (!response.ok) throw new Error(`fx ${response.status}`);
    const parsed = parseFrankfurterQuote(await response.json());
    if (!parsed) throw new Error("fx payload");
    await sql(
      `insert into fx_cache (id, rate, source, as_of, fetched_at)
       values (1, $1, $2, $3, now())
       on conflict (id) do update set rate = excluded.rate, source = excluded.source, as_of = excluded.as_of, fetched_at = now()`,
      [parsed.rate, "frankfurter", parsed.asOf],
    );
    return { rate: parsed.rate, source: "frankfurter", asOf: parsed.asOf, isFallback: false };
  } catch {
    if (row) {
      return { rate: Number(row.rate), source: row.source, asOf: row.as_of, isFallback: false };
    }
    return {
      rate: FALLBACK_USD_PER_JPY,
      source: "fallback",
      asOf: new Date().toISOString().slice(0, 10),
      isFallback: true,
    };
  }
}

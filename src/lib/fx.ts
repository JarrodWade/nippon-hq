import { sql } from "./db";
import { FALLBACK_USD_PER_JPY } from "./money";

export type FxQuote = {
  rate: number;
  source: string;
  asOf: string;
  isFallback: boolean;
};

const FRANKFURTER = "https://api.frankfurter.app/latest?from=JPY&to=USD";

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
    const body = (await response.json()) as { date?: string; rates?: { USD?: number } };
    const rate = body.rates?.USD;
    if (typeof rate !== "number" || !(rate > 0) || !body.date) throw new Error("fx payload");
    await sql(
      `insert into fx_cache (id, rate, source, as_of, fetched_at)
       values (1, $1, $2, $3, now())
       on conflict (id) do update set rate = excluded.rate, source = excluded.source, as_of = excluded.as_of, fetched_at = now()`,
      [rate, "frankfurter", body.date],
    );
    return { rate, source: "frankfurter", asOf: body.date, isFallback: false };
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

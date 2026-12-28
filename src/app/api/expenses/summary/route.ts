import { listExpenses } from "@/lib/expenses";
import { json, withTrip } from "@/lib/http";

type ExpenseSummary = {
  nativeUsdCents?: number;
  loggedCount: number;
  loggedTotalJpy: number;
  loggedTotalUsd: number;
  draftCount: number;
  failedCount: number;
};

export async function GET(request: Request) {
  return withTrip(request, {}, async () => {
    const summary: ExpenseSummary = {
      loggedCount: 0,
      loggedTotalJpy: 0,
      loggedTotalUsd: 0,
      draftCount: 0,
      failedCount: 0,
    };
    let usdCents = 0;
    for (const { status, payload } of await listExpenses()) {
      if (status === "discarded") continue;
      if (status === "draft") {
        summary.draftCount++;
        continue;
      }
      if (status === "failed") summary.failedCount++;
      summary.loggedCount++;
      if (payload.currency === "USD") {
        summary.nativeUsdCents = (summary.nativeUsdCents ?? 0) + payload.totalCents;
        usdCents += payload.totalCents;
      } else {
        summary.loggedTotalJpy += payload.totalJpy;
        usdCents += Math.round(payload.totalUsd * 100);
      }
    }
    summary.loggedTotalUsd = usdCents / 100;
    return json({ summary });
  });
}

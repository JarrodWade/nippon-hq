import { after } from "next/server";
import { outsideTransaction, sql } from "./db";

// Only successful, authenticated interactions. Exclude prefetch, background
// sync and chat polling. One last-seen entry per feature per UTC day.
const sections = new Map(
  Object.entries({
    trips: "Trips",
    bootstrap: "Journey",
    ideas: "Activities",
    messages: "Chat",
    tickets: "Tickets",
    wallet: "Receipts",
    friends: "Friends",
    offline: "Offline",
    expenses: "Expenses",
    documents: "Documents",
    import: "Imports",
    places: "Places",
    flights: "Flights",
    stays: "Stays",
    trains: "Trains",
    transit: "Transit",
    "visit-japan": "Visit Japan",
  }),
);

export async function noteActivity(userId: string, request: Request) {
  if (
    request.headers.has("x-nippon-poll") ||
    (request.headers.has("x-nippon-sync") && !request.headers.has("x-nippon-initial")) ||
    request.headers.has("next-router-prefetch") ||
    /prefetch/i.test(request.headers.get("purpose") ?? request.headers.get("sec-purpose") ?? "")
  )
    return;
  const url = new URL(request.url);
  if (url.pathname === "/api/expenses/summary") return;
  const section = url.pathname.split("/")[2];
  if (
    request.method === "GET" &&
    (url.searchParams.has("inbox") ||
      url.searchParams.has("photo") ||
      url.searchParams.has("id") ||
      section === "friends")
  )
    return;
  const feature = sections.get(section);
  if (
    !feature ||
    (section === "messages" &&
      request.method === "GET" &&
      (url.searchParams.has("after") || url.searchParams.has("requestId")))
  )
    return;
  const persist = async () => {
    try {
      await outsideTransaction(() =>
        sql(
          `insert into quality_activity(user_id,feature) values ($1,$2)
         on conflict(user_id,day,feature) do update set seen_at=now(),interactions=quality_activity.interactions+1`,
          [userId, feature],
        ),
      );
    } catch {
      /* No retries on the user's request path. */
    }
  };
  if (process.env.VITEST === "true") return persist();
  try {
    after(persist);
  } catch {
    /* Request already closed. */
  }
}

import { aroundEach, beforeAll } from "vitest";
import { sql } from "../src/lib/db";
import { runWithTrip, MAY_TRIP_ID } from "../src/lib/trip-context";

beforeAll(async () => {
  process.env.VITEST = "true";
  process.env.PGLITE_MEMORY = "1";
  process.env.ADMIN_PASSWORD ??= "throwaway-gate-password";
  await sql("select 1");
});

aroundEach((runTest) => {
  return runWithTrip({ tripId: MAY_TRIP_ID, user: { id: "m-jarrod", name: "Jarrod" }, role: "owner" }, runTest);
});

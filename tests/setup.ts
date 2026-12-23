import { beforeAll } from "vitest";
import { sql } from "../src/lib/db";
import { enterTrip, MAY_TRIP_ID } from "../src/lib/trip-context";

beforeAll(async () => {
  process.env.VITEST = "true";
  process.env.PGLITE_MEMORY = "1";
  process.env.ADMIN_PASSWORD ??= "throwaway-gate-password";
  await sql("select 1");
  enterTrip({ tripId: MAY_TRIP_ID, user: { id: "m-jarrod", name: "Jarrod" }, role: "owner" });
});

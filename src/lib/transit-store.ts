import { createHash } from "node:crypto";
import type { Bootstrap, ManualEstimate } from "./contract";
import { addDays } from "./dates";
import { sql } from "./db";
import { buildJourney, connection } from "./journey";
import { leaveBy, transferSignature, transferWindow, japanTransfer } from "./journey-transit";
import type { Viewer } from "./flight-people";
import { listTripMembers } from "./trips";
import { listFlights } from "./flights";
import { getTrip, listCities, listIdeas, listStays } from "./plan";
import { listTrains } from "./trains";
import { currentTripId, currentUser } from "./trip-context";

function* transfers(source: Parameters<typeof buildJourney>[0], viewer: Viewer) {
  const { days } = buildJourney(source, viewer);
  for (const [index, { date, items }] of days.entries()) {
    const next = days[index + 1];
    for (const [i, from] of items.entries()) {
      const tomorrow = i + 1 === items.length;
      const to = tomorrow ? next?.date === addDays(date, 1) && next.items[0] : items[i + 1];
      if (!to) continue;
      const link = connection(from, to, source.trip.transportMode);
      if (!link) continue;
      const plan = transferWindow(from, to, date, tomorrow, source.cities, source.trip.transportMode);
      const key = transferSignature(from, to, date, tomorrow, link, plan);
      const signature = createHash("sha256").update(key).digest("hex");
      yield { key, signature, date, fromKey: from.key, plan, tomorrow,
        japan: japanTransfer(from, to, source.cities, source.trip.transportMode, source.trip.destinationCountry) };
    }
  }
}

export async function currentTransfer(key: string) {
  const source = { trip: await getTrip(), cities: await listCities(), stays: await listStays(),
    flights: await listFlights(), trains: await listTrains(), ideas: await listIdeas(currentUser().id) };
  const viewer = { me: currentUser(), members: await listTripMembers(currentTripId()) };
  for (const transfer of transfers(source, viewer)) if (transfer.key === key) return transfer;
  return null;
}

export async function personalTransit(source: Bootstrap) {
  const rows = await sql<ManualEstimate & { signature: string | null; showTransit: boolean }>(
    `select m.show_transit as "showTransit", e.signature, e.travel, e.buffer, e.confirmed
       from trip_members m
       left join journey_estimates e on e.trip_id=m.trip_id and e.user_id=m.user_id
      where m.trip_id=$1 and m.user_id=$2`,
    [currentTripId(), currentUser().id],
  );
  const estimates: Record<string, ManualEstimate> = {};
  const result = { showTransit: rows[0]?.showTransit ?? false, estimates };
  if (!rows[0]?.signature) return result;
  const bySignature = new Map(rows.map(row => [row.signature, row]));
  for (const { key, signature } of transfers(source, source)) {
    const row = bySignature.get(signature);
    if (row) estimates[key] = { travel: row.travel, buffer: row.buffer, confirmed: row.confirmed };
  }
  return result;
}

export async function setTransitVisibility(showTransit: boolean) {
  const [saved] = await sql<{ showTransit: boolean }>(
    `update trip_members set show_transit=$3 where trip_id=$1 and user_id=$2
     returning show_transit as "showTransit"`,
    [currentTripId(), currentUser().id, showTransit],
  );
  return saved;
}

export async function saveEstimate(leg: NonNullable<Awaited<ReturnType<typeof currentTransfer>>>, value: ManualEstimate | null) {
  const args = [currentTripId(), currentUser().id, leg.date, leg.fromKey, leg.signature];
  if (!value) {
    await sql("delete from journey_estimates where trip_id=$1 and user_id=$2 and day=$3 and from_key=$4 and signature=$5", args);
    return true;
  }
  if (leg.plan) {
    const result = leaveBy(leg.plan, String(value.travel), String(value.buffer), value.confirmed);
    if (!result || typeof result === "string") return false;
  } else if (value.buffer || value.confirmed) return false;
  await sql(
    `insert into journey_estimates (trip_id,user_id,day,from_key,signature,travel,buffer,confirmed)
     values ($1,$2,$3,$4,$5,$6,$7,$8)
     on conflict (trip_id,user_id,day,from_key) do update set signature=excluded.signature,
       travel=excluded.travel, buffer=excluded.buffer, confirmed=excluded.confirmed`,
    [...args, value.travel, value.buffer, value.confirmed],
  );
  return true;
}

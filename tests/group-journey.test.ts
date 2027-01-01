import { afterEach, expect, it, vi } from "vitest";
import { cityLine } from "@/lib/journey-city-line";
import { activityDayContext } from "@/lib/activity-day";
import { buildTurnTools, selectDocumentsForAssistant } from "@/lib/assistant";
import { departurePreview } from "@/lib/chat-stream";
import type { City, Flight, Idea, Reservation, Stay, Train, TripFolderDocument } from "@/lib/contract";
import { groupFlightsByPerson, participates } from "@/lib/flight-people";
import { buildJourney } from "@/lib/journey";
import { journeyChecks } from "@/lib/journey-checks";
import { displayTrip } from "@/lib/journey-range";
import { journeyToday } from "@/lib/journey-today";
import { essentials } from "@/lib/offline";
import { weatherStops } from "@/lib/weather/journey";
import { extractVisitJapanPrep } from "@/lib/visit-japan-prep";
import { GET as offline } from "@/app/api/offline/route";
import { openTestSession, readHeaders } from "./helpers";
import * as flights from "@/lib/flights";
import { createTrip, addTripMember, removeTripMember, listTripCardsForUser } from "@/lib/trips";
import { currentUser, runWithTrip } from "@/lib/trip-context";
import { insertMessage } from "@/lib/store";
import { ChatTiming } from "@/lib/chat-timing";
import { finishAssistantReply } from "@/lib/chat-reply";
import * as xai from "@/lib/xai";

const members = ["Aki","Ben","Aki","Rin"].map((name, i) => ({ name, id: String(i) }));
const viewer = { me: members[0], members };
const date = "2031-04-04";
const privateDoc = { id: "hidden", name: "private.pdf", mime: "application/pdf" };
const visibleDoc = { ...privateDoc, id: "visible", name: "ticket.pdf" };
const ticket: Reservation = {
  id: "other", revision: "r1", bookerId: "1", canManage: false, canView: false,
  riders: [{ memberId: "1", seat: "8A" }, { memberId: "0", seat: "8B" }],
  notes: "SECRET", confirmation: "OTHER-PNR", documents: [privateDoc],
};
const flight: Flight = {
  id: "shared", airline: "ANA", flightNumber: "11", fromPlace: "TPE", toPlace: "KIX",
  departAt: date + "T09:00", arriveAt: date + "T13:00", travelers: "Ben", participantIds: ["0","1"],
  confirmation: "SECRET", confirmationUrl: "https://private.test", notes: "SECRET", updatedBy: null,
  documents: [privateDoc], reservations: [ticket, { ...ticket, id: "mine", riders: [], notes: "",
    confirmation: "MY-PNR", documents: [visibleDoc], canView: true }],
};
const train: Train = {
  id: "train", origin: "Kyoto", destination: "Tokyo", date, departTime: "12:00", arriveTime: "14:00", arriveDate: date,
  seat: "", car: "", trainName: "Hikari", trainNumber: "1", travelers: "Everyone", participantIds: ["1","2","3"],
  updatedBy: null, notes: "", documents: [], confirmation: "", confirmationUrl: null,
};
const stay: Stay = {
  id: "hotel", name: "Kyoto Inn", cityId: "Kyoto", checkIn: date, checkOut: "2031-04-06",
  checkInTime: "15:00", checkOutTime: null, participantIds: null, notes: "", documents: [], updatedBy: null,
  mapUrl: null, url: null, confirmationImageId: null, confirmationUrl: null,
};
const cities = ["Kyoto","Tokyo"].map(name => ({ id: name, name, timeZone: "Asia/Tokyo" } as City));
const plan = {
  trip: { name: "Four travelers", windowNote: "", month: 4 }, cities, trains: [train],
  stays: [stay, { ...stay, name: "Tokyo Inn", id: "tokyo", cityId: "Tokyo", participantIds: ["2"] }],
  flights: [flight, { ...flight, id: "unresolved", participantIds: [], departAt: null, arriveAt: null }],
  ideas: [
    { id: "drive", category: "travel", title: "Drive", scheduledDate: "2031-04-01", participantIds: ["1"] },
    { id: "event", category: "events", title: "Show", scheduledDate: date, participantIds: ["1"] },
    { id: "coffee", category: "coffee", title: "Kissa", participantIds: ["1"] },
    { id: "food", category: "food", title: "Ramen", participantIds: [] },
    { id: "ride", category: "travel", title: "Bus", participantIds: ["3"] },
  ].map(row => ({ ...row, notes: "", area: "", documents: [], mapUrl: null, cityId: null, startTime: null } as unknown as Idea)),
};

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); });

it("uses stable IDs across duplicate names, personal day lodging, transfers, weather, conflicts and Japan entry", () => {
  const shared = buildJourney(plan);
  const personal = buildJourney(plan, viewer);
  expect(shared.days[0].date).toBe("2031-04-01");
  expect(shared.review).toHaveLength(1);
  expect(shared.backlog.map(i => i.title)).toContain("Bus");
  expect(displayTrip(plan, viewer).startDate).toBe(date);
  expect(personal.review).toEqual([]);
  expect(personal.days[0].items.map(i => i.label)).toEqual(["ANA 11", "Kyoto Inn", "Show", "Kyoto Inn"]);
  expect(personal.backlog.map(i => i.title)).toEqual(["Kissa", "Ramen"]);
  expect(activityDayContext(personal.days[0], cities).place).toBe("Kyoto");
  expect(cityLine(personal.days).segments.map(segment => segment.city)).toEqual(["Kyoto"]);
  const day = shared.days.find(d => d.date === date)!;
  expect(weatherStops(day, cities, viewer).map(c => c.name)).toEqual(["Kyoto"]);
  expect(journeyChecks(shared.days, { ...viewer, cities, stays: plan.stays }).size).toBe(0);
  const summary = journeyToday(shared.days, cities, new Date(date + "T02:00Z"), "Asia/Tokyo", viewer);
  expect(summary?.tonight?.label).toBe("Kyoto Inn");
  expect(summary?.next?.item.label).toBe("ANA 11");
  expect(extractVisitJapanPrep(plan.flights, plan.stays, cities, viewer).firstStay?.name).toBe("Kyoto Inn");
  const groups = groupFlightsByPerson(plan.flights, members, "1");
  expect(groups.map(g => [g.key, g.flights.length])).toEqual([
    ["member:1",1], ["member:0",1], ["member:2",0], ["member:3",0], ["review",1],
  ]);
  expect(plan.stays).toHaveLength(2);
  expect(plan.trains).toHaveLength(1);
});

it("removes personal prompts and tickets when deselected, even with stale labels or a matching name", () => {
  const removed = { ...flight, participantIds: ["1"], travelers: "Everyone" };
  expect(participates(removed, viewer)).toBe(false);
  expect(participates(flight, { ...viewer, members: members.slice(1) })).toBe(false);
  expect(departurePreview("When is my next flight?", { flights: [removed], trains: [], viewer }, 0)).toBeUndefined();
  expect(departurePreview("When is my next flight?", { flights: [flight], trains: [], viewer }, 0)).toContain("09:00");
  const documents = [{ kind: "file", attachedKind: "flight", attachedId: "shared",
    name: "private.pdf", imageId: "hidden" } as TripFolderDocument];
  const copy = essentials({ ...plan, documents }, viewer);
  expect(copy.choices.map(d => d.id)).toEqual(["visible"]);
  expect(JSON.stringify(copy)).toContain("MY-PNR");
  expect(JSON.stringify(copy)).toContain("Seat 8B");
  expect(JSON.stringify(copy)).not.toMatch(/8A|SECRET|OTHER-PNR|private.pdf|Tokyo Inn|Hikari|Drive/);
  const after = essentials({ ...plan, flights: [removed], documents }, viewer);
  expect(after.choices).toEqual([]);
  expect(JSON.stringify(after)).not.toMatch(/MY-PNR|ANA 11|8B/);
});

it("changes the offline access scope on revocation without sending hidden confirmations or filenames", async () => {
  const cookie = await openTestSession();
  const read = async () => (await offline(new Request("https://local/api/offline?prepare", { headers: readHeaders(cookie) }))).json();
  const query = vi.spyOn(flights, "listFlights").mockResolvedValue([{ ...flight, participantIds: null }]);
  const before = await read();
  expect(before.choices).toContainEqual(expect.objectContaining({ id: "visible" }));
  query.mockResolvedValue([{ ...flight, participantIds: null, reservations: [ticket] }]);
  const after = await read();
  expect(after.scope).not.toEqual(before.scope);
  expect(JSON.stringify(after)).not.toMatch(/MY-PNR|OTHER-PNR|SECRET|private.pdf|ticket.pdf/);
});

it("limits Chat to schedule fields, even for authorized tickets, and keeps shared activities", async () => {
  const query = "What's my itinerary?";
  vi.stubEnv("XAI_API_KEY", "synthetic");
  vi.spyOn(flights, "listFlights").mockResolvedValue([{ ...flight, participantIds: [currentUser().id] },
    { ...flight, id: "else", flightNumber: "FOREIGN", participantIds: ["other"] }]);
  const model = vi.spyOn(xai, "xaiRespond").mockImplementation(async () => ({
    text: "Schedule", citations: [], searched: false, output: [],
    toolCalls: model.mock.calls.length === 1 ? [{ name: "read_trip", callId: "one", arguments: "{}" }] : [],
  }));
  const requestId = "synthetic-personal-journey";
  await insertMessage({ requestId, authorId: currentUser().id, role: "user", text: query });
  await finishAssistantReply({ requestId, text: query, me: currentUser().name, members: [currentUser().name],
    sessionHash: "synthetic", imageId: null, imageMime: null, timeZone: "Asia/Tokyo" }, new ChatTiming(), () => {});
  expect(model).toHaveBeenCalledTimes(2);
  const context = JSON.stringify(model.mock.calls[1][0].input);
  expect(context).toContain("ANA 11");
  expect(context).not.toMatch(/FOREIGN|OTHER-PNR|MY-PNR|private.test|SECRET|private.pdf/);
  const tools = buildTurnTools(cities, plan.trip, query).filter(t => t.type === "function" && /_(flight|train|hotel)$/.test(t.name));
  expect(JSON.stringify(tools)).not.toMatch(/confirmation|reservationUrl|grantIds|holderIds|travelers/);
  const docs = selectDocumentsForAssistant([{ name: "Flight", body: "SECRET https://private.test", extractedItems: [ticket] } as unknown as TripFolderDocument]);
  expect(JSON.stringify(docs)).not.toMatch(/SECRET|private.test|OTHER-PNR/);
});

it("keeps separate reservations private across roster changes, grants, revocation and rejoining", async () => {
  const owner = currentUser();
  const trip = await createTrip(owner, { name: "Four travelers" });
  for (const id of ["m-joel", "m-robby", "m-sam"]) await addTripMember(trip.id, id);
  const cookie = await openTestSession("Joel");
  const read = () => offline(new Request("https://local/api/offline?prepare", { headers: readHeaders(cookie, trip.id) }));
  const actor = { name: owner.name, via: "app" as const };
  await runWithTrip({ tripId: trip.id, user: owner, role: "owner" }, async () => {
    const { value } = await flights.createFlight({
      fromPlace: "TPE", toPlace: "KIX", flightNumber: "NH123", departAt: date + "T09:00", arriveAt: date + "T13:00",
      participantIds: [owner.id], reservation: { riders: [{ memberId: owner.id }], confirmation: "OWNER-ONLY" },
    }, actor);
    expect(JSON.stringify(await (await read()).json())).not.toContain("NH123");
    await flights.updateFlight(value.id, { participantIds: [owner.id, "m-joel"] }, actor);
    const joined = await (await read()).json();
    expect(JSON.stringify(joined.plan)).toContain("NH123");
    expect(JSON.stringify(joined)).not.toContain("OWNER-ONLY");
    await runWithTrip({ tripId: trip.id, user: { id: "m-joel", name: "Joel" }, role: "member" }, async () => {
      await flights.updateFlight(value.id, { reservation: {
        riders: [{ memberId: "m-joel", seat: "3A" }], confirmation: "SECOND-TICKET",
      } }, { ...actor, name: "Joel" });
    });
    const ticket = value.reservations![0];
    const grant = await flights.updateFlight(value.id, { reservation: { ...ticket, grantIds: ["m-joel"] } }, actor);
    const allowed = await (await read()).json();
    expect(JSON.stringify(allowed.plan)).toContain("OWNER-ONLY");
    expect(JSON.stringify(allowed.plan)).toContain("SECOND-TICKET");
    const own = grant!.value.reservations!.find(r => r.id === ticket.id)!;
    const revoked = await flights.updateFlight(value.id, { reservation: { ...own, grantIds: [] } }, actor);
    const denied = await (await read()).json();
    expect(denied.scope).not.toEqual(allowed.scope);
    expect(JSON.stringify(denied.plan)).not.toContain("OWNER-ONLY");
    expect(JSON.stringify(denied.plan)).toContain("SECOND-TICKET");
    expect(JSON.stringify(denied.plan)).toContain("Seat 3A");
    await flights.updateFlight(value.id, { reservation: {
      ...revoked!.value.reservations!.find(r => r.id === ticket.id)!, grantIds: ["m-joel"],
    } }, actor);
    await removeTripMember(trip.id, "m-joel");
    expect((await read()).status).toBe(404);
    await addTripMember(trip.id, "m-joel");
    expect(JSON.stringify(await (await read()).json())).not.toContain("OWNER-ONLY");
    await flights.updateFlight(value.id, { participantIds: [owner.id] }, actor);
    expect(JSON.stringify(await (await read()).json())).not.toContain("NH123");
    expect((await listTripCardsForUser("m-joel")).find(t => t.id === trip.id)?.startDate).toBeNull();
    expect((await listTripCardsForUser(owner.id)).find(t => t.id === trip.id)?.startDate).toBe(date);
  });
});

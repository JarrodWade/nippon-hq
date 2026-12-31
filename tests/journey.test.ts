import { essentials } from "../src/lib/offline";
import { describe, expect, it } from "vitest";
import { buildJourney, connection, connectionLabel, movableRows, placement } from "../src/lib/journey";
import { activityMapLink, directions, googleMapsLocation, ideaLocation, mapPoint } from "../src/lib/journey-places";
import { currentTransfer } from "../src/lib/transit-store";
import { leaveBy, transferSignature, transferWindow } from "../src/lib/journey-transit";
import { journeyToday } from "../src/lib/journey-today";
import { displayTrip } from "../src/lib/journey-range";
import { createFlight, listFlights } from "../src/lib/flights";
import { createTrain, listTrains } from "../src/lib/trains";
import { createCity, createIdea, createStay, getTrip, listCities, listIdeas, listStays, updateIdea } from "../src/lib/plan";
import { addTripMember, createTrip, deleteTrip, listTripCardsForUser, listTripMembers } from "../src/lib/trips";
import { currentUser, runWithTrip } from "../src/lib/trip-context";
import { demoReply } from "../src/lib/demo";
import { undoChange } from "../src/lib/changes";

const actor = { name: "Aki", via: "app" as const };

async function fixture(run: (id: string) => Promise<void>) {
  const user = currentUser();
  const trip = await createTrip(user, { name: "Synthetic journey" });
  try {
    await runWithTrip({ tripId: trip.id, user, role: "owner" }, () => run(trip.id));
  } finally {
    await deleteTrip(trip.id, user.id);
  }
}
async function data() {
  return {
    trip: await getTrip(), cities: await listCities(), stays: await listStays(),
    flights: await listFlights(), trains: await listTrains(), ideas: await listIdeas(null),
  };
}
async function journey() { return buildJourney(await data()); }

describe("Journey and shared trip summaries", () => {
  it("builds personal dates, transfers, review and offline days while keeping the whole booking list", () => fixture(async id => {
    for (const user of ["m-joel", "m-sam", "m-robby"]) await addTripMember(id, user);
    const members = await listTripMembers(id);
    const date = "2032-04-02";
    const leg = { fromPlace: "HND", toPlace: "CTS", airline: "NH" };
    await createFlight({ ...leg, flightNumber: "1", travelers: "Joel", departAt: "2032-03-30T20:00", arriveAt: "2032-03-31T01:00" }, actor);
    await createFlight({ ...leg, flightNumber: "2", travelers: "Jarrod, Sam", departAt: date + "T09:00", arriveAt: date + "T11:00" }, actor);
    await createFlight({ ...leg, flightNumber: "3", travelers: "Joel", departAt: date + "T10:00", arriveAt: date + "T12:00" }, actor);
    await createFlight({ ...leg, flightNumber: "4", travelers: "UNKNOWN/PERSON" }, actor);
    await createFlight({ ...leg, flightNumber: "5", travelers: "", departAt: "2032-04-04T13:00", arriveAt: "2032-04-04T15:00" }, actor);
    await createTrain({ origin:"Sapporo", destination:"Otaru", trainName:"Rapid", date, departTime:"14:30", travelers:"Joel" }, actor);
    await createStay({name:"Inn", checkIn:date, checkOut:"2032-04-03"}, actor);
    await createIdea({title:"Drive",category:"travel",scheduledDate:date,startTime:"17:30"}, actor);
    const source = await data();
    const viewer = {me:currentUser(), members};
    const {days, review} = buildJourney(source, viewer);
    expect(days.map(d=>d.date)).toEqual([date,"2032-04-03","2032-04-04"]);
    expect(review).toEqual([]);
    expect(days[0].items.map(i=>i.kind)).toEqual(["flight","idea","hotel"]);
    expect(days[0].items[0].label).toBe("NH 2");
    expect(journeyToday(days, [], new Date("2032-04-02T00:00:00+09:00"), "Asia/Tokyo", viewer)?.next?.item.label).toBe("NH 2");
    const [from,to] = days[0].items;
    const signature = transferSignature(from,to,date,false,connection(from,to)!,transferWindow(from,to,date,false,[]));
    expect(await currentTransfer(signature)).not.toBeNull();
    expect(displayTrip(source, viewer).startDate).toBe(date);
    expect((await listTripCardsForUser(viewer.me.id)).find(t=>t.id===id)?.startDate).toBe(date);
    expect((await listTripCardsForUser("m-joel")).find(t=>t.id===id)?.startDate).toBe("2032-03-30");
    const {plan} = essentials({...source,documents:[]},viewer);
    expect(plan.days[0].date).toBe(date);
    expect(JSON.stringify(plan)).not.toMatch(/NH [134]/);
    for (const me of members) {
      const rows = buildJourney(source, {me,members}).days.flatMap(d=>d.items).filter(i=>i.kind==="flight");
      expect(rows.map(r=>r.label)).toEqual(me.name === "Joel" ? ["NH 1","NH 1","NH 3","NH 5"] :
        me.name === "Robby" ? ["NH 5"] : ["NH 2","NH 5"]);
    }
    expect(buildJourney(source).review).toHaveLength(1);
    expect(source.flights).toHaveLength(5);
  }));

  it("projects offline bookings, Japanese addresses and backlog without retaining unselected documents", () => fixture(async () => {
    await createFlight({ fromPlace: "SEA", toPlace: "HND", departAt: "2027-03-01T14:30",
      arriveAt: "2027-03-02T19:20", confirmation: "AIR-ABC" }, actor);
    await createStay({ name: "Inn", checkIn: "2027-03-02", checkOut: "2027-03-03", notes: "住所：東京都千代田区" }, actor);
    await createTrain({ origin: "Tokyo", destination: "Kyoto", date: "2027-03-03", departTime: "15:00",
      arriveTime: "17:10", confirmation: "TRAIN-ABC" }, actor);
    await createIdea({ title: "Cafe", category: "coffee" }, actor);
    const source = await data();
    const attachment = { name: "secret.pdf", id: "image", mime: "application/pdf" };
    source.stays[0].reservations![0].documents = [attachment];
    const { plan, choices } = essentials({ ...source, documents: [] });
    expect(plan.days[1].rows.join(" ")).toContain("AIR-ABC");
    expect(plan.days[2].rows.join(" ")).toContain("TRAIN-ABC");
    expect(plan.stays[0]).toContain("住所：東京都千代田区");
    expect(plan.backlog).toContain("Cafe");
    expect(choices[0].id).toBe("image");
    expect(JSON.stringify(plan)).not.toContain("secret.pdf");
  }));

  it("uses both local dates, anchors a Jiufen round trip and routes to the next actual stop", () => fixture(async id => {
    await createFlight({ fromPlace: "PHX", toPlace: "TPE", departAt: "2027-03-01T14:30", arriveAt: "2027-03-02T19:20" }, actor);
    await createStay({ name: "Taipei Inn", checkIn: "2027-03-02", checkOut: "2027-03-04", checkOutTime: "08:00" }, actor);
    await createIdea({ title: "Jiufen Old Street", scheduledDate: "2027-03-03", category: "sites" }, actor);
    await createFlight({ fromPlace: "TPE", toPlace: "KIX", departAt: "2027-03-04T11:00", arriveAt: "2027-03-04T14:20" }, actor);
    await createStay({ name: "Kyoto Inn", checkIn: "2027-03-04", checkOut: "2027-03-06", checkInTime: "17:00" }, actor);
    await createIdea({ title: "Maybe", category: "coffee" }, actor);
    const source = await data();
    const { days, backlog } = buildJourney(source);
    expect(source.cities).toEqual([]);
    expect(days).toHaveLength(6);
    expect(days[0].items[0]).toMatchObject({ time: "14:30", enter: "PHX Airport", exit: "" });
    const [arrival, hotel] = days[1].items;
    expect(arrival).toMatchObject({ arrival: true, time: "19:20", enter: "", exit: "TPE Airport" });
    expect(connection(days[0].items[0], arrival)).toBeNull();
    expect(connection(arrival, hotel)).toContain("origin=TPE+Airport");
    expect(days[2].items.map(i => i.label)).toEqual(["Taipei Inn", "Jiufen Old Street", "Taipei Inn"]);
    const [out, flight, checkIn] = days[3].items;
    expect(out).toMatchObject({ time: "08:00", phase: "out" });
    expect(connection(out, flight)).toContain("destination=TPE+Airport");
    expect(connection(flight, checkIn)).toContain("destination=Kyoto+Inn&travelmode=transit&origin=KIX+Airport");
    expect(checkIn).toMatchObject({ time: "17:00", phase: "in" });
    expect(days[4].items).toMatchObject([{ phase: "night" }]);
    expect(days[5].items).toMatchObject([{ phase: "out" }]);
    expect(backlog).toMatchObject([{ title: "Maybe" }]);
    const summary = (await listTripCardsForUser(currentUser().id)).find(t => t.id === id);
    expect(summary).toMatchObject({ ...displayTrip(source), backlogCount: 1, dayCount: 6 });
    expect(source.trip.startDate).toBeNull();

    await createTrain({ origin: "Kansai Airport", destination: "Kyoto", trainName: "Haruka", date: "2027-03-04",
      departTime: "15:00", arriveTime: "16:20" }, actor);
    const transfer = (await journey()).days[3].items;
    expect(transfer.map(i => i.kind)).toEqual(["hotel", "flight", "train", "hotel"]);
    expect(connection(transfer[2], transfer[3])).toContain("origin=Kyoto+Station");
    expect(transfer.slice(1).map((i,n) => connection(transfer[n], i))).not.toContain(connection(flight, checkIn));
  }));

  it("orders across cities without altering booked times and restores the order on undo", () => fixture(async () => {
    const scheduledDate = "2027-03-05";
    const { value: osaka } = await createCity({ name: "Osaka", startDate: "2027-04-02", dayCount: 1 }, actor);
    await createIdea({ title: "Glitch Coffee", category: "coffee", scheduledDate, startTime: "09:00", cityId: osaka.id }, actor);
    await createIdea({ title: "Kyoto tea", category: "events", scheduledDate, startTime: "15:00" }, actor);
    const { value: walk } = await createIdea({ title: "Walk", category: "sites", scheduledDate }, actor);
    const day = (await journey()).days[0];
    expect(placement(day, day.items[0].key.slice(5), 1)).toBeNull();
    const move = await updateIdea(walk.id, placement(day, walk.id, 1)!, actor);
    const rows = movableRows((await journey()).days[0]);
    expect(rows.map(i => [i.label, i.time])).toEqual([["Glitch Coffee","09:00"], ["Walk",null], ["Kyoto tea","15:00"]]);
    expect(move?.value.startTime).toBeNull();
    await undoChange(move!.changeId!, actor.name);
    expect((await journey()).days[0]).toEqual(day);
  }));

  it("counts overlapping calendar dates once and preserves return visits and overnight rail", () => fixture(async id => {
    for (const [name, start] of [["Tokyo","10"], ["Sapporo","12"], ["Tokyo","14"]]) {
      await createCity({ name, startDate: "2027-03-" + start, dayCount: 3 }, actor);
    }
    for (const [origin, destination, start] of [["Tokyo","Sapporo","11"], ["Sapporo","Tokyo","13"]]) {
      await createTrain({ origin, destination, date: "2027-03-" + start, departTime: "23:30", arriveTime: "06:00" }, actor);
    }
    const { days } = await journey();
    expect(days).toHaveLength(7);
    expect(days[2].items).toMatchObject([{ arrival: true, time: "06:00", exit: "Sapporo Station" }]);
    expect(days[4].items).toMatchObject([{ arrival: true, exit: "Tokyo Station" }]);
    expect((await listTripCardsForUser(currentUser().id)).find(t => t.id === id)).toMatchObject({
      startDate: days[0].date, endDate: days[6].date, dayCount: 7,
    });
  }));

  it("keeps incomplete bookings reviewable, avoids routing to unknown endpoints, and supports trip-day chat", () => fixture(async () => {
    await createStay({ name: "Undated hotel" }, actor);
    await createTrain({ origin: "Tokyo", destination: "TBD" }, actor);
    await createFlight({ fromPlace: "TPE", toPlace: "TBD", departAt: "2027-03-02T10:00", arriveAt: "2027-03-02T12:00" }, actor);
    await createStay({ name: "Inn", checkIn: "2027-03-02", checkOut: "2027-03-04" }, actor);
    const { days, review } = await journey();
    expect(review).toHaveLength(3);
    expect(connection(days[0].items[0], days[0].items[1])).toBeNull();
    const say = (text: string) => demoReply({ me: actor.name, members: [actor.name], hasPhoto: false, text });
    await say("Add Picnic to Day 2");
    expect((await journey()).days[1].items.some(i => i.label === "Picnic")).toBe(true);
    await createCity({ name: "Kyoto", startDate: "2027-03-04", dayCount: 1 }, actor);
    await say("Add Temple to Day 2 in Kyoto");
    expect((await listIdeas(null)).find(i => i.title === "Temple")).toMatchObject({ scheduledDate: "2027-03-03", day: null });
    await say("Unschedule Picnic");
    expect((await journey()).backlog).toMatchObject([{ title: "Picnic" }]);
    await say("Schedule Picnic on 2027-03-04");
    expect((await journey()).days[2].items.some(i => i.label === "Picnic")).toBe(true);
  }));
});

it("opens saved autocomplete coordinates by name while preserving explicit Maps links", () => {
  const link = (mapUrl: string) => activityMapLink({ title: "Tea & Cake", area: "Ginza", mapUrl }, "Tokyo");
  const point = "https://www.google.com/maps/search/?api=1&query=35.68%2C139.76";
  expect(new URL(link(point)!).searchParams.get("query")).toBe("Tea & Cake Ginza Tokyo");
  for (const url of [point + "&query_place_id=shop", "https://maps.app.goo.gl/abc",
    "https://www.google.com/maps/place/Tea/data=!3d35.68!4d139.76", directions("Kyoto", "Tokyo")]) {
    expect(link(url)).toBe(url);
  }
});

it("opens the saved location or a Google Maps search without starting directions", () => {
  for (const url of ["https://maps.app.goo.gl/abc", "https://www.google.co.jp/maps/place/Ueno+Park",
    "https://www.google.com/maps/search/?api=1&query=Park&query_place_id=park"]) {
    expect(googleMapsLocation("Ueno Park", url)).toBe(url);
  }
  for (const url of [null, "javascript:void(0)", "https://example.org/maps/place/Park"]) {
    expect(googleMapsLocation("A & B Tokyo", url)).toBe("https://www.google.com/maps/search/?api=1&query=A%20%26%20B%20Tokyo");
  }
  const pin = new URL(googleMapsLocation("Ride", "https://www.google.com/maps/dir/?api=1&origin=Tokyo&destination=Kyoto+Station&destination_place_id=end"));
  expect(pin.pathname).toBe("/maps/search/");
  expect(Object.fromEntries(pin.searchParams)).toEqual({ api: "1", query: "Kyoto Station", query_place_id: "end" });
});

it("uses saved pins or labelled city-centre distances, without treating the Maps viewport as the place", () => fixture(async () => {
  const here = { latitude: 35, longitude: 135 };
  const { value: city } = await createCity({ name: "Kyoto", ...here }, actor);
  const { value: idea } = await createIdea({ title: "Cafe", area: "Kyoto", category: "coffee" }, actor);
  const mapUrl = "https://www.google.com/maps/place/Cafe/@37,138,7z/data=!3d35.1!4d135";
  expect(mapPoint("https://www.google.com/maps/place/Cafe/@37,138,7z")).toBeNull();
  expect(ideaLocation(idea, [city], here)).toMatchObject({ label: "Kyoto", km: 0, approximate: true });
  expect(ideaLocation({ ...idea, mapUrl }, [], here).km).toBeCloseTo(11.12, 1);
  expect(ideaLocation(idea, [], here).km).toBeNull();
  expect(directions("Cafe", undefined, "https://www.google.com/maps/search/?query_place_id=abc")).toContain("destination_place_id=abc");
  expect(directions("Cafe")).not.toContain("origin=");
}));


it("selects the next timed stop by its local zone and hides Today outside the trip", () => fixture(async () => {
  await createFlight({ fromPlace: "PHX", toPlace: "TPE", departAt: "2027-03-01T14:30", arriveAt: "2027-03-02T19:20" }, actor);
  await createFlight({ fromPlace: "TPE", toPlace: "KIX", departAt: "2027-03-03", arriveAt: "2027-03-03T14:20" }, actor);
  await createStay({ name: "Taipei Inn", checkIn: "2027-03-02", checkOut: "2027-03-04", checkInTime: "20:00" }, actor);
  await createIdea({ title: "Flexible walk", scheduledDate: "2027-03-03", category: "sites" }, actor);
  await createIdea({ title: "Museum", scheduledDate: "2027-03-03", startTime: "16:00", category: "sites" }, actor);
  const { days } = await journey();
  const at = (time: string, zone = "Asia/Taipei") => journeyToday(days, [], new Date(time), zone);
  expect(at("2027-02-28T09:00Z")).toBeNull();
  expect(at("2027-03-02T11:19Z")).toMatchObject({
    today: "2027-03-02", next: { date: "2027-03-02", time: "19:20", arrival: true, item: { kind: "flight", arrival: true } },
  });
  expect(at("2027-03-02T11:21Z")?.next?.item.label).toBe("Taipei Inn");
  // A missing departure time must not turn the known KIX arrival into a departure.
  expect(at("2027-03-03T02:00Z")?.next).toMatchObject({ time: "14:20", arrival: true });
  expect(at("2027-03-03T05:21Z")?.next?.item.label).toBe("Museum");
  expect(at("2027-03-03T08:01Z")?.next).toBeNull();
  expect(at("2027-03-04T16:01Z")).toBeNull();
}));

it("compares actual endpoint clocks on shared cards, overnight rail, and unknown endpoints", () => fixture(async () => {
  const date = "2027-03-04";
  await createCity({ name: "Taipei", timeZone: "Asia/Taipei" }, actor);
  await createCity({ name: "Kyoto", timeZone: "Asia/Tokyo" }, actor);
  await createFlight({ fromPlace: "Taipei", toPlace: "KIX", departAt: date + "T11:00", arriveAt: date + "T14:20" }, actor);
  await createTrain({ origin: "Kansai Airport", destination: "Kyoto", date, departTime: "15:00", arriveTime: "16:20" }, actor);
  await createTrain({ origin: "Kyoto", destination: "Tokyo", date, departTime: "23:30", arriveTime: "06:00" }, actor);
  await createFlight({ fromPlace: "TBD", toPlace: "TPE", departAt: date + "T17:00", arriveAt: "18:00" }, actor);
  const source = await data();
  const { days } = buildJourney(source);
  const next = (time: string) => journeyToday(days, source.cities, new Date(date + "T" + time + "Z"), "Asia/Tokyo")?.next;
  expect(next("02:30")).toMatchObject({ time: "11:00", arrival: false });
  expect(next("03:01")).toMatchObject({ time: "14:20", arrival: true, item: { key: next("02:30")?.item.key } });
  expect(next("05:21")).toMatchObject({ time: "15:00", arrival: false });
  expect(next("06:01")).toMatchObject({ time: "16:20", arrival: true, item: { kind: "train" } });
  expect(next("07:21")).toMatchObject({ time: "23:30", arrival: false });
  expect(next("14:31")).toMatchObject({ date: "2027-03-05", time: "06:00", arrival: true, item: { arrival: true } });
  expect(next("21:01")).toBeNull();
}));

it("uses the device zone for untagged rail and the destination city zone when known", () => fixture(async () => {
  await createCity({ name: "Paris", timeZone: "Europe/Paris" }, actor);
  await createTrain({ origin: "London", destination: "Paris", date: "2027-03-04", departTime: "11:00", arriveTime: "14:20" }, actor);
  const source = await data();
  const { days } = buildJourney(source);
  const next = (time: string) => journeyToday(days, source.cities, new Date("2027-03-04T" + time + "Z"), "Europe/London")?.next;
  expect(next("10:59")).toMatchObject({ time: "11:00", arrival: false });
  expect(next("11:00")).toMatchObject({ time: "14:20", arrival: true });
  expect(next("13:21")).toBeNull();
}));

it("only names a unique hotel covering the device-local night, ignoring repeated markers", () => fixture(async () => {
  await createStay({ name: "Inn", checkIn: "2027-03-01", checkOut: "2027-03-04" }, actor);
  await createStay({ name: "Other", checkIn: "2027-03-03", checkOut: "2027-03-04" }, actor);
  await createStay({ name: "Missing checkout", checkIn: "2027-03-04" }, actor);
  await createIdea({ title: "Walk", category: "sites", scheduledDate: "2027-03-02" }, actor);
  const { days } = await journey();
  const at = (day: number) => journeyToday(days, [], new Date("2027-03-0" + day + "T16:00Z"), "Asia/Tokyo");
  expect(at(1)).toMatchObject({ today: "2027-03-02", tonight: { label: "Inn" }, next: null });
  expect(at(2)?.tonight).toBeNull();
  expect(at(3)?.tonight).toBeNull();
  expect(at(4)).toBeNull();
}));

describe("Journey transfer guidance", () => {
  const date = "2027-03-04";
  it("connects the correct ends of a saved route and preserves both Maps pins", () => fixture(async () => {
    const search = "https://www.google.com/maps/search/?api=1&query=";
    await createStay({ name: "Morning hotel", checkOut: date, checkOutTime: "08:00",
      mapUrl: search + "Kyoto+Inn&query_place_id=hotel" }, actor);
    await createIdea({ title: "Cross town", category: "travel", scheduledDate: date, startTime: "10:00",
      mapUrl: "https://www.google.com/maps/dir/?api=1&origin=Kyoto+Station&origin_place_id=rail&destination=Osaka+Station&destination_place_id=arrival" }, actor);
    await createIdea({ title: "Asian Kung-Fu Generation", category: "events", scheduledDate: date, startTime: "18:00",
      mapUrl: search + "Osaka+Hall&query_place_id=venue" }, actor);
    await createIdea({ title: "Encore", category: "events", scheduledDate: date, startTime: "20:00",
      mapUrl: search + "Same+building&query_place_id=venue" }, actor);
    await createIdea({ title: "Return", category: "travel", scheduledDate: date, startTime: "21:00",
      mapUrl: "https://www.google.com/maps/dir?api=1&destination=Kyoto+Station" }, actor);
    const [hotel, route, concert, encore, home] = (await journey()).days[0].items;
    expect(connection(encore, home)).toBeNull();
    expect(home.exit).toBe("Kyoto Station");
    expect(connectionLabel(route, "enter")).toBe("Kyoto Station");
    expect(connectionLabel(route, "exit")).toBe("Osaka Station");
    expect(Object.fromEntries(new URL(connection(hotel, route)!).searchParams)).toMatchObject({
      origin: "Kyoto Inn", origin_place_id: "hotel", destination: "Kyoto Station", destination_place_id: "rail",
    });
    expect(Object.fromEntries(new URL(connection(route, concert)!).searchParams)).toMatchObject({
      origin: "Osaka Station", origin_place_id: "arrival", destination: "Osaka Hall", destination_place_id: "venue", travelmode: "transit",
    });
    expect(connection(concert, encore)).toBeNull();
    expect(connection(route, { ...concert, enter: "TBD" })).toBeNull();
  }));

  it("compares the Haruka departure with KIX arrival, never the Taipei departure", () => fixture(async () => {
    await createFlight({ fromPlace: "TPE", toPlace: "KIX", departAt: date + "T11:00", arriveAt: date + "T14:20" }, actor);
    await createTrain({ origin: "Kansai Airport", destination: "Kyoto", trainName: "Haruka", date,
      departTime: "15:00", arriveTime: "16:20" }, actor);
    await createStay({ name: "Kyoto Inn", checkIn: date, checkInTime: "17:00" }, actor);
    const [flight, train, hotel] = (await journey()).days[0].items;
    const plan = transferWindow(flight, train, date, false, [])!;
    expect(plan).toMatchObject({ earliest: "14:20", target: "15:00", zone: "Asia/Tokyo", confirmClock: true });
    expect(leaveBy(plan, "20", "10", false)).toBeNull();
    expect(leaveBy(plan, "20", "10", true)).toEqual({ date, time: "14:30" });
    expect(leaveBy(plan, "35", "10", true)).toBe("conflict");
    expect(transferWindow(train, hotel, date, false, [])).toBeNull();
  }));

  it("rolls over midnight and withholds uncertain or invalid calculations", () => fixture(async () => {
    await createIdea({ title: "Evening walk", scheduledDate: date, category: "sites" }, actor);
    await createFlight({ fromPlace: "HND", toPlace: "TPE", departAt: "2027-03-05T00:40", arriveAt: "2027-03-05T03:00" }, actor);
    await createFlight({ fromPlace: "TPE", toPlace: "KIX", departAt: "2027-03-05", arriveAt: "2027-03-05T14:20" }, actor);
    await createFlight({ fromPlace: "TPE", toPlace: "HND", departAt: "2027-03-05T17:30", arriveAt: "2027-03-05T21:20" }, actor);
    const { days } = await journey();
    const [walk] = days[0].items;
    const [night, partial, overseas] = days[1].items;
    const plan = transferWindow(walk, night, date, true, [])!;
    expect(leaveBy(plan, "40", "60", true)).toEqual({ date, time: "23:00" });
    expect(leaveBy(plan, "10", "0", true)).toEqual({ date: "2027-03-05", time: "00:30" });
    for (const [travel, buffer] of [["", "0"], ["0", "60"], ["5", ""], ["50", "-1"], ["1.5", "0"], ["1440", "1"]]) {
      expect(leaveBy(plan, travel, buffer, true)).toBeNull();
    }
    expect(leaveBy({ ...plan, targetDate: "2027-03-14", zone: "America/New_York" }, "30", "0", true)).toBe("clock");
    expect(partial.time).toBe("14:20");
    expect(transferWindow(night, partial, days[1].date, false, [])).toBeNull();
    expect(transferWindow(night, walk, date, false, [])).toBeNull();
    expect(transferWindow(partial, overseas, days[1].date, false, [])).toBeNull();
  }));
});

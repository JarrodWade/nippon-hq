import { listCities, listIdeas } from "@/lib/plan";
import { blankImportItem } from "@/lib/import-evidence";
import { importStops } from "@/lib/import-itinerary";
import { importedDrive, prepareProposal } from "@/lib/import-intent";
import { saveImport } from "@/lib/import-save";
import { addTripEmail } from "@/lib/trip-documents";
import { expect, test, vi } from "vitest";
import { createTrip, listTripsForUser } from "@/lib/trips";
import { runWithTrip } from "@/lib/trip-context";
import { createCity, getTrip, patchTrip } from "@/lib/plan";
import { undoChange } from "@/lib/changes";
import { destination, includesJapan } from "@/lib/destination";
import { tripCreateSchema } from "@/lib/contract";
import { locateCity, geocode } from "@/lib/weather/geocode";
import { suggestPlaces } from "@/lib/places/suggest";
import { buildJourney, connection } from "@/lib/journey";
import { directions, travelRoute } from "@/lib/journey-places";
import { japanTransfer, leaveBy, transferMinutes, transferWindow } from "@/lib/journey-transit";
import { distanceLabel } from "@/lib/nearby";
import type { City, Idea } from "@/lib/contract";
import { journeyToday } from "@/lib/journey-today";
import { gapContext } from "@/lib/chat-gap";
import { buildTurnTools, formatCurrentTimeContext } from "@/lib/assistant";
import { traveling } from "@/lib/flight-people";
import type { Flight } from "@/lib/contract";

test("US settings persist, edit and undo independently of old trips", async () => {
  const user = { id:"m-jarrod", name:"Test" }, actor = { name:"Test", via:"app" as const };
  expect(await getTrip()).toMatchObject(destination());
  const created = await createTrip(user, { name:"Road trip", destinationCountry:"US" });
  expect((await listTripsForUser(user.id)).find(t => t.id === created.id)).toMatchObject({transportMode:"driving", currency:"USD"});
  await runWithTrip({tripId:created.id, user, role:"owner"}, async () => {
    const original = await getTrip();
    const {changeId} = await patchTrip({transportMode:"walking", currency:null},actor);
    expect(await getTrip()).toMatchObject({currency:null, transportMode:"walking"});
    await undoChange(changeId!,actor.name);
    expect(await getTrip()).toEqual(original);
    await patchTrip({destinationCountry:"TW"},actor);
    expect(await getTrip()).toMatchObject({transportMode:"transit",currency:null});
    const {value} = await createCity({name:"Unknown"},actor);
    expect(value.timeZone).toBe("");
    expect(includesJapan(original,[value])).toBe(false);
    expect(includesJapan({...original,destinationCountry:"TW"},[],[{toPlace:"KIX Osaka"} as Flight])).toBe(true);
    expect(includesJapan({...original,destinationCountry:"TW"},[{...value,timeZone:"Asia/Tokyo"}])).toBe(true);
  });
  expect(destination({destinationCountry:"TW"}).currency).toBeNull();
  expect(tripCreateSchema.safeParse({name:"Test",currency:"TWD"}).success).toBe(false);
});

test("worldwide lookup keeps mixed stops and avoids choosing a namesake", async () => {
  const hit = {id:1,name:"Montgomery",admin1:"Alabama",country:"United States",country_code:"US",timezone:"America/Chicago",latitude:32.37,longitude:-86.3};
  const fake = async () => Response.json({results:[hit,{...hit,id:2,admin1:"Texas"}]});
  expect((await geocode("Montgomery",fake,"US"))[0]).toMatchObject({countryCode:"US",timeZone:"America/Chicago"});
  expect(await locateCity("Montgomery",fake,"US")).toBeNull();
  expect(await locateCity("Montgomery, AL",fake,"US")).toMatchObject({countryCode:"US",timeZone:"America/Chicago"});
  expect(await locateCity("Montgomery, Alabama",fake,"US")).toMatchObject({countryCode:"US",timeZone:"America/Chicago"});
  const taipei = async () => Response.json({results:[{...hit,name:"Taipei",country_code:"TW",timezone:"Asia/Taipei"}]});
  expect(await locateCity("Taipei",taipei,"JP")).toMatchObject({countryCode:"TW",timeZone:"Asia/Taipei"});
  const requests:string[]=[];
  await suggestPlaces("coffee","Phoenix",async url=>{requests.push(String(url));return Response.json([])},null,"US");
  expect(requests.some(url=>url.includes("countrycodes=us"))).toBe(true);
});


const date = "2027-01-07";
test("reviewed US plans keep the city clock and drive without inventing return stops", async () => {
  const user = { id: "m-jarrod", name: "Test" };
  const trip = await createTrip(user, { name: "Road trip", destinationCountry: "US" });
  await runWithTrip({ tripId: trip.id, user, role: "owner" }, async () => {
    const source = await addTripEmail({ name: "Route", text: "Drive Phoenix to Montgomery" });
    const drive = prepareProposal(blankImportItem({
      kind: "idea", title: "Drive Phoenix to Montgomery", category: "travel",
      fromPlace: "Phoenix, AZ", toPlace: "Montgomery, AL", checkIn: date,
    }), "planned");
    expect(importedDrive({ ...drive, title: "Train" })).toBeNull();
    expect(importedDrive({ ...drive, toPlace: null })).toBeNull();
    const items = [drive, blankImportItem({
      kind: "idea", title: "Cafe", city: "Montgomery, AL", category: "food", checkIn: date,
    })];
    const approved = [...importStops(items, [true, true], [], {}).stops.keys()];
    vi.stubGlobal("fetch", async () => Response.json({ results: [{
      id: 1, name: "Montgomery", admin1: "Alabama", country: "United States", country_code: "US",
      timezone: "America/Chicago", latitude: 32.37, longitude: -86.3,
    }] }));
    try {
      const review = { items, documentIds: [source.id], waiting: true, approved };
      const receipt = await saveImport(review);
      expect(await saveImport(review)).toEqual(receipt);
      expect(await listCities()).toEqual([expect.objectContaining({ countryCode: "US", timeZone: "America/Chicago" })]);
      const ideas = await listIdeas(null);
      expect(ideas).toHaveLength(2);
      const leg = ideas.find(row => row.title === drive.title)!;
      expect(travelRoute(leg)).toEqual({ from: drive.fromPlace, to: drive.toPlace });
      expect(leg.mapUrl).toContain("travelmode=driving");
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

const cities = [
  {id:"az",name:"Phoenix",timeZone:"America/Phoenix"},
  {id:"al",name:"Montgomery",timeZone:"America/Chicago"},
] as City[];
const stops = cities.map((c,i) => ({id:c.id,cityId:c.id,title:c.name,category:"sites",area:"",scheduledDate:date,
  startTime:i?"18:00":"09:00",mapUrl:null})) as Idea[];
const route = {trip:{name:"US",windowNote:"",month:1,startDate:date,endDate:date},cities,ideas:stops,flights:[],trains:[],stays:[]};
test("driving preserves both endpoints and evaluates buffers on the origin clock", () => {
  const [a,b] = buildJourney(route).days[0].items;
  const link = connection(a,b,"driving")!;
  expect(link).toContain("travelmode=driving");
  expect(connection(a,b,"walking")).toContain("travelmode=walking");
  expect(connection(a,b)).toContain("travelmode=transit");
  const mapUrl = directions("Montgomery, AL","Phoenix, AZ",null,null,"driving");
  expect(travelRoute({...stops[0],category:"travel",mapUrl})).toEqual({from:"Phoenix, AZ",to:"Montgomery, AL"});
  expect(japanTransfer(a,b,[],"transit","US")).toBe(false);
  expect(japanTransfer(a,b,cities)).toBe(false);
  const plan = transferWindow(a,b,date,false,cities,"driving")!;
  expect(transferMinutes(plan,false)).toBe(480);
  expect(leaveBy(plan,"450","30",false)).toEqual({date,time:"09:00"});
  expect(leaveBy(plan,"450","31",false)).toBe("conflict");
  expect(leaveBy({...plan, targetDate:"2027-01-08",target:"00:30"},"60","30",false)).toEqual({date,time:"22:00"});
  expect(leaveBy({...plan, targetDate:"2027-03-14"},"60","30",false)).toBe("clock");
  expect(distanceLabel(1609,true)).toBe("~1.0 mi");
});


test("solo flights stay on the group itinerary but do not constrain another traveler", () => {
  const members = [{name:"Traveler"},{name:"Driver"}];
  const owner = {me:members[0],members}, driver = {me:members[1],members};
  const flight = {id:"flight",airline:"Test",flightNumber:"XY123",fromPlace:"MSP Minneapolis",toPlace:"PHX Phoenix",
    departAt:date+"T09:00:00",arriveAt:date+"T11:30:00",travelers:"Traveler"} as Flight;
  const data = {...route,flights:[flight],ideas:[stops[1]]};
  const {days} = buildJourney(data);
  const now = new Date("2027-01-07T14:00:00Z");
  const zone = "America/Phoenix";
  expect(days[0].items).toHaveLength(2);
  expect(journeyToday(days,cities,now,zone,owner)?.next?.item.kind).toBe("flight");
  expect(journeyToday(days,cities,now,zone,driver)?.next?.item.kind).toBe("idea");
  expect(traveling("Everyone",driver)).toBe(true);
  const opts = {...data,now,timeZone:zone,text:"What can I do before my next flight?",facts:[]};
  expect(gapContext({...opts,viewer:driver})).not.toContain("XY123");
  expect(gapContext({...opts,viewer:owner})).toContain("XY123");
});

test("Chat uses the named city for mixed trips and no automatic Japan clock for US trips",()=>{
  const us = {...route.trip,...destination({destinationCountry:"US"})};
  const tools = buildTurnTools(cities,us,"Coffee in Montgomery?");
  expect(tools.at(-1)).toMatchObject({user_location:{city:"Montgomery",timezone:"America/Chicago"}});
  expect(buildTurnTools([],us,"what to see?").at(-1)).toMatchObject({user_location:{country:"US"}});
  const now = new Date("2027-01-08T06:30:00Z");
  const context = formatCurrentTimeContext("America/Phoenix",now,"US",cities);
  expect(context).not.toContain("Tokyo");
  expect(context).toContain("Jan 7");
  expect(context).toContain("Jan 8");
  expect(buildTurnTools([{...cities[0],name:"Kyoto",timeZone:"Asia/Tokyo"},{...cities[1],name:"Taipei",timeZone:"Asia/Taipei"}],route.trip,"Coffee in Taipei?").at(-1)).toMatchObject({user_location:{city:"Taipei",country:"TW"}});
});

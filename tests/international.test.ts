import { expect, test } from "vitest";
import { createTrip, listTripsForUser } from "@/lib/trips";
import { runWithTrip } from "@/lib/trip-context";
import { createCity, getTrip, patchTrip } from "@/lib/plan";
import { undoChange } from "@/lib/changes";
import { destination, includesJapan } from "@/lib/destination";
import { tripCreateSchema } from "@/lib/contract";
import { locateCity, geocode } from "@/lib/weather/geocode";
import { suggestPlaces } from "@/lib/places/suggest";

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
    const {value} = await createCity({name:"Unknown"},actor);
    expect(value.timeZone).toBe("");
    expect(includesJapan(original,[value])).toBe(false);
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
  expect(await locateCity("Montgomery, Alabama",fake,"US")).toMatchObject({countryCode:"US",timeZone:"America/Chicago"});
  const taipei = async () => Response.json({results:[{...hit,name:"Taipei",country_code:"TW",timezone:"Asia/Taipei"}]});
  expect(await locateCity("Taipei",taipei,"JP")).toMatchObject({countryCode:"TW",timeZone:"Asia/Taipei"});
  const requests:string[]=[];
  await suggestPlaces("coffee","Phoenix",async url=>{requests.push(String(url));return Response.json([])},null,"US");
  expect(requests.some(url=>url.includes("countrycodes=us"))).toBe(true);
});

import { buildJourney, connection } from "@/lib/journey";
import { directions, travelRoute } from "@/lib/journey-places";
import { japanTransfer, leaveBy, transferMinutes, transferWindow } from "@/lib/journey-transit";
import { distanceLabel } from "@/lib/nearby";
import type { City, Idea } from "@/lib/contract";

const date = "2027-01-07";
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

import { describe, expect, it } from "vitest";
import type { Flight, Member } from "../src/lib/contract";
import { compareFlightsByDeparture } from "../src/lib/flight-display";
import { assignedNames, groupFlightsByPerson, traveling } from "../src/lib/flight-people";

const members: Member[] = [
  { id: "1", name: "Jarrod" },
  { id: "2", name: "Joel" },
];

function flight(id: string, travelers: string): Flight {
  return {
    id,
    airline: "NH",
    flightNumber: "61",
    fromPlace: "HND",
    toPlace: "CTS",
    departAt: null,
    arriveAt: null,
    confirmation: "",
    confirmationUrl: null,
    documents: [],
    notes: "",
    travelers,
    updatedBy: null,
  };
}

describe("flight people", () => {

  it("matches United last-name tickets to the trip member", () => {
    expect(assignedNames("WADE/JARROD", members)).toEqual(["Jarrod"]);
    expect(assignedNames("WADE/JARRODMR", members)).toEqual(["Jarrod"]);
    expect(assignedNames("Jarrod Wade", members)).toEqual(["Jarrod"]);
    expect(assignedNames("WADE/JARROD, WADE/JOEL", members)).toEqual(["Jarrod", "Joel"]);
    expect(assignedNames("WADE, JARROD", members)).toEqual(["Jarrod"]);
    expect(assignedNames("Jarrod / Joel", members)).toEqual(["Jarrod", "Joel"]);
  });

  it("keeps one shared leg in both itineraries, separate tickets and the missing traveler", () => {
    const party = [...members, {id:"3",name:"Rin"}, {id:"4",name:"Kai"}];
    const shared = {...flight("both","Joel, Jarrod"),departAt:"2032-04-03T11:00"};
    const first = {...flight("first","WADE/JOELMR"),fromPlace:"LAX",toPlace:"HND",departAt:"2032-04-01T08:00"};
    const other = {...first,id:"other",travelers:"Jarrod",fromPlace:"SEA"};
    const separate = {...shared,id:"separate",travelers:"Rin"};
    const rows = [shared, separate, other, first].sort(compareFlightsByDeparture);
    const groups = groupFlightsByPerson(rows, party, "2");
    expect(groups.map(g => [g.name, g.flights.map(f => f.id)])).toEqual([
      ["Joel",["first","both"]], ["Jarrod",["other","both"]], ["Rin",["separate"]], ["Kai",[]],
    ]);
    expect(groups[0].flights[1]).toBe(groups[1].flights[1]);
    expect(new Set(groups.flatMap(g => g.flights)).size).toBe(rows.length);
    expect(groupFlightsByPerson([], party)).toHaveLength(4);
  });

  it("shows shared defaults once and never labels an unknown or ambiguous passenger as Everyone", () => {
    const party = [...members, {id:"3",name:"Joel"}];
    const rows = [flight("blank",""), flight("all"," Everyone "), flight("unknown","OLD/TICKET"), flight("ambiguous","Joel")];
    const groups = groupFlightsByPerson(rows, party);
    expect(groups.map(g => [g.key,g.flights.map(f => f.id)])).toEqual([
      ["everyone",["blank","all"]], ["member:1",[]], ["member:2",[]], ["member:3",[]],
      ["review",["unknown","ambiguous"]],
    ]);
    expect(rows.map(row => traveling(row.travelers, {me:party[1],members:party}))).toEqual([true,true,false,false]);
  });
});

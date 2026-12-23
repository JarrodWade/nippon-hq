import { describe, expect, it } from "vitest";
import type { Flight, Member } from "../src/lib/contract";
import { assignedNames, groupFlightsByPerson } from "../src/lib/flight-people";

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
  it("treats a blank traveler list as everyone", () => {
    expect(assignedNames("", members)).toEqual([]);
    expect(assignedNames("Jarrod, Joel", members)).toEqual(["Jarrod", "Joel"]);
  });

  it("matches United last-name tickets to the trip member", () => {
    expect(assignedNames("WADE/JARROD", members)).toEqual(["Jarrod"]);
    expect(assignedNames("WADE/JARRODMR", members)).toEqual(["Jarrod"]);
    expect(assignedNames("Jarrod Wade", members)).toEqual(["Jarrod"]);
    expect(assignedNames("WADE/JARROD, WADE/JOEL", members)).toEqual(["Jarrod", "Joel"]);
    expect(assignedNames("WADE, JARROD", members)).toEqual(["Jarrod"]);
    expect(assignedNames("Jarrod / Joel", members)).toEqual(["Jarrod", "Joel"]);
  });

  it("groups unassigned flights under Everyone and shared flights under each person", () => {
    const groups = groupFlightsByPerson(
      [flight("a", ""), flight("b", "Jarrod"), flight("c", "Jarrod, Joel")],
      members,
    );
    expect(groups.map((group) => group.name)).toEqual(["Everyone", "Jarrod", "Joel"]);
    expect(groups[0]?.flights.map((row) => row.id)).toEqual(["a"]);
    expect(groups[1]?.flights.map((row) => row.id)).toEqual(["b", "c"]);
    expect(groups[2]?.flights.map((row) => row.id)).toEqual(["c"]);
  });

  it("does not open a separate group for a matched last name", () => {
    const groups = groupFlightsByPerson([flight("u", "WADE/JARROD")], members);
    expect(groups.map((group) => group.name)).toEqual(["Jarrod"]);
  });

  it("does not invent a person from a last name alone", () => {
    expect(assignedNames("Wade", members)).toEqual([]);
    expect(groupFlightsByPerson([flight("w", "Wade")], members).map((group) => group.name)).toEqual(["Everyone"]);
  });
});

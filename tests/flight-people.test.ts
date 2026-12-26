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

  it("matches United last-name tickets to the trip member", () => {
    expect(assignedNames("WADE/JARROD", members)).toEqual(["Jarrod"]);
    expect(assignedNames("WADE/JARRODMR", members)).toEqual(["Jarrod"]);
    expect(assignedNames("Jarrod Wade", members)).toEqual(["Jarrod"]);
    expect(assignedNames("WADE/JARROD, WADE/JOEL", members)).toEqual(["Jarrod", "Joel"]);
    expect(assignedNames("WADE, JARROD", members)).toEqual(["Jarrod"]);
    expect(assignedNames("Jarrod / Joel", members)).toEqual(["Jarrod", "Joel"]);
  });

});

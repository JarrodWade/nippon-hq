import { expect, it } from "vitest";
import type { Bootstrap, PhotoBooking, Expense } from "@/lib/contract";
import { compareBooking, receiptMatches } from "@/lib/photo-comparison";

const booking: PhotoBooking = { kind: "food", name: "Hikiniku To Come Shibuya", date: "2027-02-15", time: "13:00",
  endDate: null, endTime: null, origin: null, destination: null, number: null };
const idea = { id: "food", title: "Hikiniku to come", area: "Dogenzaka, Shibuya, Tokyo", category: "food",
  scheduledDate: booking.date, startTime: booking.time };
const data = { ideas: [idea], stays: [], flights: [], trains: [], cities: [],
  members: [{ id: "j", name: "J" }], me: { id: "j", name: "J" } } as unknown as Bootstrap;

it("checks the screenshot venue, branch, date and time against the current Journey", () => {
  expect(compareBooking(booking, data)).toMatchObject([{ id: "food", exact: true }]);
  for (const change of [{ date: null }, { time: null }, { time: "14:00" }, { date: "2027-02-16" },
    { name: "Hikiniku To Come Kyoto" }]) {
    expect(compareBooking({ ...booking, ...change }, data)).toMatchObject([{ id: "food", exact: false }]);
  }
  expect(compareBooking({ ...booking, name: "Unrelated Shibuya" }, data)).toEqual([]);
  expect(compareBooking(booking, { ...data, ideas: [{ ...data.ideas[0], scheduledDate: null }] })[0].exact).toBe(false);
  expect(compareBooking(booking, { ...data, ideas: [{ ...data.ideas[0], isSample: true }] })).toEqual([]);
});

it("limits flights to the current traveler and checks local route, number and arrival", () => {
  const b = { ...booking, kind: "flight" as const, name: "Air", number: "NH 101", origin: "HND", destination: "CTS", endTime: "14:30" };
  const f = { id: "f", flightNumber: "NH101", fromPlace: "Tokyo (HND)", toPlace: "CTS", departAt: "2027-02-15T13:00:00",
    arriveAt: "2027-02-15T14:30:00", participantIds: ["j"] };
  const trip = { ...data, flights: [f, { ...f, id: "other", participantIds: ["x"] }] } as Bootstrap;
  expect(compareBooking(b, trip)).toMatchObject([{ id: "f", exact: true }]);
  for (const change of [{ origin: "NRT" }, { number: "NH202" }, { endTime: "15:30" }])
    expect(compareBooking({ ...b, ...change }, trip)[0].exact).toBe(false);
});

it("checks stay boundaries, repeat visits and train routes", () => {
  const stay = { kind: "stay" as const, name: "Hotel Tokyo", time: null, endDate: "2027-02-17" };
  const b = { ...booking, ...stay };
  const trip = { ...data, stays: [{ id: "a", name: b.name, checkIn: b.date, checkOut: b.endDate },
    { id: "b", name: b.name, checkIn: "2027-02-20", checkOut: "2027-02-22" }],
    trains: [{ id: "c", origin: "Tokyo", destination: "Kyoto", date: b.date, departTime: "13:00" }] } as unknown as Bootstrap;
  expect(compareBooking(b, trip)).toMatchObject([{ id: "a", exact: true }, { id: "b", exact: false }]);
  expect(compareBooking({ ...b, endDate: null }, trip).some(c => c.exact)).toBe(false);
  expect(compareBooking({ ...booking, kind: "train", origin: "Tokyo", destination: "Kyoto" }, trip)[0].exact).toBe(true);
});

it("distinguishes possible private and group receipt duplicates including decimal dollars", () => {
  const r = { kind: "receipt" as const, shop: "Cafe", date: "2027-02-15", total: "10.45", currency: "USD" as const };
  const purchase = { id: "p", revision: "1", shop: "CAFE", purchased: r.date, amount: 1045, currency: r.currency, photos: 1, taxFree: false };
  const expense = { status: "draft", payload: { merchant: { name: "Cafe" }, date: r.date, schema: "nippon-hq.expense.v2", totalCents: 1045 } } as Expense;
  expect(receiptMatches(r, [purchase], [expense])).toEqual({ private: true, shared: true });
  expect(receiptMatches(r, [{ ...purchase, currency: "JPY" }], [{ ...expense, status: "discarded" }])).toEqual({ private: false, shared: false });
});

import { expect, it } from "vitest";
import { activityDate, suggestTicketActivity } from "@/lib/ticket-activity";
import type { City } from "@/lib/contract";

const date = "2030-03-12";
const museum = { id: "first", title: "teamLab Borderless", scheduledDate: date };
const second = { ...museum, id: "second", scheduledDate: "2030-03-13" };
const planets = { ...museum, id: "planets", title: "teamLab Planets" };

it("matches the local event date, avoiding a repeated name on a different day", () => {
  const pass = { name: "Your TEAMLAB — Borderless e-tickets", date };
  expect(suggestTicketActivity([pass], [second, museum, planets])).toEqual(museum);
  expect(suggestTicketActivity([pass], [second, planets])).toBeNull();
  expect(suggestTicketActivity([{ ...pass, date: null }], [second, museum])).toBeNull();
  expect(suggestTicketActivity([pass], [museum, { ...museum, id: "evening" }])).toBeNull();
  expect(suggestTicketActivity([{ ...pass, date: null }], [museum])).toEqual(museum);
});

it("does not guess from a date, a generic label, or a shared brand", () => {
  for (const name of ["Entry ticket", "QR code", "Museum ticket", "Tokyo", "2027-02-16", ""]) {
    expect(suggestTicketActivity([{ name, date }], [{ ...museum, title: name }])).toBeNull();
  }
  const hint = { name: "teamLab Tickets", date };
  expect(suggestTicketActivity([hint], [museum, planets])).toBeNull();
  expect(suggestTicketActivity([hint], [museum, second])).toEqual(museum);
  expect(suggestTicketActivity([{ ...hint, date: null }], [museum])).toBeNull();
  const castle = { ...museum, title: "Osaka Castle" };
  expect(suggestTicketActivity([{ name: "Osaka Castle admission", date }], [castle])).toBe(castle);
  expect(suggestTicketActivity([{ name: "Castle admission", date }], [castle])).toBeNull();
});

it("supports Japanese names, backlog matches and legacy city dates", () => {
  const temple = { id: "temple", title: "清水寺", scheduledDate: null };
  expect(suggestTicketActivity([{ name: "清水寺入場券", date }], [temple])).toBe(temple);
  const cities = [{ id: "kyoto", startDate: "2030-03-10" }] as City[];
  expect(activityDate({ cityId: "kyoto", day: 3 }, cities)).toBe(date);
  expect(activityDate({ cityId: "kyoto", day: 3, scheduledDate: second.scheduledDate }, cities)).toBe(second.scheduledDate);
  expect(activityDate({ cityId: "kyoto", day: null }, cities)).toBeNull();
});

it("only offers a common match for group tickets", () => {
  const hint = { name: "teamLab Borderless", date };
  const all = [museum, planets, second];
  expect(suggestTicketActivity([hint, { ...hint, name: "teamLab_Borderless_Adult_2" }], all)).toBe(museum);
  expect(suggestTicketActivity([hint, { ...hint, name: "QR" }], all)).toBeNull();
  expect(suggestTicketActivity([hint, { ...hint, name: planets.title }], all)).toBeNull();
  expect(suggestTicketActivity([hint, { ...hint, date: second.scheduledDate }], all)).toBeNull();
  expect(suggestTicketActivity([], all)).toBeNull();
});

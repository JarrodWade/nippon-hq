import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { afterEach, expect, it, vi } from "vitest";
import { assistantTurn, confirmAssistantChange } from "../src/lib/assistant";
import { undoChange } from "../src/lib/changes";
import { ideaCreateSchema, ideaPatchSchema } from "../src/lib/contract";
import { insertMessage, listMessages } from "../src/lib/store";
import { demoReply } from "../src/lib/demo";
import { createCity, createIdea, deleteCity, getIdea, listIdeas, updateCity, updateIdea } from "../src/lib/plan";
import { completed, functionCall, messageOutput } from "./stub";

const actor = { name: "Jarrod", via: "app" as const };
const scheduledDate = "2028-02-17";
const activity = { category: "coffee" as const, title: "Glitch Coffee", scheduledDate };

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

it("backfills only valid legacy city days without changing original placements", async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create table cities(id text, trip_id text, start_date date, day_count int);
      create table ideas(id int, trip_id text, city_id text, day int);
      insert into cities values ('a', 'trip', '2028-02-28', 3), ('b', 'trip', null, 2);
      insert into ideas values (1,'trip','a',2), (2,'trip','b',1), (3,'trip','a',4),
        (4,'trip','a',null), (5,'other','a',2);
    `);
    await db.exec(await readFile("migrations/032_journey.sql", "utf8"));
    const rows = await db.query("select day, scheduled_date::text from ideas order by id");
    expect(rows.rows).toEqual([
      { day: 2, scheduled_date: "2028-02-29" },
      { day: 1, scheduled_date: null },
      { day: 4, scheduled_date: null },
      { day: null, scheduled_date: null },
      { day: 2, scheduled_date: null },
    ]);
  } finally {
    await db.close();
  }
});

it("schedules without any city or city window, unschedules, and undoes", async () => {
  expect(ideaCreateSchema.safeParse({ ...activity, scheduledDate: "2028-02-30" }).success).toBe(false);
  const { value } = await createIdea(ideaCreateSchema.parse(activity), actor);
  expect(value).toMatchObject({ cityId: null, day: null, startTime: null, scheduledDate });
  const removed = await updateIdea(value.id, { scheduledDate: null }, actor);
  expect(removed?.value).toMatchObject({ day: null, scheduledDate: null });
  await undoChange(removed!.changeId!, "Jarrod");
  expect(await getIdea(value.id)).toMatchObject({ scheduledDate, startTime: null });
});

it("keeps dates through city edits, city removal, and undo with legacy day compatibility", async () => {
  const { value: city } = await createCity({ name: "Osaka", startDate: scheduledDate, dayCount: 2 }, actor);
  const { value } = await createIdea({ ...activity, cityId: city.id }, actor);
  expect(value.day).toBe(1);
  await updateCity(city.id, { startDate: "2028-02-21" }, actor);
  expect(await getIdea(value.id)).toMatchObject({ scheduledDate, day: null, cityId: city.id });
  const gone = await deleteCity(city.id, actor);
  expect(await getIdea(value.id)).toMatchObject({ scheduledDate, day: null, cityId: null });
  await undoChange(gone!.changeId!, "Jarrod");
  expect(await getIdea(value.id)).toMatchObject({ scheduledDate, cityId: city.id });
});

it("persists a flexible move as one change and rejects timed, duplicated or unrelated peers", async () => {
  const { value: fixed } = await createIdea({ ...activity, title: "Reservation", startTime: "10:00" }, actor);
  const afterKey = "idea:" + fixed.id;
  const { value: peer } = await createIdea({ ...activity, title: "Walk", afterKey }, actor);
  const { value: moved } = await createIdea({ ...activity, afterKey: "start" }, actor);
  const { value: other } = await createIdea({ ...activity, scheduledDate: "2028-02-18" }, actor);
  for (const id of [fixed.id, moved.id, other.id, "unknown"]) {
    await expect(updateIdea(moved.id, { afterKey, slotOrder: [moved.id, id] }, actor)).rejects.toThrow();
  }
  await expect(updateIdea(fixed.id, { afterKey: "start", slotOrder: [fixed.id] }, actor)).rejects.toThrow();
  const patch = ideaPatchSchema.parse({ scheduledDate, afterKey, slotOrder: [moved.id, peer.id] });
  const result = await updateIdea(moved.id, patch, actor);
  expect(await getIdea(moved.id)).toMatchObject({ afterKey, sortOrder: 1, startTime: null });
  expect(await getIdea(peer.id)).toMatchObject({ afterKey, sortOrder: 2 });
  expect(await getIdea(fixed.id)).toMatchObject({ startTime: "10:00" });
  await undoChange(result!.changeId!, "Jarrod");
  expect(await getIdea(moved.id)).toEqual(moved);
  expect(await getIdea(peer.id)).toEqual(peer);
});

it("demo chat asks for names before adding ambiguous shared activities", async () => {
  const context = { me: "Jarrod", members: ["Jarrod"], hasPhoto: false };
  const before = await listIdeas(null);
  for (const text of ["Add it on 2028-02-18", "Please add this to day 1", "Add that one to Tokyo"]) {
    const result = await demoReply({ ...context, text });
    expect(result.actions).toEqual([]);
    expect(result.text).toContain("name the activity");
  }
  expect(await listIdeas(null)).toEqual(before);
});

it("demo chat can add and find a date-only activity without selecting a city", async () => {
  const context = { me: "Jarrod", members: ["Jarrod"], hasPhoto: false };
  const added = await demoReply({ ...context, text: "Add Jiufen walk on 2028-02-18" });
  expect(added.actions[0]?.kind).toBe("undo-change");
  expect((await demoReply({ ...context, text: "What's planned?" })).text).toContain("2028-02-18 · Jiufen walk");
});

it("chat reads and changes Journey dates independently of city, with undo", async () => {
  const { value } = await createIdea({ ...activity, title: "Taipei walk", startTime: "11:30" }, actor);
  await createCity({ name: "Taipei" }, actor);
  await updateIdea(value.id, { area: "Taipei" }, actor);
  const beforeMove = await getIdea(value.id);
  vi.stubEnv("XAI_API_KEY", "stub");
  const requests: string[] = [];
  vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
    requests.push(String(init.body));
    return Response.json(completed(requests.length === 1 ? [
      functionCall("read", "read_trip", {}),
      functionCall("taipei", "read_trip", { city: "Taipei" }),
    ] : requests.length === 2 ? [
      functionCall("add", "add_idea", { ...activity, title: "Osaka stop" }),
      functionCall("move", "update_idea", { id: value.id, scheduledDate: null }),
    ] : [messageOutput("Done")]));
  });
  const requestId = "journey-chat";
  const text = "Add Osaka stop on 2028-02-17 and move Taipei walk to the backlog";
  await insertMessage({ requestId, role: "user", authorId: "m-jarrod", text });
  const turn = await assistantTurn({
    requestId, text,
    members: ["Jarrod"], me: "Jarrod", sessionHash: "journey-test", imageId: null, imageMime: null,
  });
  const [rules, context] = JSON.parse(requests[0]).input;
  expect(rules.content).not.toContain("Taipei walk");
  expect(context.role).toBe("user");
  const prompt = context.content;
  expect(prompt).toContain("2028-02-17 11:30");
  expect(prompt.split("Backlog: ").at(-1)).not.toContain("Taipei walk");
  const inputs = JSON.parse(requests[1]).input;
  const output = (id: string) => JSON.parse(inputs.find((entry: { type: string; call_id?: string }) =>
    entry.type === "function_call_output" && entry.call_id === id).output);
  const snapshot = output("read");
  const filtered = output("taipei");
  expect(filtered.ideas.map((idea: { id: string }) => idea.id)).toEqual([value.id]);
  expect(snapshot.ideas).toContainEqual(expect.objectContaining({ id: value.id, scheduledDate }));
  expect(await getIdea(value.id)).toEqual(beforeMove);
  expect(turn.actions.map(a => a.kind)).toEqual(["confirm-change"]);
  expect(turn.actions[0].label).toMatch(/Osaka stop[\s\S]*Taipei walk/);
  const proposal = await insertMessage({ ...turn, requestId, role: "assistant", authorId: null });
  await confirmAssistantChange(proposal.id, proposal.actions[0].itemId);
  expect((await listIdeas(null)).find(i => i.title === "Osaka stop")).toMatchObject({ scheduledDate, cityId: null });
  expect(await getIdea(value.id)).toMatchObject({ scheduledDate: null });
  const receipt = (await listMessages()).find(m => m.id === proposal.id)!;
  expect(receipt.actions[0].kind).toBe("undo-change");
  await undoChange(Number(receipt.actions[0].itemId), "Jarrod");
  expect((await listIdeas(null)).some(i => i.title === "Osaka stop")).toBe(false);
  expect(await getIdea(value.id)).toEqual(beforeMove);
});

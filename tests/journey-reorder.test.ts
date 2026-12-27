import { expect, it, vi } from "vitest";
import { applyOrder, createOrderQueue, type Order } from "../src/components/journey-reorder";
import type { Bootstrap } from "../src/lib/contract";
import { buildJourney, connection } from "../src/lib/journey";
import { createIdea, listIdeas, updateIdea } from "../src/lib/plan";
import { undoChange } from "../src/lib/changes";

const actor = { name: "Aki", via: "app" as const };

async function setup(scheduledDate: string) {
  const add = async (title: string, startTime?: string) => (await createIdea({
    category: "coffee", scheduledDate, title, startTime,
  }, actor)).value;
  const booked = await add("Tea", "10:00");
  const a = await add("A");
  const b = await add("B");
  const c = await add("C");
  const initial: Bootstrap = {
    ideas: [a, b, c, booked], trip: { name: "Test", windowNote: "", month: null, startDate: scheduledDate, endDate: scheduledDate },
    cities: [], stays: [], trains: [], flights: [], members: [], me: null, documents: [], unmatchedMail: [],
    forwardingAddress: null, memberEmail: null, memberEmailVerified: false, status: { llm: "demo", tracker: "test", google: "off" },
  };
  let saved = initial;
  let visible = saved;
  const day = (data = visible) => buildJourney(data).days[0];
  const labels = (data = visible) => day(data).items.map(item => item.label);
  async function reload() {
    return labels({ ...initial, ideas: (await listIdeas(null)).filter(i => i.scheduledDate === scheduledDate) });
  }
  const saves = [Promise.withResolvers<void>(), Promise.withResolvers<void>(), Promise.withResolvers<void>()];
  const done = Promise.withResolvers<void>();
  const frames: string[][] = [];
  let index = 0;
  const save = vi.fn(async ({ id, patch }: Order) => {
    await saves[index++].promise;
    return (await updateIdea(id, patch, actor))!;
  });
  const settled = vi.fn(() => done.resolve());
  const reorder = createOrderQueue({
    save, settled,
    publish(pending, committed) {
      if (committed) saved = applyOrder(saved, committed);
      visible = pending.reduce(applyOrder, saved);
      frames.push(labels());
    },
  });
  const move = (id: string, to: number) => reorder(day(), id, to);
  return { initial, move, labels, reload, day, booked, a, b, c, frames, save, saves, settled, done: done.promise };
}

it("moves immediately, projects adjacent transit and serializes rapid moves without intermediate flicker", async () => {
  const { move, labels, reload, day, a, b, c, booked, save, saves, frames, settled, done } = await setup("2031-04-01");
  move(booked.id, 2);
  move(a.id, 1);
  expect(save).not.toHaveBeenCalled();
  move(c.id, 0);
  expect(labels()).toEqual(["C", "Tea", "A", "B"]);
  expect(day().items[1].time).toBe("10:00");
  expect(connection(day().items[0], day().items[1])).toContain("origin=C");
  move(b.id, 2);
  move(a.id, 1);
  const final = ["C", "A", "Tea", "B"];
  expect(labels()).toEqual(final);
  expect(save).toHaveBeenCalledTimes(1);
  expect(await reload()).toEqual(["Tea", "A", "B", "C"]);
  for (const write of saves) write.resolve();
  await done;
  expect(save).toHaveBeenCalledTimes(3);
  expect(frames.slice(2)).toEqual([final, final, final, final]);
  expect(await reload()).toEqual(final);
  const result = await save.mock.results[2].value;
  expect(settled).toHaveBeenCalledWith(result, false);
  await undoChange(result.changeId!, actor.name);
  expect(await reload()).toEqual(["C", "Tea", "B", "A"]);
});

it("rolls back only a failed move, retaining the preceding successful save", async () => {
  const { move, labels, reload, b, c, saves, settled, done, save } = await setup("2031-04-02");
  move(c.id, 0);
  move(b.id, 1);
  expect(labels()).toEqual(["C", "B", "Tea", "A"]);
  saves[0].resolve();
  await vi.waitFor(() => expect(save).toHaveBeenCalledTimes(2));
  saves[1].reject(new Error("Offline"));
  await done;
  expect(labels()).toEqual(["C", "Tea", "A", "B"]);
  expect(await reload()).toEqual(labels());
  expect(settled).toHaveBeenCalledWith(expect.objectContaining({ changeId: expect.any(Number) }), true);
});

it("rebuilds queued slot ranks after a rejected cross-booking move", async () => {
  const { move, labels, reload, b, c, saves, settled, done, save } = await setup("2031-04-03");
  move(c.id, 0);
  move(b.id, 1);
  saves[0].reject(new Error("Offline"));
  saves[1].resolve();
  await done;
  expect(labels()).toEqual(["Tea", "B", "A", "C"]);
  expect(save.mock.calls[1][0].patch.slotOrder).toHaveLength(3);
  expect(await reload()).toEqual(labels());
  expect(settled).toHaveBeenCalledWith(expect.anything(), true);
});

it("restores the original order and signals an error on a single rejected move", async () => {
  const { move, labels, c, saves, settled, done } = await setup("2031-04-04");
  const original = labels();
  move(c.id, 0);
  saves[0].reject(new Error("Offline"));
  await done;
  expect(labels()).toEqual(original);
  expect(settled).toHaveBeenCalledWith(null, true);
});

it("does not project a delayed drag over a newer backlog placement", async () => {
  const { initial, move, b, save, saves, done } = await setup("2031-04-05");
  move(b.id, 0);
  const fresh = { ...initial, ideas: initial.ideas.map(i => i.id === b.id ? { ...i, scheduledDate: null } : i) };
  expect(applyOrder(fresh, save.mock.calls[0][0])).toBe(fresh);
  saves[0].reject(new Error("Reordered elsewhere"));
  await done;
});

import { expect, it } from "vitest";
import { POST as restore } from "../src/app/api/changes/restore/route";
import { PATCH as editExpense } from "../src/app/api/expenses/[id]/route";
import { POST as confirm } from "../src/app/api/expenses/[id]/confirm/route";
import { PATCH as reorder } from "../src/app/api/ideas/[id]/route";
import { listChanges, previewRestore, restoreTo, undoChange } from "../src/lib/changes";
import { sql } from "../src/lib/db";
import { buildPayload, createDraft, getExpense, patchExpense } from "../src/lib/expenses";
import { buildJourney, placement } from "../src/lib/journey";
import { splitUsd } from "../src/lib/money";
import { createCity, createIdea, createStay, getIdea, listStays, updateIdea } from "../src/lib/plan";
import { mutateHeaders, openTestSession } from "./helpers";

const first = { name: "Aki", via: "app" as const };
const second = { name: "Sora", via: "app" as const };
const activity = { title: "Canal walk", category: "sites" as const };
const request = (cookie: string, data: unknown, method = "PATCH") => new Request("http://local/api", {
  method, headers: mutateHeaders(cookie), body: JSON.stringify(data),
});

it("rejects stale reorders after a reschedule, unschedule, peer reorder or unversioned API request", async () => {
  const scheduledDate = "2032-04-19";
  const a = (await createIdea({ ...activity, scheduledDate }, first)).value;
  const b = (await createIdea({ ...activity, scheduledDate }, first)).value;
  const day = buildJourney({
    trip: { name: "Test", windowNote: "", month: null, startDate: scheduledDate, endDate: scheduledDate },
    ideas: [a, b], cities: [], stays: [], flights: [], trains: [],
  }).days[0];
  const cookie = await openTestSession("Joel");
  const move = placement(day, a.id, 1)!;
  const patch = (value: unknown) => reorder(request(cookie, value), { params: Promise.resolve({ id: a.id }) });
  expect((await patch({ ...move, expectedOrder: undefined })).status).toBe(409);
  for (const date of [null, "2032-04-21"]) {
    await updateIdea(a.id, { scheduledDate: date }, second);
    expect((await patch(move)).status).toBe(409);
    expect((await getIdea(a.id))?.scheduledDate).toBe(date);
    expect(await getIdea(b.id)).toEqual(b);
  }
  await updateIdea(a.id, { scheduledDate }, second);
  await updateIdea(b.id, placement(day, b.id, 0)!, second);
  const newer = await getIdea(b.id);
  expect((await patch(move)).status).toBe(409);
  expect(await getIdea(b.id)).toEqual(newer);
});

it("undoing city creation preserves later stays, dated, legacy and backlog activities, including redo", async () => {
  const city = await createCity({ name: "Otaru", startDate: "2032-04-03", dayCount: 3 }, first);
  const cityId = city.value.id;
  const dated = await createIdea({ ...activity, cityId, scheduledDate: "2032-04-10" }, second);
  const legacy = await createIdea({ ...activity, cityId, day: 2 }, second);
  const backlog = await createIdea({ ...activity, cityId }, second);
  const stay = await createStay({ name: "Harbor Inn", cityId, checkIn: "2032-04-03" }, second);
  const undone = await undoChange(city.changeId!, first.name);
  expect(await getIdea(dated.value.id)).toMatchObject({ cityId: null, scheduledDate: "2032-04-10" });
  expect(await getIdea(legacy.value.id)).toMatchObject({ cityId: null, scheduledDate: "2032-04-04" });
  expect(await getIdea(backlog.value.id)).toMatchObject({ cityId: null, scheduledDate: null });
  expect((await listStays()).find(s => s.id === stay.value.id)).toMatchObject({ cityId: null, checkIn: "2032-04-03" });
  await undoChange(undone!, first.name);
  expect(await getIdea(legacy.value.id)).toMatchObject({ cityId, day: 2, scheduledDate: "2032-04-04" });
  expect((await listStays()).find(s => s.id === stay.value.id)).toMatchObject({ cityId });
});

it("requires a current preview at restore, excludes later edits and supports a fresh undoable restore", async () => {
  const { value, changeId } = await createIdea(activity, first);
  await updateIdea(value.id, { notes: "first edit" }, first);
  const preview = await previewRestore(changeId!);
  await updateIdea(value.id, { notes: "later edit" }, second);
  const cookie = await openTestSession("Joel");
  expect((await restore(request(cookie, { to: changeId }, "POST"))).status).toBe(400);
  expect((await restore(request(cookie, preview, "POST"))).status).toBe(409);
  expect((await getIdea(value.id))?.notes).toBe("later edit");
  const result = await restore(request(cookie, await previewRestore(changeId!), "POST"));
  expect(result.status).toBe(200);
  expect((await getIdea(value.id))?.notes).toBe("");
  await undoChange((await result.json()).changeId, first.name);
  expect((await getIdea(value.id))?.notes).toBe("later edit");
});

it("restores pre-migration history without nulling required fields and uses historical city days", async () => {
  const { value: city } = await createCity({ name: "Furano", startDate: "2032-05-01", dayCount: 4 }, first);
  const created = await createIdea({ ...activity, cityId: city.id, day: 2 }, first);
  const changed = await updateIdea(created.value.id, { scheduledDate: "2032-05-04" }, second);
  await sql(`update change_rows set before = (before - 'trip_id' - 'documents' - 'needs_type_review'
    - 'scheduled_date' - 'after_key') || '{"category":"reminder"}'::jsonb where set_id = $1`, [changed!.changeId]);
  const preview = await previewRestore(created.changeId!);
  await restoreTo(preview.to, first.name, preview.revision);
  expect(await getIdea(created.value.id)).toMatchObject({
    cityId: city.id, scheduledDate: "2032-05-02", day: 2, category: "events", needsTypeReview: true, documents: [],
  });
});

it("saves a custom split once, rejects invalid and stale patches, and checks confirmation even if note is unchanged", async () => {
  await sql(`insert into fx_cache (id,rate,source,as_of,fetched_at) values (1,0.01,'test',current_date,now())
    on conflict (id) do update set rate = 0.01, fetched_at = now()`);
  const draft = await createDraft(await buildPayload({
    description: "Lunch", paidBy: "Aki", submittedBy: "Aki", participants: ["Aki"], totalJpy: 1000,
  }));
  const cookie = await openTestSession("Joel");
  const ctx = { params: Promise.resolve({ id: draft.id }) };
  const save = (payload: unknown, expectedRevision = draft.revision) =>
    editExpense(request(cookie, { expectedRevision, payload }), ctx);
  const participants = ["Aki", "Sora", "Rei", "Nami", "Kai"];
  const splits = participants.map((name, i) => ({ name, jpy: [500, 225, 125, 100, 50][i], usd: 999 }));
  const before = (await listChanges({})).changes.length;
  for (const invalid of [splits.slice(1), [...splits].reverse(), splits.map(s => ({ ...s, jpy: 10 }))]) {
    expect((await save({ participants, splits: invalid })).status).toBe(400);
  }
  expect((await save({ participants: ["Aki", "Aki"] })).status).toBe(400);
  expect((await save({ fx: { rate: 2 } })).status).toBe(400);
  expect(await getExpense(draft.id)).toEqual(draft);
  const result = await save({ participants, splits, totalJpy: 1000 });
  expect(result.status).toBe(200);
  const { expense } = await result.json();
  expect(expense.payload.participants).toEqual(participants);
  expect(expense.payload.splits).toEqual(splits.map(s => ({ ...s, usd: s.jpy / 100 })));
  expect((await listChanges({})).changes.length).toBe(before + 1);
  expect((await save({ notes: "stale" })).status).toBe(409);
  const next = await patchExpense(draft.id, {
    splits: participants.map(name => ({ name, jpy: 200 })),
  }, second.name, expense.revision);
  const approve = (expectedRevision: string) => confirm(request(cookie, {
    expectedRevision, expectedNote: expense.trackerNote, sendToTracker: false,
  }, "POST"), ctx);
  expect((await approve(expense.revision)).status).toBe(409);
  expect((await approve(next!.revision!)).status).toBe(200);
  expect((await save({ participants, splits }, next!.revision)).status).toBe(409);
  expect((await getExpense(draft.id))?.payload.splits.map(s => s.jpy)).toEqual([200, 200, 200, 200, 200]);
  expect(splitUsd([1, 1, 1, 0], 0.02)).toEqual([0.01, 0, 0.01, 0]);
});

it("serializes two draft writes against one revision and only accepts one edit", async () => {
  await sql(`insert into fx_cache (id,rate,source,as_of,fetched_at) values (1,0.01,'test',current_date,now())
    on conflict (id) do update set rate = 0.01, fetched_at = now()`);
  const draft = await createDraft(await buildPayload({
    description: "Tea", paidBy: "Aki", submittedBy: "Aki", participants: ["Aki", "Sora"], totalJpy: 500,
  }));
  const edits = await Promise.allSettled([125, 325].map(jpy => patchExpense(draft.id, {
    splits: [{ name: "Aki", jpy }, { name: "Sora", jpy: 500 - jpy }],
  }, "Aki", draft.revision)));
  expect(edits.filter(e => e.status === "fulfilled")).toHaveLength(1);
  expect(edits.find(e => e.status === "rejected")?.reason).toMatchObject({ status: 409 });
  expect([125, 325]).toContain((await getExpense(draft.id))!.payload.splits[0].jpy);
});

import { beforeEach, describe, expect, it } from "vitest";
import { restoreTo } from "../src/lib/changes";
import { ideaCategorySchema, normalizeIdeaCategory } from "../src/lib/contract";
import { sql } from "../src/lib/db";
import { createIdea, getIdea, listIdeas, updateIdea } from "../src/lib/plan";
import { listCities } from "../src/lib/plan";

const joel = { name: "Joel", via: "app" as const };

describe("activity types", () => {
  beforeEach(async () => {
    await restoreTo(1, null);
  });

  it("loads leftover Activity and Reminder rows without dropping them", async () => {
    const city = (await listCities())[0]!;
    const activity = (await createIdea({ cityId: city.id, category: "events", title: "Old activity" }, joel)).value;
    const reminder = (await createIdea({ cityId: city.id, category: "events", title: "Old reminder" }, joel)).value;
    await sql("update ideas set category = 'activity', needs_type_review = false where id = $1", [activity.id]);
    await sql("update ideas set category = 'reminder', needs_type_review = false where id = $1", [reminder.id]);

    const loadedActivity = await getIdea(activity.id);
    const loadedReminder = await getIdea(reminder.id);
    expect(loadedActivity).toMatchObject({ category: "events", needsTypeReview: false, title: "Old activity" });
    expect(loadedReminder).toMatchObject({ category: "events", needsTypeReview: true, title: "Old reminder" });
    expect((await listIdeas(null)).some((row) => row.id === reminder.id && row.needsTypeReview)).toBe(true);
  });

});

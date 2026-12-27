import { PGlite } from "@electric-sql/pglite";
import { readFile, readdir } from "node:fs/promises";
import { it, expect } from "vitest";
import { MAY_TRIP_ID } from "../src/lib/trip-context";

it("upgrades a populated 035 database without exposing private or orphan chat photos or hiding shared files", async () => {
  const db = new PGlite();
  try {
    const files = (await readdir("migrations")).filter(f => f.endsWith(".sql")).sort();
    const steps = files.filter(f => f < "036_");
    expect(steps.at(-1)).toBe("035_journey_estimates.sql");
    for (const step of steps) await db.exec(await readFile("migrations/" + step, "utf8"));
    await db.exec(`
      insert into images (id, trip_id, mime, bytes, filename)
      select id, '${MAY_TRIP_ID}', 'image/png', 'bytes', case when id = 'editor' then 'ticket.png' end
        from unnest(array['private', 'orphan', 'archive', 'shared', 'folder', 'history', 'editor']) as files(id);
      insert into chat_messages (id, trip_id, role, image_id, thread_user_id)
      select 'chat-' || id, trip_id, 'user', id, case when id <> 'archive' then 'm-jarrod' end
        from images where id in ('private', 'archive', 'shared');
      insert into ideas (id, trip_id, category, title, documents)
        values ('activity', '${MAY_TRIP_ID}', 'sites', 'Shared ticket', '[{"id":"shared"}]');
      insert into trip_documents (id, trip_id, image_id, name, mime, kind, status)
        values ('ticket', '${MAY_TRIP_ID}', 'folder', 'Ticket', 'image/png', 'file', 'kept');
      with made as (
        insert into change_sets (trip_id, via, kind, summary)
        values ('${MAY_TRIP_ID}', 'app', 'plan', 'Removed confirmation') returning id
      )
      insert into change_rows (set_id, entity, entity_id, before, after)
        select id, 'idea', 'activity', '{"confirmation_image_id":"history"}', '{}' from made;
    `);
    await db.exec(await readFile("migrations/036_private_chat_images.sql", "utf8"));
    const images = (await db.query("select id, private_chat, private_owner_id from images order by id")).rows;
    expect(images).toContainEqual({ id: "private", private_chat: true, private_owner_id: "m-jarrod" });
    expect(images).toContainEqual({ id: "orphan", private_chat: true, private_owner_id: null });
    for (const id of ["archive", "shared", "folder", "history", "editor"]) {
      expect(images).toContainEqual({ id, private_chat: false, private_owner_id: null });
    }

    // A request started by the previous deployment can finish after migration.
    // Its old INSERT omits both new columns. Even an old clear must not expose it.
    await db.exec(`
      insert into images (id, trip_id, mime, bytes)
        values ('in-flight', '${MAY_TRIP_ID}', 'image/png', 'legacy');
      insert into chat_messages (id, trip_id, role, image_id, thread_user_id)
        values ('legacy-turn', '${MAY_TRIP_ID}', 'user', 'in-flight', 'm-joel');
      delete from chat_messages where id = 'legacy-turn';
    `);
    const oldWorker = await db.query("select private_chat, private_owner_id from images where id='in-flight'");
    expect(oldWorker.rows).toEqual([{ private_chat: true, private_owner_id: "m-joel" }]);
  } finally {
    await db.close();
  }
});

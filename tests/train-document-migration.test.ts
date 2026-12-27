import { readdir, readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { expect, it } from "vitest";

it("upgrades 033 documents without losing links and allows only train as a new target", async () => {
  const db = new PGlite();
  try {
    const files = (await readdir("migrations")).filter(f => f.endsWith(".sql")).sort();
    for (const file of files.filter(f => f < "034_")) {
      await db.exec(await readFile(`migrations/${file}`, "utf8"));
    }
    await db.exec(`
      insert into trip_documents (id, trip_id, name, mime, kind, status, attached_kind, attached_id)
      select coalesce(target, 'pending'), 'trip-nippon-v3', 'ticket.pdf', 'application/pdf', 'file',
        case when target is null then 'waiting' else 'kept' end, target, target || '-1'
      from unnest(array['stay', 'flight', 'idea', 'city', 'day', null]) as target
    `);
    const documents = async () => (await db.query("select * from trip_documents order by id")).rows;
    const before = await documents();
    const attach = (kind: string) => db.query(
      "update trip_documents set attached_kind = $1, attached_id = 'rail-1' where id = 'pending' returning attached_kind",
      [kind],
    );
    const violation = { code: "23514", constraint: "trip_documents_attached_kind_check" };
    await expect(attach("train")).rejects.toMatchObject(violation);

    const migration = await readFile("migrations/034_train_document_target.sql", "utf8");
    await db.transaction(tx => tx.exec(migration));
    expect(await documents()).toEqual(before);
    expect((await attach("train")).rows).toEqual([{ attached_kind: "train" }]);
    await expect(attach("unknown")).rejects.toMatchObject(violation);
  } finally {
    await db.close();
  }
});

import { readdir, readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { expect, it } from "vitest";
import { projectBooking } from "../src/lib/bookings";
import { MAY_TRIP_ID, runWithTrip } from "../src/lib/trip-context";

it("upgrades a populated 043 trip without dropping legacy rows, original associations or chat privacy", async () => {
  const db = new PGlite();
  try {
    const files = (await readdir("migrations")).filter(f=>f.endsWith(".sql")).sort();
    for (const file of files.filter(f=>f<"044_")) await db.exec(await readFile("migrations/"+file,"utf8"));
    await db.exec(`
      insert into images(id,trip_id,mime,bytes,filename,private_chat,private_owner_id)
      select id,'trip-nippon-v3','application/pdf','abc'::bytea,id,id='chat',case when id='chat' then 'm-joel' end
      from unnest(array['pass','original','activity','chat']) id;
      insert into flights(id,trip_id,from_place,to_place,travelers,updated_by,confirmation,documents)
      values('old','trip-nippon-v3','NRT','CTS','Joel','Joel','legacy-code','[{"id":"pass"},{"id":"original"}]');
      insert into ideas(id,trip_id,category,title,documents)
      values('shared','trip-nippon-v3','coffee','Shared','[{"id":"activity"},{"id":"original"}]');
      insert into trip_documents(id,trip_id,image_id,name,mime,kind,status,created_by)
      values('source','trip-nippon-v3','original','original.pdf','application/pdf','file','kept','m-joel');
    `);
    const snapshot = async()=> (await db.query(`
      select to_jsonb(f)-'booking_data' as snapshot from flights f where id='old'
      union all select to_jsonb(i)-'booking_data' from ideas i where id='shared'
      union all select to_jsonb(m) from trip_members m order by snapshot`)).rows;
    const before = await snapshot();
    const migration = await readFile("migrations/044_group_bookings.sql","utf8");
    await db.transaction(tx=>tx.exec(migration));
    expect(await snapshot()).toEqual(before);
    const [flight] = (await db.query<Record<string,unknown>>("select * from flights where id='old'")).rows;
    expect(projectBooking(flight).confirmation).toBe("legacy-code");
    expect(runWithTrip({tripId:MAY_TRIP_ID,role:"member",user:{id:"m-joel",name:"Joel"}},()=>projectBooking(flight).confirmation)).toBe("");
    const filesAfter = (await db.query("select id,file_scope,uploaded_by,private_chat from images order by id")).rows;
    expect(filesAfter).toEqual(expect.arrayContaining([
      expect.objectContaining({id:"original",file_scope:"original",uploaded_by:"m-joel"}),
      expect.objectContaining({id:"activity",file_scope:"shared"}),
      expect.objectContaining({id:"pass",file_scope:"booking",uploaded_by:"m-jarrod"}),
      expect.objectContaining({id:"chat",private_chat:true}),
    ]));
    expect((await db.query("select attachment_targets from trip_documents where id='source'")).rows[0]).toEqual({
      attachment_targets:expect.arrayContaining([expect.objectContaining({id:"old"}),expect.objectContaining({id:"shared"})]),
    });
  } finally { await db.close(); }
});

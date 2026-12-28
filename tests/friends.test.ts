import { expect, it } from "vitest";
import { GET, POST } from "@/app/api/friends/route";
import { GET as bootstrap } from "@/app/api/bootstrap/route";
import { sql, transaction } from "@/lib/db";
import { createTrip, deleteTrip, getTripMembership, removeTripMember } from "@/lib/trips";
import { acceptInvite, createInvite } from "@/lib/invites";
import { setupFriends } from "../scripts/friends-setup";
import { mutateHeaders, readHeaders, registerTestUser } from "./helpers";

const api = "http://local/api/friends";
const post = (cookie: string, action: string, fields = {}) => POST(new Request(api, {
  method: "POST", headers: mutateHeaders(cookie), body: JSON.stringify({action, ...fields}),
}));
const get = (cookie: string, suffix = "") => GET(new Request(api + suffix, {headers: readHeaders(cookie)}));
const user = async (name: string) => ({...await registerTestUser(name), name});
const join = async (sender: string, recipient: string) => {
  const {code} = await (await post(sender, "createCode")).json();
  expect((await post(recipient, "acceptCode", {code})).status).toBe(200);
  return (await (await get(sender)).json()).friends[0].id;
};

it("requires sign-in, same origin, a private code and explicit acceptance", async () => {
  const a = await user("Host"), b = await user("Guest"), c = await user("Other");
  expect((await get("")).status).toBe(401);
  expect((await POST(new Request(api, {method:"POST", headers:{cookie:a.cookie,"sec-fetch-site":"cross-site"},body:"{}"}))).status).toBe(403);
  expect((await post(a.cookie,"createCode",{userId:b.id})).status).toBe(400);
  const first = await (await post(a.cookie,"createCode")).json();
  expect((await post(a.cookie,"previewCode",{code:first.code})).status).toBe(404);
  await post(a.cookie,"cancelCode",{id:first.codeId});
  expect((await post(b.cookie,"acceptCode",{code:first.code})).status).toBe(404);
  const {code} = await (await post(a.cookie,"createCode")).json();
  expect(await sql("select id from friend_codes where token_hash = $1", [code])).toEqual([]);
  expect(await (await post(b.cookie,"previewCode",{code})).json()).toEqual({name:a.name});
  expect((await (await get(b.cookie)).json()).friends).toEqual([]);
  const responses = await Promise.all([b,c].map(p => post(p.cookie, "acceptCode",{code})));
  expect(responses.map(r=>r.status).sort()).toEqual([200,404]);
  const winner = responses[0].ok ? b : c;
  const loser = winner === b ? c : b;
  const {friends} = await (await get(a.cookie)).json();
  const id = friends[0].id;
  expect(friends).toEqual([{id,name:winner.name,inviteId:null}]);
  expect((await post(winner.cookie,"acceptCode",{code})).status).toBe(200);
  await post(loser.cookie,"remove",{id});
  expect((await (await get(winner.cookie)).json()).friends[0].name).toBe(a.name);
  await post(winner.cookie,"remove",{id});
  expect((await post(winner.cookie,"acceptCode",{code})).status).toBe(404);
  expect((await (await get(a.cookie)).json()).friends).toEqual([]);
});

it("scopes invitations, rechecks decisions, preserves accepted trips and prevents stale grants", async () => {
  const a = await user("Owner"), b = await user("Buddy"), c = await user("Third");
  const trip = (await createTrip(a, {name:"Road trip",destinationCountry:"US"})).id;
  const id = await join(a.cookie,b.cookie);
  const send = () => post(a.cookie,"invite",{trip,id});
  const inbox = async (cookie=b.cookie) => (await (await get(cookie,"?inbox")).json()).invitations;
  const scope = () => bootstrap(new Request("http://local/api/bootstrap",{headers:readHeaders(b.cookie,trip)}));
  expect((await get(b.cookie,"?trip="+trip)).status).toBe(404);
  expect((await post(b.cookie,"invite",{trip,id})).status).toBe(404);
  await Promise.all([send(),send()]);
  const [invitation] = await inbox();
  expect(await inbox()).toEqual([{id:invitation.id,sender:"Owner",tripName:"Road trip"}]);
  expect(await inbox(c.cookie)).toEqual([]);
  expect((await scope()).status).toBe(404);
  const decide = (cookie:string, action:string, target=invitation.id) => post(cookie,action,{id:target});
  for (const action of ["accept","decline","cancel"]) expect((await decide(c.cookie,action)).status).toBe(404);
  expect((await decide(b.cookie,"cancel")).status).toBe(404);
  expect((await decide(a.cookie,"accept")).status).toBe(404);
  expect((await decide(b.cookie,"decline")).status).toBe(200);
  expect((await decide(b.cookie,"decline")).status).toBe(200);
  expect((await decide(b.cookie,"accept")).status).toBe(404);
  await send();
  const second = (await inbox())[0].id;
  expect((await decide(a.cookie,"cancel",second)).status).toBe(200);
  expect((await decide(b.cookie,"accept",second)).status).toBe(404);
  await send();
  const third = (await inbox())[0].id;
  const responses = await Promise.all([1,2].map(()=>decide(b.cookie,"accept",third)));
  expect(responses.map(r=>r.status)).toEqual([200,200]);
  expect((await scope()).status).toBe(200);
  expect((await send()).status).toBe(404);
  expect((await post(b.cookie,"invite",{trip,id})).status).toBe(404);
  await removeTripMember(trip,b.id);
  expect((await decide(b.cookie,"accept",third)).status).toBe(404);
  await send();
  const fourth = (await inbox())[0].id;
  await acceptInvite((await createInvite(trip,a)).token,b);
  expect(await inbox()).toEqual([]);
  await removeTripMember(trip,b.id);
  expect((await decide(b.cookie,"accept",fourth)).status).toBe(404);
  await send();
  const fifth = (await inbox())[0].id;
  await post(b.cookie,"remove",{id});
  expect((await decide(b.cookie,"accept",fifth)).status).toBe(404);
  expect(await getTripMembership(trip,b.id)).toBeNull();
  const again = await join(a.cookie,b.cookie);
  await post(a.cookie,"invite",{trip,id:again});
  await decide(b.cookie,"accept",(await inbox())[0].id);
  await post(a.cookie,"remove",{id:again});
  expect((await scope()).status).toBe(200);
  expect(await inbox()).toEqual([]);
});

it("expires codes and direct invites and respects deleted trips", async () => {
  const a = await user("Alice"), b = await user("Bob");
  const {code} = await (await post(a.cookie,"createCode")).json();
  await sql("update friend_codes set expires_at = now() where sender=$1",[a.id]);
  expect((await post(b.cookie,"acceptCode",{code})).status).toBe(404);
  const id = await join(a.cookie,b.cookie);
  const trip = (await createTrip(a,{name:"Japan"})).id;
  await post(a.cookie,"invite",{trip,id});
  const picker = async () => (await (await get(a.cookie,"?trip="+trip)).json()).friends[0].inviteId;
  const expired = await picker();
  await sql("update friend_trip_invites set expires_at=now() where id=$1",[expired]);
  expect((await post(b.cookie,"accept",{id:expired})).status).toBe(404);
  await post(a.cookie,"invite",{trip,id});
  const fresh = await picker();
  expect(fresh).not.toBe(expired);
  await deleteTrip(trip,a.id);
  expect((await post(b.cookie,"accept",{id:fresh})).status).toBe(404);
});

it("bootstraps only explicitly verified pre-existing identities once, never by name", async () => {
  const emails: Record<string,string> = {}, env: Record<string,string> = {};
  await sql("insert into users (id,name) values ('m-fifth','Different display'),('m-guest-extra','Sean')");
  for (const name of ["jarrod","robby","sam","joel","sean"]) {
    const id = name === "sean" ? "m-fifth" : "m-"+name;
    emails[id] = name+"@example.test";
    const sub = env["FRIENDS_"+name.toUpperCase()+"_SUB"] = "user_test_"+name;
    await sql("update users set auth_sub=$1, auth_email=$2, profile_ready_at=now()-interval '1 day' where id=$3",[sub,emails[id],id]);
  }
  env.ALLOWED_EMAILS = JSON.stringify(emails);
  const run = (apply=false) => transaction(q=>setupFriends(q,env,apply));
  const pairs = () => sql("select * from friendships where first_user like 'm-%' and second_user like 'm-%'");
  await run();
  expect(await pairs()).toHaveLength(0);
  const sub = env.FRIENDS_SEAN_SUB;
  env.FRIENDS_SEAN_SUB = "user_wrong_person";
  await expect(run(true)).rejects.toThrow("match");
  env.FRIENDS_SEAN_SUB = sub;
  await sql("update users set profile_ready_at=now() + interval '1 day' where id='m-fifth'");
  await expect(run(true)).rejects.toThrow("match");
  await sql("update users set profile_ready_at=now() - interval '1 day' where id='m-fifth'");
  await run(true);
  expect(await pairs()).toHaveLength(10);
  expect(await sql("select id from friendships where 'm-guest-extra' in (first_user, second_user)")).toEqual([]);
  await expect(run(true)).rejects.toThrow("already completed");
});

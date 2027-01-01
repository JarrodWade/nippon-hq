import type { FriendList } from "@/lib/friends";
import { claimAssignedProfile, createProfileForSub, clearProfilePhoto, saveProfilePhoto } from "@/lib/profile";
import { parseProfileEmails } from "@/lib/allowlist";
import { GET as originalPhoto } from "@/app/api/profile-photos/[id]/route";
import sharp from "sharp";
import { afterEach, expect, it, vi } from "vitest";
import { GET, POST } from "@/app/api/friends/route";
import { GET as bootstrap } from "@/app/api/bootstrap/route";
import { sql, transaction } from "@/lib/db";
import { createTrip, deleteTrip, getTripMembership, removeTripMember } from "@/lib/trips";
import { acceptInvite, createInvite } from "@/lib/invites";
import { setupFriends } from "../scripts/friends-setup";
import { mutateHeaders, readHeaders } from "./helpers";

const api = "http://local/api/friends";
const post = (cookie: string, action: string, fields = {}) => POST(new Request(api, {
  method: "POST", headers: mutateHeaders(cookie), body: JSON.stringify({action, ...fields}),
}));
const get = (cookie: string, suffix = "") => GET(new Request(api + suffix, {headers: readHeaders(cookie)}));
afterEach(() => vi.unstubAllEnvs());
async function user(name: string) {
  const email = name.toLowerCase() + "@example.test", id = "m-guest-" + name.toLowerCase(), sub = "user_test_" + name;
  vi.stubEnv("ALLOWED_EMAILS", JSON.stringify({...parseProfileEmails(process.env.ALLOWED_EMAILS), [id]:email}));
  await sql("insert into users(id,name,auth_sub,auth_email,profile_ready_at) values ($1,$2,$3,$4,now())",[id,name,sub,email]);
  return {id,name,cookie:"nhq_test_sub="+sub+"; nhq_test_email="+email};
}
type User = Awaited<ReturnType<typeof user>>;
const search = async (a:User,name:string) => (await (await post(a.cookie,"search",{name})).json()).matches;
const list = async (a:User,suffix="") => (await (await get(a.cookie,suffix)).json());
const decide = async (a:User,action:string,id:string) => (await post(a.cookie,action,{id})).status;
async function request(a:User,b:User) {
  const [hit] = await search(a,b.name);
  expect(await decide(a,"requestFriend",hit.id)).toBe(200);
  return (await list(b,"?inbox")).requests[0].id;
}
async function join(a:User,b:User) {
  expect(await decide(b,"acceptFriend",await request(a,b))).toBe(200);
  return (await list(a)).friends[0].id;
}

it("limits results to public cards for active admitted profiles with viewer-bound matches", async () => {
  const a = await user("Host"), b = await user("Guest"), c = await user("Other");
  expect((await get("")).status).toBe(401);
  expect((await post("","search",{name:b.name})).status).toBe(401);
  expect((await POST(new Request(api,{method:"POST",headers:{cookie:a.cookie,"sec-fetch-site":"cross-site"},body:"{}"}))).status).toBe(403);
  for (const action of ["createCode","acceptCode"]) expect((await post(a.cookie,action)).status).toBe(400);
  for (const name of ["","    ","a".repeat(41),"guest@example.test"]) {
    expect((await post(a.cookie,"search",{name})).status).toBe(400);
  }
  for (const name of [a.name,"%","_","user_test","Jarrod"]) expect(await search(a,name)).toEqual([]);
  const img = await sharp({create:{width:240,height:140,channels:3,background:"#a33636"}}).withMetadata().png().toBuffer();
  await sql("update users set photo_bytes=$2,photo_mime='image/png' where id=$1",[b.id,img]);
  const response = await post(a.cookie,"search",{name:"  uEs  "});
  expect(response.headers.get("cache-control")).toContain("no-store");
  const {matches} = await response.json();
  expect(matches).toEqual([{id:expect.any(String),name:"Guest",avatar:expect.stringMatching(/^data:image\/webp;base64,/)}]);
  expect(JSON.stringify(matches)).not.toMatch(/m-guest-|user_test|@example|profile-photos/);
  const thumb = await sharp(Buffer.from(matches[0].avatar.split(",")[1],"base64")).metadata();
  expect(thumb.width).toBe(80);
  expect(thumb.exif).toBeUndefined();
  expect((await originalPhoto(new Request(api,{headers:readHeaders(a.cookie)}),{params:Promise.resolve({id:b.id})})).status).toBe(404);
  const {id} = matches[0];
  expect(await decide(c,"requestFriend",id)).toBe(404);
  await sql("update users set name='GuestTwo' where id=$1",[b.id]);
  expect(await decide(a,"requestFriend",id)).toBe(404);
  const [old] = await search(a,"GuestTwo");
  await sql("update friend_matches set expires_at=now() where id=$1",[old.id]);
  expect(await decide(a,"requestFriend",old.id)).toBe(404);
  await sql("update users set auth_email='removed@example.test' where id=$1",[b.id]);
  expect(await search(a,"GuestTwo")).toEqual([]);
  expect((await get(b.cookie)).status).toBe(403);
});

const picture = (background: string) => sharp({
  create:{width:160,height:120,channels:3,background},
}).withMetadata().jpeg().toBuffer();

it("keeps current thumbnails in search, accepted friends and the owner picker without granting original access",async()=>{
  const a = await user("Jun"), b = await user("Nao"), outsider = await user("Rin");
  const trip = (await createTrip(a,{name:"Spring"})).id;
  const photo = async (scope = "") => (await list(a,scope)).friends[0].avatar;
  const picker = "?trip="+trip;
  await saveProfilePhoto(b.id,await picture("#008877"));
  const [match] = await search(a,b.name);
  expect(match.avatar).toMatch(/^data:image\/webp;base64,/);
  const pair = await join(a,b);
  expect(await photo()).toBe(match.avatar);
  expect(await photo(picker)).toBe(match.avatar);
  expect((await list(outsider)).friends).toEqual([]);
  expect((await get(outsider.cookie,picker)).status).toBe(404);
  expect((await originalPhoto(new Request(api,{headers:readHeaders(a.cookie)}),{params:Promise.resolve({id:b.id})})).status).toBe(404);
  await saveProfilePhoto(b.id,await picture("#eeaa44"));
  const changed = await photo();
  expect(changed).toMatch(/^data:image\/webp;base64,/);
  expect(changed).not.toBe(match.avatar);
  expect(await photo(picker)).toBe(changed);
  await clearProfilePhoto(b.id);
  expect(await photo()).toBeNull();
  expect(await photo(picker)).toBeNull();
  await sql("update users set photo_bytes=$2,photo_mime='image/jpeg' where id=$1",[b.id,Buffer.from("bad image")]);
  expect(await photo()).toBeNull();
  await decide(a,"remove",pair);
  expect((await list(a,picker)).friends).toEqual([]);
});

it("requires consent even on crossed requests, prevents stale replays and leaves both users tripless",async()=>{
  const a = await user("Maple"), b = await user("Pine"), c = await user("Elm");
  const [ab] = await search(a,b.name), [ba] = await search(b,a.name);
  const race = await Promise.all([decide(a,"requestFriend",ab.id),decide(b,"requestFriend",ba.id)]);
  const [from,to] = race[0] === 200 ? [a,b] : [b,a];
  expect(race.sort()).toEqual([200,404]);
  expect((await list(from)).friends).toEqual([]);
  expect(await search(from,to.name)).toEqual([]);
  const {requests} = await list(to,"?inbox");
  const id = requests[0].id;
  expect(requests).toEqual([{id,name:from.name,avatar:null,outgoing:false}]);
  expect((await list(c,"?inbox")).requests).toEqual([]);
  for (const actor of [from,c]) expect(await decide(actor,"acceptFriend",id)).toBe(404);
  expect(await decide(to,"cancelFriend",id)).toBe(404);
  expect(await decide(to,"declineFriend",id)).toBe(200);
  expect(await decide(to,"acceptFriend",id)).toBe(404);
  expect(await decide(a,"requestFriend",ab.id)).toBe(404);
  const second = await request(from,to);
  expect(await decide(from,"cancelFriend",second)).toBe(200);
  expect(await decide(to,"acceptFriend",second)).toBe(404);
  const fresh = await request(a,b);
  expect((await Promise.all([1,2].map(()=>decide(b,"acceptFriend",fresh)))).sort()).toEqual([200,404]);
  const {friends} = await list(a);
  expect(friends).toEqual([{id:expect.any(String),name:b.name,avatar:null,inviteId:null}]);
  expect(await search(a,b.name)).toEqual([]);
  expect(await sql("select 1 from trip_members where user_id=any($1::text[])",[[a.id,b.id]])).toEqual([]);
  await decide(c,"remove",friends[0].id);
  expect((await list(a)).friends).toHaveLength(1);
  await decide(a,"remove",friends[0].id);
  expect(await decide(b,"acceptFriend",fresh)).toBe(404);
  expect((await list(a)).friends).toEqual([]);
});

it("applies per-user limits and rechecks removed accounts",async()=>{
  const a = await user("Summer"), b = await user("Autumn");
  const id = await request(a,b);
  const allowed = parseProfileEmails(process.env.ALLOWED_EMAILS)!;
  delete allowed[a.id];
  vi.stubEnv("ALLOWED_EMAILS",JSON.stringify(allowed));
  expect((await list(b,"?inbox")).requests).toEqual([]);
  expect(await decide(b,"acceptFriend",id)).toBe(404);
  await sql("insert into friend_limits(actor,action,attempts) values ($1,'search',40),($1,'requestFriend',10)",[b.id]);
  expect((await post(b.cookie,"search",{name:"Summer"})).status).toBe(429);
  expect(await decide(b,"requestFriend",id)).toBe(429);
  await sql("update friend_limits set started_at=now()-interval '16 minutes' where actor=$1",[b.id]);
  expect(await search(b,"Summer")).toEqual([]);
});

it("hides stale trip invitations and rechecks active admission before granting membership",async()=>{
  const a = await user("River"), b = await user("Sky");
  const trip = (await createTrip(a,{name:"East"})).id;
  const id = await join(a,b);
  await post(a.cookie,"invite",{trip,id});
  const [invite] = (await list(b,"?inbox")).invitations;
  const allowed = parseProfileEmails(process.env.ALLOWED_EMAILS)!;
  delete allowed[a.id];
  vi.stubEnv("ALLOWED_EMAILS",JSON.stringify(allowed));
  expect((await list(b,"?inbox")).invitations).toEqual([]);
  expect(await decide(b,"accept",invite.id)).toBe(404);
  expect(await getTripMembership(trip,b.id)).toBeNull();
});

it("scopes invitations, rechecks decisions, preserves accepted trips and prevents stale grants", async () => {
  const a = await user("Owner"), b = await user("Buddy"), c = await user("Third");
  const trip = (await createTrip(a, {name:"Road trip",destinationCountry:"US"})).id;
  const id = await join(a,b);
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
  const again = await join(a,b);
  await post(a.cookie,"invite",{trip,id:again});
  await decide(b.cookie,"accept",(await inbox())[0].id);
  await post(a.cookie,"remove",{id:again});
  expect((await scope()).status).toBe(200);
  expect(await inbox()).toEqual([]);
});

it("expires friend requests and direct invites and respects deleted trips", async () => {
  const a = await user("Alice"), b = await user("Bob");
  const expiredRequest = await request(a,b);
  await sql("update friend_requests set expires_at = now() where sender=$1",[a.id]);
  expect(await decide(b,"acceptFriend",expiredRequest)).toBe(404);
  const id = await join(a,b);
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
  const pairs = () => sql("select * from friendships where first_user=any($1::text[]) and second_user=any($1::text[])",[Object.keys(emails)]);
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
  vi.stubEnv("ALLOWED_EMAILS",env.ALLOWED_EMAILS);
  const cookie = "nhq_test_sub="+env.FRIENDS_JARROD_SUB+"; nhq_test_email="+emails["m-jarrod"];
  const current = async (): Promise<FriendList> => (await get(cookie)).json();
  const seeded = await current();
  expect(seeded.friends).toHaveLength(4);
  expect(seeded.requests).toEqual([]);
  // The original slots have bundled portraits even without an uploaded photo.
  const portraits = seeded.friends.flatMap(card => card.avatar ? [card.avatar] : []);
  expect(portraits).toHaveLength(3);
  expect(new Set(portraits).size).toBe(3);
  expect(JSON.stringify(seeded)).not.toMatch(/avatars\/|profile-photos\/|m-fifth|m-joel/);
  for (const portrait of portraits) {
    const meta = await sharp(Buffer.from(portrait.split(",")[1],"base64")).metadata();
    expect([meta.format,meta.width,meta.height,meta.exif]).toEqual(["webp",80,80,undefined]);
  }
  await sql("update users set name='Renamed' where id='m-joel'");
  await sql("update users set name='Joel' where id='m-fifth'");
  const byName = async (name:string) => (await current()).friends.find(card => card.name === name)?.avatar;
  const original = await byName("Renamed");
  expect(original).toMatch(/^data:image\/webp;base64,/);
  expect(await byName("Joel")).toBeNull();
  await saveProfilePhoto("m-joel", await picture("#2277aa"));
  expect(await byName("Renamed")).not.toBe(original);
  await clearProfilePhoto("m-joel");
  expect(await byName("Renamed")).toBe(original);
  expect(await sql("select id from friendships where 'm-guest-extra' in (first_user, second_user)")).toEqual([]);
  await expect(run(true)).rejects.toThrow("already completed");
});

it("introduces only the configured pair once at signup, without sharing any trip or restoring a removed friendship", async () => {
  const host = await user("Sponsor");
  const guest = { email: "visitor@example.test", name: "Visitor", sub: "user_test_Visitor" };
  const pair = { guestId: "m-guest-visitor", guestEmail: guest.email, friendId: host.id,
    friendEmail: "sponsor@example.test", friendSub: "user_test_Sponsor" };
  const base = { ...parseProfileEmails(process.env.ALLOWED_EMAILS), [pair.guestId]: guest.email };
  vi.stubEnv("ALLOWED_EMAILS", JSON.stringify(base));
  vi.stubEnv("SIGNUP_FRIEND", JSON.stringify(pair));
  const created = await createProfileForSub(guest);
  expect(created.id).toBe(pair.guestId);
  const cookie = "nhq_test_sub=" + guest.sub + "; nhq_test_email=" + guest.email;
  const visitor = { ...created, cookie };
  const result = await list(visitor);
  expect(result.friends.map((f: {name:string}) => f.name)).toEqual([host.name]);
  expect((await list(host)).friends.map((f: {name:string}) => f.name)).toEqual([guest.name]);
  expect((await list(visitor,"?inbox"))).toMatchObject({ invitations: [], requests: [] });
  expect(await sql("select 1 from trip_members where user_id=$1",[created.id])).toEqual([]);
  expect(await decide(visitor, "remove", result.friends[0].id)).toBe(200);
  await claimAssignedProfile(guest);
  expect((await list(visitor)).friends).toEqual([]);
  expect((await list(host)).friends).toEqual([]);

  for (const [i, override] of [{friendSub:"user_test_Different"}, {guestEmail:guest.email},
    {friendEmail:"other@example.test"}, {guestId:pair.guestId}, null].entries()) {
    const id = "m-guest-sample" + i;
    const email = "sample" + i + "@example.test";
    vi.stubEnv("ALLOWED_EMAILS", JSON.stringify({ ...base, [id]: email }));
    vi.stubEnv("SIGNUP_FRIEND", override ? JSON.stringify({ ...pair, guestId:id, guestEmail:email, ...override }) : "{");
    await createProfileForSub({ name: "Sample" + i, sub: "user_test_sample" + i, email });
    expect(await sql("select 1 from friendships where $1 in (first_user,second_user)",[id])).toEqual([]);
  }
});

it("links pending guests to the same host independently in either signup order and skips ambiguous guests", async () => {
  const host = await user("Connector");
  const guests = ["First", "Second", "Conflict"].map(name => ({
    name, sub: "user_test_" + name, email: name.toLowerCase() + "@example.test",
  }));
  const pairs = guests.map(g => ({
    guestId: "m-guest-" + g.name.toLowerCase(), guestEmail: g.email,
    friendId: host.id, friendEmail: "connector@example.test", friendSub: "user_test_Connector",
  }));
  vi.stubEnv("ALLOWED_EMAILS", JSON.stringify({
    ...parseProfileEmails(process.env.ALLOWED_EMAILS),
    ...Object.fromEntries(pairs.map(p => [p.guestId, p.guestEmail])),
  }));
  vi.stubEnv("SIGNUP_FRIEND", JSON.stringify([...pairs, { ...pairs[2], friendSub: "user_test_Other" }]));
  for (const i of [1, 0, 2]) {
    const guest = guests[i];
    const profile = await createProfileForSub(guest);
    const visitor = { ...profile, cookie: "nhq_test_sub=" + guest.sub + "; nhq_test_email=" + guest.email };
    expect((await list(visitor)).friends.map((f: { name: string }) => f.name)).toEqual(i === 2 ? [] : [host.name]);
    expect(await sql("select 1 from trip_members where user_id=$1", [profile.id])).toEqual([]);
  }
  expect((await list(host)).friends.map((f: { name: string }) => f.name).sort()).toEqual(["First", "Second"]);
});

import { expect, it } from "vitest";
import { createFlight, deleteFlight, listFlights, updateFlight } from "../src/lib/flights";
import { createTrain, listTrains } from "../src/lib/trains";
import { createIdea, createStay, listIdeas, listStays, updateIdea, updateStay } from "../src/lib/plan";
import { groupPlanChanges, listChanges, undoChange } from "../src/lib/changes";
import { addTripMember, createTrip, deleteTrip, removeTripMember } from "../src/lib/trips";
import { currentUser, runWithTrip } from "../src/lib/trip-context";
import { imageVisibleTo, saveImage } from "../src/lib/store";
import { addTripFile, claimDocumentForExtraction, getTripDocument, listTripDocuments, deleteTripDocument } from "../src/lib/trip-documents";
import { attachDocumentToCreatedTargets } from "../src/lib/document-attach";
import { GET as exportTrip } from "../src/app/api/export/route";
import { GET as image } from "../src/app/api/images/[id]/route";
import { openTestSession, readHeaders } from "./helpers";

const actor = {name:"Jarrod",via:"app" as const};
const leg = {fromPlace:"HND",toPlace:"CTS"};
const joel = "m-joel", sam = "m-sam", robby = "m-robby";
const rider = {memberId:joel,seat:"2A",car:"3"};
async function fixture(run:(id:string, as:<T>(id:string, task:()=>Promise<T>)=>Promise<T>)=>Promise<void>) {
  const owner = currentUser();
  const {id} = await createTrip(owner,{name:"Synthetic group"});
  try {
    for (const user of [joel,sam,robby]) await addTripMember(id,user);
    await runWithTrip({tripId:id,user:owner,role:"owner"},()=>run(id,(uid,task)=>
      runWithTrip({tripId:id,user:{id:uid,name:uid},role:"member"},task)));
  } finally { await deleteTrip(id,owner.id); }
}

it("shares a flight schedule but never copies a ticket to another passenger",()=>fixture(async(id,as)=>{
  const owner = currentUser().id;
  const {value:flight,changeId} = await createFlight({...leg,reservation:{
    confirmation:"PRIVATE-1",confirmationUrl:"https://example.org/secret",notes:"Private details",riders:[rider],
  }},actor);
  expect(flight.participantIds).toEqual([owner]);
  const first = flight.reservations![0];
  await as(joel,async()=>{
    const updated = await updateFlight(flight.id,{participantIds:null},actor);
    expect(updated?.value).toMatchObject({confirmation:"",canDelete:false,reservations:[{riders:[rider],canView:false}]});
    expect(JSON.stringify(updated)).not.toMatch(/PRIVATE|secret|Private details/);
    await expect(updateFlight(flight.id,{reservation:{...first,grantIds:[joel]}},actor)).rejects.toMatchObject({status:403});
    await expect(updateFlight(flight.id,{confirmation:"replace"},actor)).rejects.toMatchObject({status:403});
    await expect(deleteFlight(flight.id,actor)).rejects.toMatchObject({status:403});
    await expect(undoChange(changeId!,"Joel",true)).rejects.toMatchObject({status:403});
    await updateFlight(flight.id,{reservation:{confirmation:"SEPARATE",riders:[{memberId:joel}]}},actor);
  });
  const [saved] = await listFlights();
  expect(saved.reservations).toHaveLength(2);
  expect(saved.confirmation).toBe("PRIVATE-1");
  expect(JSON.stringify(saved)).not.toContain("SEPARATE");
  await expect(deleteFlight(flight.id,actor)).rejects.toMatchObject({status:403});
  await expect(updateFlight(flight.id,{participantIds:["not-a-member"]},actor)).rejects.toMatchObject({status:400});
  await expect(updateFlight(flight.id,{reservation:{...first,grantIds:["not-a-member"]}},actor)).rejects.toMatchObject({status:400});
  const cookie = await openTestSession("Sam");
  const copy = await exportTrip(new Request("http://local/api/export",{headers:readHeaders(cookie,id)}));
  expect(copy.status).toBe(200);
  const text = await copy.text();
  expect(text).toContain("HND");
  expect(text).not.toMatch(/PRIVATE|secret|SEPARATE|Private details/);
  expect(JSON.stringify(await listChanges({}))).not.toMatch(/PRIVATE|secret|SEPARATE|Private details/);
}));

it("enforces live grants on direct links, revocation, history, stale edits and rejoins",()=>fixture(async(id,as)=>{
  const file = await saveImage("application/pdf",Buffer.from("pass"),"pass.pdf");
  const doc = {id:file,name:"pass.pdf",mime:"application/pdf"};
  const cookie = await openTestSession("Joel");
  const download = async()=> (await image(new Request("http://local/api/images/"+file,{headers:readHeaders(cookie,id)}),
    {params:Promise.resolve({id:file})})).status;
  expect(await download()).toBe(404);
  const {value} = await createFlight({...leg,reservation:{riders:[rider],holderIds:[joel],grantIds:[sam],documents:[doc]}},actor);
  expect(await download()).toBe(200);
  expect(await imageVisibleTo(file,id,sam)).toBe(true);
  expect(await imageVisibleTo(file,id,robby)).toBe(false);
  await as(joel,async()=>{
    await expect(createIdea({category:"coffee",title:"Test",documents:[doc]},actor)).rejects.toMatchObject({status:400});
    await expect(createTrain({origin:"A",destination:"B",reservation:{riders:[],documents:[doc]}},actor)).rejects.toMatchObject({status:400});
  });
  const old = value.reservations![0];
  const revoked = await updateFlight(value.id,{reservation:{...old,holderIds:[]}},actor);
  expect(await download()).toBe(404);
  await expect(updateFlight(value.id,{reservation:old},actor)).rejects.toMatchObject({status:409});
  await undoChange(revoked!.changeId!,"Owner",true);
  expect(await download()).toBe(404);
  await removeTripMember(id,sam);
  await addTripMember(id,sam);
  expect(await imageVisibleTo(file,id,sam)).toBe(false);
  expect((await as(sam,listFlights))[0].reservations![0].canView).toBe(false);
}));

it("keeps a mixed original with its uploader, even when a passenger can view a reservation",()=>fixture(async(id,as)=>{
  const original = await addTripFile({bytes:Buffer.from("mixed"),name:"sensitive.pdf",mime:"application/pdf"});
  const {value} = await createTrain({origin:"Tokyo",destination:"Kyoto",reservation:{riders:[rider],grantIds:[joel],confirmation:"TRAIN"}},actor);
  const {value:food} = await createIdea({category:"food",title:"Soba"},actor);
  await attachDocumentToCreatedTargets(original.id,[
    {id:value.id,kind:"train",label:"Train",reservationId:value.reservations![0].id},
    {id:food.id,kind:"idea",label:"Food"},
  ],actor);
  const [mine] = await listTrains();
  expect(mine.reservations![0].originals?.[0].name).toBe("sensitive.pdf");
  expect(await imageVisibleTo(original.imageId!,id,joel)).toBe(false);
  await as(joel,async()=>{
    expect((await listTrains())[0].confirmation).toBe("TRAIN");
    expect(JSON.stringify([await listIdeas(null),await listTrains()])).not.toContain("sensitive.pdf");
    expect(await getTripDocument(original.id)).toBeNull();
    expect(await listTripDocuments()).toEqual([]);
    expect(await claimDocumentForExtraction(original.id,{force:true})).toBeNull();
    expect(await deleteTripDocument(original.id)).toBe(false);
    await updateIdea(food.id,{title:"Shared soba"},actor);
  });
  expect((await listIdeas(null))[0].title).toBe("Shared soba");
}));

it("keeps public rooms and transport editable without authorizing private fields",()=>fixture(async(_id,as)=>{
  const {value:stay} = await createStay({name:"Inn",reservation:{riders:[{memberId:joel,room:"2"}],notes:"door code"}},actor);
  const {value:drive} = await createIdea({category:"travel",title:"Drive",reservation:{riders:[],confirmation:"car code"}},actor);
  await as(sam,async()=>{
    expect((await listStays())[0].reservations![0].riders[0].room).toBe("2");
    await updateStay(stay.id,{participantIds:[sam],name:"Inn 2"},actor);
    await expect(updateIdea(drive.id,{category:"sites"},actor)).rejects.toMatchObject({status:400});
    expect(JSON.stringify([await listStays(),await listIdeas(null)])).not.toMatch(/door code|car code/);
  });
  expect((await listStays())[0]).toMatchObject({participantIds:[sam],notes:"door code",name:"Inn 2"});
}));

it("rolls back an appended ticket, grant, roster and image scope if any later group write fails",()=>fixture(async(id,as)=>{
  const {value} = await createFlight({...leg,reservation:{riders:[],confirmation:"ORIGINAL"}},actor);
  const first = value.reservations![0];
  const file = await saveImage("application/pdf",Buffer.from("private"),"confirm.pdf");
  const before = await listChanges({});
  await expect(groupPlanChanges(actor,"Test rollback",async()=>{
    await updateFlight(value.id,{participantIds:null,reservation:{...first,grantIds:[joel]}},actor);
    await updateFlight(value.id,{reservation:{riders:[rider],documents:[{id:file,name:"confirm.pdf",mime:"application/pdf"}]}},actor);
    expect((await listFlights())[0].reservations).toHaveLength(2);
    await updateFlight(value.id,{participantIds:["outsider"]},actor);
  })).rejects.toMatchObject({status:400});
  expect((await listFlights())[0]).toEqual(value);
  expect((await as(joel,listFlights))[0].reservations![0].canView).toBe(false);
  expect(await imageVisibleTo(file,id,joel)).toBe(false);
  expect(await listChanges({})).toEqual(before);
}));

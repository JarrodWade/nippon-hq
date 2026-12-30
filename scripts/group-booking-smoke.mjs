// Synthetic, fully intercepted client regression. Run with playwright-core on
// NODE_PATH, optional SHOTS directory, and --webkit for iPhone-sized WebKit.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { build } from "vite";

const { chromium, webkit } = createRequire(import.meta.url)("playwright-core");
const safari = process.argv.includes("--webkit");
const entry = resolve("scripts/group-fixture.jsx");
const sources = new Map([
  [entry, [
    'import { createRoot } from "react-dom/client";',
    'import { FlightsView } from "@/components/FlightsView";',
    'import { TrainsView } from "@/components/TrainsView";',
    'import { StaysView } from "@/components/StaysView";',
    'import { IdeaEditor } from "@/components/IdeaEditor";',
    'import "@/app/globals.css";',
    'const View = {flights:FlightsView, trains:TrainsView, stays:StaysView}[location.pathname.split("/")[3]];',
    'createRoot(document.getElementById("app")).render(View ? <View/> : <IdeaEditor cities={[]} state={location.pathname.endsWith("/coffee") ? {open:true,idea:window.trip.ideas[0]} : {open:true,create:true,cityId:null}} onClose={()=>{}}/>);',
  ].join("\n")],
  ["next/navigation", 'export const useParams=()=>({tripId:"test"}); export const useRouter=()=>({});'],
  ["next/link", 'export default "a";'],
  ["./TripProvider", [
    'import { useState, useEffect } from "react";',
    'export function useTrip(){ const [bootstrap,set]=useState(window.trip);',
    'useEffect(()=>{const update=()=>set(window.trip);window.addEventListener("changeTrip",update);return ()=>window.removeEventListener("changeTrip",update)},[]);',
    'return {bootstrap,requireMember:()=>true,refresh:()=>{},toastUndo:()=>{},upsertStayLocal:()=>{},upsertIdeaLocal:()=>{}}}',
  ].join("\n")],
]);
const bundle = await build({
  define: { "process.env.NODE_ENV": JSON.stringify("production") },
  configFile:false, envFile:false, logLevel:"error", resolve:{alias:{"@":resolve("src")}},
  plugins:[{name:"group-fixture",enforce:"pre",resolveId(id){return sources.has(id)?id:null},load(id){return sources.get(id)}}],
  build:{write:false,lib:{entry,formats:["iife"],name:"Fixture"}},
});
const { output } = Array.isArray(bundle) ? bundle[0] : bundle;
const css = output.find(file=>file.fileName.endsWith(".css")).source;
const js = output.find(file=>file.type==="chunk").code;
const browser = safari ? await webkit.launch() : await chromium.launch({channel:"chrome",args:["--disable-background-networking"]});
const members = ["Emi","Hana","Rin","Kai","Haruto Nakamura"].map(name=>({name,id:name.toLowerCase().split(" ")[0]}));
const privateBooking = {
  id:"one",bookerId:"hana",revision:"r1",riders:[{memberId:"hana",seat:"4A"}],
  canManage:false,canView:false,confirmation:"HIDDEN",confirmationUrl:"https://hidden.invalid",
  notes:"hidden note",documents:[{id:"doc",name:"hidden.pdf",mime:"application/pdf"}],
};
const mine = {id:"two",bookerId:"emi",revision:"r2",riders:[{memberId:"emi",seat:"4B"}],canManage:true,
  originals:[{id:"original",name:"mixed.pdf",mime:"application/pdf"}],
  canView:true,confirmation:"MINE22",notes:"Bring ID",holderIds:[],grantIds:["kai"],documents:[]};
const flight = {id:"service",airline:"NH",flightNumber:"61",fromPlace:"HND",toPlace:"CTS",
  departAt:"2032-04-04T10:30:00+09:00",arriveAt:"2032-04-04T12:00:00+09:00",
  travelers:"Emi, Hana",participantIds:["emi","hana"],confirmation:"HIDDEN",notes:"hidden note",
  reservations:[privateBooking,mine],canDelete:false};
const fixture = {trip:{id:"test",transportMode:"driving",destinationCountry:"JP",startDate:"2032-04-01",endDate:"2032-04-12"},
  cities:[],ideas:[{id:"coffee",category:"coffee",title:"Ueno",area:"",notes:"",mapUrl:"",cityId:null,
    documents:[{id:"original",name:"private-source.pdf",mime:"application/pdf",original:true},
      {id:"attached",name:"menu.pdf",mime:"application/pdf"}]}],me:members[0],members,flights:[flight],trains:[],stays:[]};

try {
  const page = await browser.newPage({isMobile:true,hasTouch:true,viewport:{width:320,height:640},reducedMotion:"reduce"});
  const writes = [], errors = [];
  let fail = false;
  page.setDefaultTimeout(5000);
  page.on("pageerror",err=>errors.push(err.message));
  await page.route("**/*", async route=>{
    const request = route.request();
    const {pathname} = new URL(request.url());
    if(request.isNavigationRequest())return route.fulfill({contentType:"text/html; charset=utf-8",
      body:'<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/style.css"><div id="app"></div><script>window.trip='+JSON.stringify(fixture)+'</script><script src="/app.js"></script>'});
    if(/^\/images\/icon-[a-z]+\.png$/.test(pathname))return route.fulfill({path:resolve("public"+pathname)});
    if(pathname==="/app.js")return route.fulfill({contentType:"text/javascript; charset=utf-8",body:js});
    if(pathname==="/style.css")return route.fulfill({contentType:"text/css",body:css});
    if(pathname==="/api/visit-japan")return route.fulfill({json:{hasEntryQr:false}});
    if(pathname==="/api/images")return route.fulfill({json:{id:"my-doc",name:"ticket.pdf",mime:"application/pdf"}});
    if(/^\/api\/(flights|stays|trains|ideas)/.test(pathname)){
      assert.equal(request.headers()["x-nippon-trip"],"test");
      const body=request.postDataJSON();
      writes.push({pathname,body});
      if(fail)return route.fulfill({status:409,json:{error:"Refresh this reservation"}});
      return route.fulfill({json:{changeId:1,idea:body,stay:body}});
    }
    return route.abort();
  });
  const goto = view=>page.goto("http://localhost/trips/test/"+view);
  const button = (name,root=page)=>root.getByRole("button",{name,exact:true});
  const tap = async (name,root=page)=>button(name,root).first().tap();
  const sheet=page.getByRole("dialog");
  const people = (label,name)=>button(name,sheet.getByRole("group",{name:label,exact:true}));
  const shot=async name=>{
    await page.evaluate(()=>Promise.all(document.getAnimations().filter(a=>a.effect?.getTiming().iterations===1).map(a=>a.finished.catch(()=>{}))));
    await page.waitForFunction(()=>document.fonts.status==="loaded");
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth &&
      [...document.querySelectorAll('[role=dialog]')].every(el=>el.scrollWidth<=el.clientWidth)));
    if(process.env.SHOTS)await page.screenshot({path:resolve(process.env.SHOTS,name+"-"+(safari?"webkit":"chrome")+".png")});
  };
  const save = async ()=>{
    await tap("Save",sheet);
    await sheet.waitFor({state:"hidden"});
    return writes.at(-1).body;
  };
  await goto("flights");
  await page.getByText("Hana · Seat 4A").first().waitFor();
  assert.equal(await page.getByText(/HIDDEN|hidden note|hidden.pdf/).count(),0);
  await shot("group-flights");
  await tap("Edit");
  assert.equal(await button("Delete",sheet).count(),0);
  assert.equal(await button("Edit reservation 1",sheet).count(),0);
  await people("Who’s flying","Rin").tap();
  const joined = await save();
  assert.deepEqual(joined,{participantIds:["emi","hana","rin"]});
  await tap("Edit");
  await tap("+ Add reservation",sheet);
  assert.equal(await sheet.getByLabel("Code",{exact:true}).inputValue(),"");
  await sheet.getByLabel("Code",{exact:true}).fill("NEW33");
  await sheet.getByLabel("Import Document").setInputFiles({name:"ticket.pdf",mimeType:"application/pdf",buffer:Buffer.from("%PDF-fixture")});
  await sheet.getByText("1 attached").waitFor();
  const second=await save();
  assert.deepEqual(Object.keys(second),["reservation"]);
  assert.equal(second.reservation.confirmation,"NEW33");
  assert.equal(second.reservation.id,undefined);
  assert.deepEqual(second.reservation.riders,[{memberId:"emi"}]);
  assert.equal(second.reservation.documents[0].id,"my-doc");
  assert(!JSON.stringify(second).match(/HIDDEN|hidden|MINE22|kai/));
  await tap("Edit");
  await tap("Edit reservation 2",sheet);
  assert.equal(await sheet.getByText("mixed.pdf").count(),0);
  await sheet.getByText(/Ticket access ·/).tap();
  await sheet.getByLabel("Ticket access for Kai").selectOption("");
  await sheet.getByLabel("Ticket access for Rin").selectOption("viewer");
  await sheet.getByLabel("Ticket access for Kai").scrollIntoViewIfNeeded();
  assert((await sheet.getByLabel("Ticket access for Kai").boundingBox()).height>=44);
  await shot("ticket-access");
  fail=true;
  await tap("Save",sheet);
  await sheet.getByText("Refresh this reservation").waitFor();
  assert.equal(await sheet.getByLabel("Code",{exact:true}).inputValue(),"MINE22");
  fail=false;
  const update = await save();
  assert.deepEqual(update.reservation.grantIds,["rin"]);
  assert.equal(update.reservation.revision,"r2");
  assert.equal(update.reservation.id,"two");
  assert(!JSON.stringify(update).includes("mixed.pdf"));
  await tap("Edit");
  await tap("Edit reservation 2",sheet);
  await page.evaluate(()=>{
    window.trip={...window.trip,flights:window.trip.flights.map(f=>({...f,reservations:f.reservations.slice(0,1)}))};
    window.dispatchEvent(new Event("changeTrip"));
  });
  await sheet.getByText(/This booking changed/).waitFor();
  assert.equal(await sheet.getByLabel("Code",{exact:true}).count(),0);
  await page.keyboard.press("Escape");
  await tap("Add flight");
  assert.equal(await people("Who’s flying","Emi").getAttribute("aria-pressed"),"true");
  assert.equal(await people("Who’s flying","Hana").getAttribute("aria-pressed"),"false");
  await page.fill("#flight-from-code","PHX");
  await page.fill("#flight-to-code","LAX");
  assert.deepEqual((await save()).participantIds,["emi"]);
  console.log("Separate flight reservations, schedule-only edits, private files, stale access, retry and revocation passed.");
  await goto("trains");
  await tap("Add train");
  assert.equal(await people("Who’s traveling","Everyone").getAttribute("aria-pressed"),"true");
  await people("Who’s traveling","Hana").tap();
  await people("Who’s traveling","Everyone").tap();
  assert.equal(await people("Who’s traveling","Hana").getAttribute("aria-pressed"),"true");
  await page.waitForFunction(()=>Array.from(document.querySelectorAll("button[aria-pressed]")).every(b=>getComputedStyle(b).opacity==="1"));
  await shot("train-travelers");
  await page.fill("#train-origin","Kyoto");
  await page.fill("#train-destination","Tokyo");
  await tap("+ Add reservation",sheet);
  await sheet.getByText("Cars & seats · Optional").tap();
  await sheet.getByLabel("Emi car").fill("7");
  await sheet.getByLabel("Emi seat").fill("8C");
  await sheet.getByLabel("Hana seat").fill("8D");
  await sheet.getByLabel("Kai seat").scrollIntoViewIfNeeded();
  await shot("group-seats");
  await sheet.getByText(/Ticket access ·/).tap();
  await sheet.getByLabel("Ticket access for Hana").selectOption("holder");
  const train = await save();
  assert.equal(train.participantIds,null);
  assert.equal(train.reservation.riders.length,5);
  assert.deepEqual(train.reservation.riders[0],{memberId:"emi",car:"7",seat:"8C"});
  assert.deepEqual(train.reservation.holderIds,["hana"]);
  assert.deepEqual(train.reservation.grantIds,[]);
  await page.setViewportSize({width:390,height:844});
  await goto("stays");
  await tap("Add hotel");
  await people("Who’s staying","Rin").tap();
  await page.fill("#stay-name","Sapporo Lodge");
  await tap("+ Add reservation",sheet);
  await sheet.getByText("Rooms · Optional").tap();
  await sheet.getByLabel("Hana room").fill("302");
  await sheet.getByLabel("Hana room").blur();
  await shot("group-rooms");
  const stay=await save();
  assert.equal(stay.participantIds.length,4);
  assert(!stay.participantIds.includes("rin"));
  assert.equal(stay.reservation.riders[1].room,"302");
  assert.equal(stay.reservation.holderIds,undefined);
  await goto("activity");
  await page.fill("#idea-title","Phoenix drive");
  await tap("Travel");
  await page.fill("#drive-origin","Phoenix");
  await page.fill("#drive-destination","Montgomery");
  await tap("Save",sheet);
  await page.waitForFunction(()=>!document.querySelector('button[type=submit]:disabled'));
  assert.equal(writes.at(-1).body.participantIds,null);
  assert.equal(writes.at(-1).body.category,"travel");
  await tap("Coffee");
  await page.fill("#idea-notes","Meet outside");
  await tap("Save",sheet);
  await page.waitForFunction(()=>!document.querySelector('button[type=submit]:disabled'));
  assert.equal(writes.at(-1).body.notes,"Meet outside");
  assert(!("participantIds" in writes.at(-1).body));
  await goto("coffee");
  assert.equal(await sheet.getByText("private-source.pdf").count(),0);
  await sheet.getByText("1 attached").waitFor();
  await page.fill("#idea-notes","Shared review");
  await Promise.all([page.waitForResponse(res=>res.url().endsWith("/api/ideas/coffee")),tap("Save",sheet)]);
  assert.deepEqual(writes.at(-1).body.documents.map(doc=>doc.id),["attached"]);
  assert(!JSON.stringify(writes.at(-1).body).includes("private-source"));
  assert.equal(writes.at(-1).body.notes,"Shared review");
  assert.deepEqual(errors,[]);
  console.log("Train seats, ticket holders, hotel rooms, driving and ordinary shared activity editing passed.");
}finally{await browser.close()}

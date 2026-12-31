// Synthetic only. NODE_PATH points to playwright-core. Pass --webkit for iOS-sized WebKit.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { build } from "vite";

const { chromium, webkit } = createRequire(import.meta.url)("playwright-core");
const safari = process.argv.includes("--webkit");
const entry = resolve("scripts/import-fixture.jsx");
const sources = new Map([
  [entry, `
    import { useState } from "react";
    import { createRoot } from "react-dom/client";
    import { ImportSheet } from "@/components/ImportSheet";
    import { StayEditor } from "@/components/StayEditor";
    import "@/app/globals.css";
    function Review() {
      const [docs, setDocs] = useState(window.docs);
      window.update = setDocs;
      if (location.hash === "#stay") return <StayEditor state={{open:true,mode:"edit",stay:window.trip.stays[0]}} onClose={()=>{}}/>;
      return <ImportSheet open cities={[]} waitingDocuments={docs} onClose={()=>{window.closedReview=true}}/>;
    }
    createRoot(document.getElementById("app")).render(<Review/>);
  `],
  ["./TripProvider", `
    const api = {bootstrap:window.trip, requireMember:()=>true, refresh:async()=>{}, poll:async()=>{},
      upsertStayLocal:()=>{}, showToast:()=>{}, toastUndo:()=>{}};
    export const useTrip = () => api;
  `],
  ["next/navigation", 'export const useParams=()=>({tripId:"test"});'],
]);
const bundle = await build({
  define: { "process.env.NODE_ENV": '"production"' },
  configFile: false, envFile: false, logLevel: "error", resolve: { alias: { "@": resolve("src") } },
  plugins: [{ name: "import-fixture", enforce: "pre", resolveId(id) { return sources.has(id) ? id : null; }, load(id) { return sources.get(id); } }],
  build: { write: false, lib: { entry, formats: ["iife"], name: "Fixture" } },
});
const { output } = Array.isArray(bundle) ? bundle[0] : bundle;
const css = output.find(f => f.fileName.endsWith(".css")).source;
const js = output.find(f => f.type === "chunk").code;
const people = ["Aki", "Mina", "Ren"].map(name => ({ id: name, name }));
const stay = { id: "demo", name: "Maple Inn", proposedStay: true, checkIn: "2032-08-31",
  checkOut: "2032-09-02", participantIds: null, reservations: [], mapUrl: "https://example.test/map" };
const trip = { me: people[0], members: people, trip: { name: "Rail trip" }, status: { llm: "live" },
  cities: [], flights: [], trains: [], ideas: [], stays: [] };
const rows = ["8/28-8/31", "8/31-9/2", "9/2-9/5", "9/5-9/7", "9/7-9/9", "9/9-9/13"].map((range, i) => ({
  title: ["Maple Inn", "River Hotel", "Sakura House", "Lake Inn", "Mountain Lodge", "Station Hotel"][i],
  city: ["Fukuoka", "Hiroshima", "Kyoto", "Kawaguchiko", "Hakone", "Tokyo"][i],
  kind: "idea", category: "sites", notes: range + " · Breakfast",
}));
const book = { id: "sheet", kind: "file", name: "Hotels.xlsx", mime: "", status: "waiting",
  extractionStatus: "ready", extractedItems: rows };
const progress = { total: 3, completed: 2, failed: 1, pending: 0 };
const option = { sectionKey: "c", title: "Rainy day museum", kind: "idea", category: "sites", notes: "", optionalPlan: true };
const plan = { ...book, id: "plan", name: "Japan 2032.docx", extractionStatus: "needs_attention",
  sectionProgress: progress, extractedItems: [option] };
const browser = safari ? await webkit.launch() : await chromium.launch({ channel: "chrome", args: ["--disable-background-networking"] });
try {
  const page = await browser.newPage({ isMobile: true, hasTouch: true, viewport: { width: 375, height: 812 } });
  const writes = [], errors = [];
  page.setDefaultTimeout(6000);
  page.on("pageerror", err => errors.push(err.message));
  await page.addInitScript(() => Object.defineProperty(navigator, "standalone", { value: true }));
  await page.route("**/*", async route => {
    const request = route.request();
    const { pathname } = new URL(request.url());
    if (request.isNavigationRequest()) return route.fulfill({ contentType: "text/html; charset=utf-8",
      body: '<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="/style.css"><div id="app"></div><script>window.trip=' +
        JSON.stringify({ ...trip, stays: pathname.endsWith("edit") ? [stay] : [] }) +
        ';window.docs=' + JSON.stringify(pathname.endsWith("folder") ? [book, plan] : []) + '</script><script src="/app.js"></script>' });
    if (/^\/images\/icon-[a-z]+\.png$/.test(pathname)) return route.fulfill({ path: resolve("public" + pathname) });
    if (pathname === "/app.js") return route.fulfill({ contentType: "text/javascript", body: js });
    if (pathname === "/style.css") return route.fulfill({ contentType: "text/css", body: css });
    if (pathname === "/api/import") return route.fulfill({ json: {
      documents: [{ ...book, id: "preview:synthetic:0", extractedItems: [] }], sectionProgress: progress, incomplete: true,
      items: [...rows.map(row => ({ ...row, kind: "hotel", proposedStay: true, yearRequired: true,
        yearHint: 2032, stayRange: row.notes.split(" ")[0] })), option],
    } });
    if (pathname.startsWith("/api/")) {
      assert.equal(request.headers()["x-nippon-trip"], "test");
      writes.push({ pathname, body: request.postDataJSON() });
      return route.fulfill({ json: { changeId: 1, stay } });
    }
    return route.abort();
  });
  const button = name => page.getByRole("button", { name, exact: true }).first();
  const shot = name => process.env.SHOTS && page.screenshot({ path: process.env.SHOTS + "/" + (safari ? "webkit" : "chrome") + "-" + name + ".png" });
  const top = async () => {
    await page.locator(".sheet-panel").evaluate(el => el.scrollTo({ top: 0, behavior: "instant" }));
    assert.ok(await page.locator(".sheet-panel").evaluate(el => el.scrollWidth <= el.clientWidth));
  };
  // Follow a seven-document import without making any real import requests.
  await page.goto("http://localhost/trips/test/folder");
  await button("Review 6 as hotels").waitFor();
  const showProgress = done => page.evaluate(({ done, book }) => {
    window.update(Array.from({length:7}, (_,i) => ({ ...book, id:"progress-"+i, name:"Booking "+(i+1)+".pdf",
      extractionStatus: i < done ? "ready" : "reading", extractionStartedAt: new Date().toISOString(),
      extractedItems:i < done ? [{title:"Gallery "+(i+1), kind:"idea", category:"sites", notes:""}] : [],
    })));
  }, { done, book });
  const meter = page.getByRole("progressbar", {name:"Document processing"});
  const atCount = async done => {
    await showProgress(done);
    await page.locator('[role="progressbar"][aria-valuenow="'+done+'"]').waitFor();
    assert.equal(await meter.getAttribute("aria-valuemax"),"7");
    await top();
  };
  await atCount(0);
  await atCount(3);
  await page.waitForFunction(() => {
    const track = document.querySelector(".import-track");
    const fill = document.querySelector(".import-fill");
    return Math.abs(fill.getBoundingClientRect().width / track.getBoundingClientRect().width - 3/7) < .001;
  });
  assert.equal(await meter.locator(".neko-hop").evaluate(el=>getComputedStyle(el).animationName),"neko-hop");
  await shot("running");
  await page.setViewportSize({ width:320, height:700 });
  await page.emulateMedia({ reducedMotion:"reduce" });
  await page.evaluate(()=>document.documentElement.dataset.theme="dark");
  await atCount(6);
  assert.equal(await meter.locator(".neko-hop").evaluate(el=>getComputedStyle(el).animationName),"none");
  await page.waitForTimeout(180);
  await shot("running-dark");
  await atCount(7);
  assert.equal(await meter.locator(".neko-hop").count(),0);
  await page.waitForFunction(() => document.querySelector(".import-fill").offsetWidth === document.querySelector(".import-track").offsetWidth);
  await page.waitForTimeout(180);
  await shot("processed");
  await page.evaluate(({book}) => window.update([{...book, extractionStatus:"reading", extractionStartedAt:"2020-01-01T00:00:00Z", extractedItems:[]}]),{book});
  await page.getByText("Reading interrupted", { exact:true }).waitFor();
  assert.equal(await meter.locator(".neko-hop").count(),0);
  await page.evaluate(({book}) => window.update([{...book, extractionStatus:"failed", extractedItems:[]}]),{book});
  await page.getByText("1 failed to read", {exact:true}).waitFor();
  assert.equal(writes.length,0);
  await page.emulateMedia({ reducedMotion:"no-preference" });
  await page.setViewportSize({ width:375, height:812 });
  await page.goto("http://localhost/trips/test/folder");
  await button("Review 6 as hotels").tap();
  assert.equal(await button("Apply year").isDisabled(), true); // A different waiting file cannot supply a year.
  await page.locator("#stay-year").fill("2032");
  await button("Apply 2032").tap();
  await page.getByText(/2032-08-31 → 2032-09-02/).waitFor();
  await top();
  await shot("hotels");
  await page.getByText("Edit type & details", { exact: true }).first().tap();
  const first = page.getByLabel("Name", { exact: true }).first();
  await first.fill("Maple Hotel");
  await page.locator('input[type=date]').first().fill("2032-08-29");
  await button("Change year").tap();
  await page.locator("#stay-year").fill("2033");
  await button("Apply 2033").tap();
  assert.equal(await page.locator('input[type=date]').first().inputValue(), "2032-08-29");
  await page.getByText(/2033-08-31 → 2033-09-02/).waitFor();
  await page.getByRole("checkbox", { name: /Maple Hotel/ }).check();
  await page.getByText("Edit type & details", { exact: true }).last().tap();
  await page.getByLabel("Name", { exact: true }).nth(1).fill("Art museum");
  await button("Retry unfinished sections").tap();
  await page.waitForFunction(() => !Array.from(document.querySelectorAll("button")).some(el => el.innerText === "Starting…"));
  assert.deepEqual(writes, [{ pathname: "/api/documents/plan/extract", body: { background: true } }]);
  await page.evaluate(({ book, plan, option }) => window.update([book, { ...plan, extractionStatus: "ready",
    sectionProgress: { total: 3, completed: 3, failed: 0, pending: 0 },
    extractedItems: [{ ...option, title: "Station park", sectionKey: "b" }, option] }]), { book, plan, option });
  await page.getByText("Station park").waitFor();
  assert.equal(await page.getByRole("checkbox", { name: /Art museum/ }).isChecked(), false);
  assert.equal(await page.getByRole("checkbox", { name: /Maple Hotel/ }).isChecked(), true);
  await button("Save selected (1)").tap();
  await page.waitForTimeout(150);
  const saved = writes.at(-1);
  assert.equal(saved.pathname, "/api/import/save");
  assert.deepEqual(saved.body.documentIds, ["sheet"]);
  assert.equal(saved.body.items[0].proposedStay, true);
  assert.equal(saved.body.items[0].notes, rows[0].notes);
  assert.equal(saved.body.items[0].checkIn, "2032-08-29");
  await page.setViewportSize({ width: 320, height: 660 });
  // A direct upload receives no per-file ticks, so don't invent a percentage.
  await page.goto("http://localhost/trips/test/manual");
  let finishPreview;
  const pendingPreview = new Promise(resolve => { finishPreview = resolve; });
  await page.route("**/api/import", async route => {
    await pendingPreview;
    return route.fallback();
  }, {times:1});
  await page.getByLabel("Booking or activity text").fill("Synthetic review");
  await button("Review").tap();
  await meter.waitFor();
  assert.equal(await meter.getAttribute("aria-valuenow"), null);
  await page.waitForTimeout(760);
  await shot("pending");
  finishPreview();
  await page.getByText("2 of 3 sections read · 1 failed").waitFor();
  await top();
  await shot("year");
  await button("Apply 2032").tap();
  assert.equal(await page.getByRole("checkbox", { checked: true }).count(), 0);
  await page.getByText("Edit type & details", { exact: true }).first().tap();
  assert.equal(await page.getByLabel("Stay status").count(), 0);
  await button("Review first").tap();
  await button("Save selected (6)").waitFor();
  await button("+ 1 optional").tap();
  await button("Save selected (7)").waitFor();
  await button("Summary ↓").tap();
  await page.locator("[role=status]").filter({hasText:/Trip and city dates stay unchanged/}).waitFor();
  assert.equal(await button("Approve all").count(), 0);
  assert.equal(await page.getByRole("checkbox", { name: /Set trip dates/ }).count(), 0);
  await page.waitForTimeout(300);
  await shot("summary");
  await button("Clear").tap();
  await button("Review first").tap();
  assert.equal(await page.getByRole("checkbox", { checked: true }).count(), 6);
  await top();
  await page.goto("http://localhost/trips/test/edit#stay");
  assert.equal(await page.getByLabel("Mark proposed stay as booked").count(), 0);
  await page.getByRole("button", { name: /Save/ }).last().tap();
  await page.waitForTimeout(150);
  assert.equal(writes.at(-1).pathname, "/api/stays/demo");
  assert.equal(writes.at(-1).body.proposedStay, undefined);
  await page.goto("http://localhost/trips/test/folder");
  await button("Review 6 as hotels").waitFor();
  const start = Date.now();
  await page.evaluate(({ plan, option }) => window.update([{ ...plan,
    sectionProgress: { total: 9, completed: 9, failed: 0, pending: 0 },
    extractedItems: [...Array.from({ length: 153 }, (_, i) => ({
      ...option, title: "Visit garden " + i, sectionKey: "day-" + Math.floor(i / 17), optionalPlan: false,
    })), option] }]), { plan, option });
  await page.getByText("Visit garden 152", { exact: true }).waitFor();
  await top();
  console.log("154 rows ready in", Date.now() - start, "ms (synthetic browser)");
  await button("Review first").tap();
  await button("Clear").waitFor();
  assert.equal(await page.getByRole("checkbox", { name: /Rainy day/ }).isChecked(), false);
  await button("Summary ↓").tap();
  await button("Save selected (153)").tap();
  await page.waitForTimeout(200);
  const batch = writes.at(-1);
  assert.equal(batch.pathname, "/api/import/save");
  assert.deepEqual(batch.body.documentIds, ["plan"]);
  assert.equal(batch.body.items.length, 153);
  assert.ok(batch.body.items.every(item => !item.optionalPlan && item.sourceDocumentId === "plan"));
  await page.goto("http://localhost/trips/test/folder");
  await button("Review 6 as hotels").waitFor();
  await page.evaluate(({ book, plan }) => {
    const hotel = {kind:"hotel", title:"Harbor Inn", city:"Port", checkIn:"2032-08-28", checkOut:"2032-08-31"};
    window.update([{...book,extractedItems:[{...hotel,proposedStay:true,notes:"Rooms: 2"}]},
      {...plan,sectionProgress:undefined,extractedItems:[
        {...hotel,proposedStay:false,sectionKey:"archive-overview",checkInTime:"15:00",notes:"Rooms: 3"},
        {kind:"flight",title:"AB 89",fromPlace:"AAA",toPlace:"BBB",sectionKey:"archive-flights",
          departAt:"2032-08-26T23:45:00",arriveAt:"2032-08-28T05:30:00",notes:""},
        {kind:"train",title:"Coastal Express",trainName:"Coastal Express",fromPlace:"Port",toPlace:"Bay",
          departAt:"2032-08-29T08:00:00",arriveAt:"2032-08-29T09:00:00",notes:"3 passengers · Check travelers",sectionKey:"archive-trains"}
      ]}]);
  }, {book,plan});
  const copy = page.getByRole("checkbox",{name:/Harbor Inn/i}).first();
  const booking = page.getByRole("checkbox",{name:/Harbor Inn/i}).last();
  await button("Review first").tap();
  assert.equal(await booking.isChecked(),true);
  assert.equal(await copy.isChecked(),false);
  await copy.check();
  await button("Clear approvals").waitFor();
  assert.equal(await booking.isChecked(),false);
  await booking.check();
  assert.equal(await copy.isChecked(),false);
  assert.equal(await booking.isChecked(),true);
  await page.getByText("3 passengers · Check travelers").waitFor();

  assert.equal(await page.getByRole("checkbox",{name:/AB 89/}).isChecked(),true);
  await top();
  await shot("archive");
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("http://localhost/trips/test/folder");
  await button("Review 6 as hotels").waitFor();
  await page.evaluate(({ book, plan, rows }) => {
    const dates = ["08-28","08-31","09-02","09-05","09-07","09-09","09-13"];
    const hotels = rows.map(({title,city},i) => ({ title,city,kind:"hotel",notes:"",proposedStay:true,
      checkIn:"2032-"+dates[i],checkOut:"2032-"+dates[i+1] }));
    const legs = ["08-26","08-28","09-13","09-13"].map((date,i) => ({
      kind:"flight",title:"Test air "+i,sectionKey:"archive-flights",notes:"",
      fromPlace:["AAA","BBB","CCC","DDD"][i],toPlace:["BBB","CCC","DDD","AAA"][i],
      departAt:"2032-"+date+(i%2?"T15:00:00":"T08:00:00"),arriveAt:"2032-"+(i?date:"08-28")+(i%2?"T18:00:00":"T11:00:00"),
    }));
    const trains = [5,3].map((n,i) => ({ kind:"train", title:"Local "+i,trainName:"Local",fromPlace:"Bay",toPlace:"Port",
      sectionKey:"archive-trains",notes:n+" passengers · Check travelers",
      departAt:"2032-09-0"+(i+1)+"T09:00:00",arriveAt:"2032-09-0"+(i+1)+"T11:00:00" }));
    const meals = [4,6].map(n=>({ kind:"idea",title:"Cafe "+n,category:"food",notes:"",sectionKey:"dining",checkIn:"2032-09-0"+n }));
    window.update([{...book,extractedItems:hotels},{...plan,sectionProgress:undefined,extractionStatus:"ready",
      extractedItems:[...hotels.map((h,i)=>({...h,proposedStay:i!==2&&i!==5,sectionKey:"archive-overview"})),...legs,...trains,...meals]}]);
  }, {book,plan,rows});
  await button("Save recommended (14)").waitFor();
  await top();
  await page.waitForTimeout(350);
  await shot("before");
  await button("Review first").tap();
  await button("Save selected (14)").waitFor();
  await button("Clear approvals").waitFor();
  assert.equal(await page.getByRole("checkbox",{name:/Local 0/}).isChecked(),true);
  const meal = page.getByRole("checkbox",{name:/Cafe 4/});
  await meal.uncheck();
  await page.getByRole("checkbox",{name:/Add Fukuoka/}).uncheck();

  await button("Review first").tap();
  await button("Save selected (13)").waitFor();
  assert.equal(await meal.isChecked(),false);
  assert.equal(await page.getByRole("checkbox",{name:/Set trip dates/}).isChecked(),true);
  assert.equal(await page.getByRole("checkbox",{name:/Add Fukuoka/}).isChecked(),false);
  await meal.check();
  await page.getByRole("checkbox",{name:/Add Fukuoka/}).check();
  await top();
  await shot("selection");
  await button("Summary ↓").tap();
  await page.waitForTimeout(350);
  await shot("changes");
  await button("Save selected (14)").scrollIntoViewIfNeeded();
  await shot("save");
  const before = writes.length;
  await button("Save selected (14)").evaluate(el=>{el.click();el.click()});
  await page.waitForTimeout(200);
  assert.equal(writes.length,before+1);
  const payload = writes.at(-1).body;
  assert.equal(payload.items.length,14);
  assert.ok(payload.items.filter(i=>["hotel","train"].includes(i.kind)).every(i=>i.participantIds===null && !i.reservation));
  assert.equal(payload.items.filter(i=>i.kind==="hotel" && i.sourceDocumentId==="plan").length,2);
  assert.equal(new Set(payload.items.filter(i=>i.kind==="hotel").map(i=>i.title)).size,6);
  assert.equal(payload.approved.length,7);
  assert.ok(payload.approved.includes("trip"));
  for (const leg of payload.items.filter(i=>i.kind==="flight")) {
    assert.deepEqual(leg.participantIds,["Aki"]);
    assert.equal(leg.reservation,undefined);
  }
  // Mixed sources: the final email is stronger than a schedule or a PDF.
  await page.goto("http://localhost/trips/test/folder");
  await button("Review 6 as hotels").waitFor();
  await page.evaluate(({ book }) => {
    const hotel = {kind:"hotel",title:"Test Inn",city:"Bay",notes:"",checkIn:"2032-03-09",checkOut:"2032-03-12",proposedStay:true};
    const flight = {kind:"flight",title:"Demo 42",flightNumber:"AB42",notes:"",departAt:"2032-03-08T20:00:00",
      arriveAt:"2032-03-09T10:00:00",fromPlace:"AAA",toPlace:"BBB",travelers:"Mina"};
    const train = {kind:"train",title:"Fast 16",trainName:"Fast",trainNumber:"16",fromPlace:"Bay",toPlace:"Hills",
      departAt:"2032-03-23T10:00:00",arriveAt:"2032-03-23T12:15:00",notes:""};
    window.update([
      {...book,id:"pdf",name:"Lodging.pdf",extractedItems:[hotel]},
      {...book,id:"word",name:"Archive.docx",extractedItems:[
        {...hotel,sectionKey:"archive-overview"},flight,train,
        {...flight,title:"Unnamed",travelers:null,flightNumber:"BC11",fromPlace:"CCC",toPlace:"DDD",departAt:"2032-03-23T19:00:00",arriveAt:"2032-03-23T23:00:00"},
        {...flight,title:"Unmatched name",travelers:"Other person",departAt:"2032-03-12T19:00:00",arriveAt:"2032-03-12T23:00:00"},
        {...flight,title:"Incomplete",departAt:"2032-03-29T13:00:00",arriveAt:null},
      ]},
      {...book,id:"email",kind:"email",name:"Receipts",extractedItems:[
        {...hotel,proposedStay:false,confirmation:"INN"}, {...flight,confirmation:"AIR"}, {...train,confirmation:"RAIL"}]},
      {...book,id:"old",name:"Original itinerary.docx",extractedItems:[{...train,title:"Outdated service",departAt:"2032-03-29T08:00:00",arriveAt:"2032-03-29T11:00:00"}]}
    ]);
  }, {book});
  await button("Save recommended (5)").waitFor();
  assert.equal(await page.getByRole("checkbox",{name:/Unmatched name/}).isDisabled(),false);
  assert.equal(await page.getByRole("checkbox",{name:/Outdated service/}).isChecked(),false);
  await page.waitForTimeout(300);
  await shot("mixed");
  await button("Save recommended (5)").tap();
  await page.waitForTimeout(160);
  const mixed = writes.at(-1).body.items;
  assert.equal(mixed.length,5);
  assert.equal(mixed.filter(i=>i.sourceDocumentId==="email").length,3);
  assert.equal(mixed.some(i=>i.confirmation==="AIR"),false);
  assert.deepEqual(mixed.find(i=>i.title==="Unmatched name").participantIds,["Aki"]);
  assert.deepEqual(mixed.find(i=>i.title==="Unnamed").participantIds,["Aki"]);
  // A waiting inbox can hold more than the manual upload limit. One tap sends
  // only the in-window rows, retaining a bad leg even on a mixed email.
  await page.goto("http://localhost/trips/test/folder");
  await button("Review 6 as hotels").waitFor();
  await page.evaluate(({book})=>{
    Object.assign(window.trip.trip,{startDate:"2032-03-09",endDate:"2032-03-23"});
    const flight={kind:"flight",title:"My flight",fromPlace:"AAA",toPlace:"BBB",notes:"",confirmation:"OWN",
      departAt:"2032-03-08T20:00:00",arriveAt:"2032-03-09T10:00:00"};
    const old={...flight,title:"Wrong year",departAt:"2031-03-08T20:00:00",arriveAt:"2031-03-09T10:00:00"};
    window.update(Array.from({length:10},(_,i)=>({...book,kind:"email",name:"Receipt",id:"msg"+i,
      extractedItems:i===0?[flight,old]:[{kind:"idea",title:"Museum "+i,category:"sites",notes:"",checkIn:"2032-03-12"}]})));
  },{book});
  await button("Save recommended (10)").waitFor();
  await top();
  await page.waitForTimeout(350);
  await shot("quick");
  const countBefore=writes.length;
  await button("Save recommended (10)").evaluate(el=>{el.click();el.click()});
  await page.waitForTimeout(160);
  assert.equal(writes.length,countBefore+1);
  const inbox=writes.at(-1).body;
  assert.equal(inbox.documentIds.length,10);
  assert.equal(inbox.items.length,10);
  assert.equal(inbox.items[0].confirmation,"OWN");
  assert.deepEqual(inbox.items[0].participantIds,["Aki"]);
  assert.deepEqual(inbox.keepWaiting[0].indexes,[1]);
  assert.ok(inbox.approved.includes("trip"));
  // An unsaved preview keeps uncertain rows locally and never attaches originals by default.
  await page.goto("http://localhost/trips/test/manual");
  await page.getByLabel("Booking or activity text").fill("Synthetic review");
  await button("Review").tap();
  await button("Apply 2032").tap();
  await button("Save recommended (6)").tap();
  await page.getByText(/other plans were saved/).waitFor();
  assert.equal(await page.getByRole("checkbox",{name:/Maple Inn/}).count(),0);
  assert.equal(await page.getByRole("checkbox",{name:/Rainy day/}).count(),1);
  const quick=writes.at(-1).body;
  assert.equal(quick.items.length,6);
  assert.deepEqual(quick.shareOriginals,[]);
  assert.deepEqual(quick.approved,[]);
  // Both date inference and a manual override reach the real review payload.
  await page.goto("http://localhost/trips/test/folder");
  await button("Review 6 as hotels").waitFor();
  await page.evaluate(({book,stay}) => {
    const hotel = { kind:"hotel", title:"First Inn", proposedStay:true, notes:"", checkIn:"2032-08-28", checkOut:null };
    window.update([{...book, id:"lodging", name:"Stops.docx", extractedItems:[
      hotel, {...hotel, title:"Next Inn", checkIn:stay.checkIn, checkOut:stay.checkOut},
      {...hotel, title:"Last Inn", checkIn:"2032-09-02", checkOut:"2032-09-04"},
    ]}]);
  }, {book, stay});
  await page.getByText("Checkout inferred from check-in at Next Inn.").waitFor();
  await page.getByText("Edit type & details", {exact:true}).first().tap();
  await page.getByLabel("Check-in", {exact:true}).first().fill("2032-08-27");
  const checkbox = page.getByRole("checkbox", {name:/First Inn/});
  await checkbox.check();
  await checkbox.uncheck();
  await checkbox.check();
  const checkout = page.getByLabel("Checkout", {exact:true}).first();
  assert.equal(await checkout.inputValue(),"2032-08-31");
  await page.getByLabel("Name", {exact:true}).first().fill("Revised Inn");
  await page.getByText("Checkout inferred from check-in at Next Inn.").waitFor();
  await checkout.fill("2032-08-30");
  assert.equal(await page.getByText(/Checkout inferred from/).count(),0);
  await button("Save recommended (3)").tap();
  await page.waitForTimeout(200);
  assert.equal(writes.at(-1).body.items[0].checkOut,"2032-08-30");
  // Correct an uncertain visit, then remove and restore its checkout evidence.
  await page.goto("http://localhost/trips/test/folder");
  await button("Review 6 as hotels").waitFor();
  const source = { id: "hakone", startedAt: "2025-03-01T12:00:00.000Z", count: 4 };
  await page.evaluate(({ book, source, option }) => window.update([{
    ...book, id: source.id, name: "March itinerary.docx", extractionStartedAt: source.startedAt,
    extractedItems: [
      { kind: "idea", category: "sites", title: "Hakone Suisen", city: "Hakone", checkIn: "2025-03-16", checkOut: "2026-12-30",
        notes: "Check original: is this a visit or a stay? Edit the type if needed." },
      { kind: "hotel", title: "Osaka Inn", city: "Osaka", checkIn: "2025-03-17", checkOut: "2025-03-19", notes: "" },
      { kind: "idea", category: "sites", title: "Garden walk", checkIn: "2025-03-18", notes: "" },
      option,
    ],
  }]), { book, source, option });
  const hakone = page.locator("[data-review-row]").filter({ hasText: "Hakone Suisen" });
  await hakone.getByText("Edit type & details", { exact: true }).tap();
  await hakone.getByRole("combobox", { name: "Type", exact: true }).selectOption("hotel");
  const inferred = hakone.getByText("Checkout inferred from check-in at Osaka Inn.");
  const hakoneCheckout = hakone.getByLabel("Checkout", { exact: true });
  await inferred.waitFor();
  await hakone.getByText(/1 night$/).waitFor();
  assert.equal(await hakone.getByLabel("Check-in", { exact: true }).inputValue(), "2025-03-16");
  assert.equal(await hakoneCheckout.inputValue(), "2025-03-17");
  await button("Save recommended (3)").waitFor();
  await shot("hakone");
  const beforeIgnore = writes.length;
  await button("Ignore Osaka Inn").tap();
  await button("Save recommended (1)").waitFor();
  assert.equal(await inferred.count(), 0);
  assert.equal(await hakoneCheckout.inputValue(), "");
  await button("Undo ignore Osaka Inn").tap();
  await inferred.waitFor();
  assert.equal(await hakoneCheckout.inputValue(), "2025-03-17");
  await button("Save recommended (3)").waitFor();
  await button("Ignore Garden walk").tap();
  await button("Undo ignore Garden walk").waitFor();
  await button("Save recommended (2)").waitFor();
  assert.equal(writes.length, beforeIgnore);
  await shot("ignored");
  await Promise.all([page.waitForResponse("**/api/import/save"), button("Save recommended (2)").tap()]);
  assert.equal(writes.length, beforeIgnore + 1);
  const corrected = writes.at(-1).body;
  assert.deepEqual(corrected.items.map(item => [item.title, item.kind, item.checkIn, item.checkOut]), [
    ["Hakone Suisen", "hotel", "2025-03-16", "2025-03-17"],
    ["Osaka Inn", "hotel", "2025-03-17", "2025-03-19"],
  ]);
  assert.deepEqual(corrected.ignoredRows, [{ ...source, indexes: [2] }]);
  assert.deepEqual(corrected.keepWaiting, [{ ...source, indexes: [3] }]);

  await page.goto("http://localhost/trips/test/folder");
  await button("Review 6 as hotels").waitFor();
  await page.evaluate(book => window.update([{ ...book, id: "ignored-only", name: "Noise.docx",
    extractedItems: [{ kind: "idea", category: "sites", title: "Parking sign", notes: "" }] }]), book);
  await button("Ignore Parking sign").tap();
  await button("Undo ignore Parking sign").waitFor();
  await Promise.all([page.waitForResponse("**/api/import/save"), button("Save ignored choices").tap()]);
  const skipped = writes.at(-1).body;
  assert.deepEqual(skipped.ignoredRows, [{ id: "ignored-only", startedAt: null, count: 1, indexes: [0] }]);
  assert.deepEqual(skipped.items, []);
  assert.deepEqual(skipped.approved, []);
  assert.deepEqual(errors, []);
  console.log("PASS", safari ? "WebKit" : "Chrome", "375px folder, year changes, preserved edits, partial retry, scoped save, 320px bulk selection, approvals, overlapping stays");
} finally {
  await browser.close();
}

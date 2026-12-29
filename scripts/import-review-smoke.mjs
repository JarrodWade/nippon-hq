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
  await page.goto("http://localhost/trips/test/manual");
  await page.getByLabel("Booking or activity text").fill("Synthetic review");
  await button("Review").tap();
  await page.getByText("2 of 3 sections read · 1 failed").waitFor();
  await top();
  await shot("year");
  await button("Apply 2032").tap();
  assert.equal(await page.getByRole("checkbox", { checked: true }).count(), 0);
  await page.getByText("Edit type & details", { exact: true }).first().tap();
  await page.getByLabel("Stay status").first().selectOption("confirmed");
  await page.getByText("Confirmed stay", { exact: true }).waitFor();
  await top();
  await page.goto("http://localhost/trips/test/edit#stay");
  await page.getByLabel("Mark proposed stay as booked").check();
  await page.getByRole("button", { name: /Save/ }).last().tap();
  await page.waitForTimeout(150);
  assert.equal(writes.at(-1).pathname, "/api/stays/demo");
  assert.equal(writes.at(-1).body.proposedStay, false);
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
  await button("Select 153 plans").tap();
  await button("Clear 153 plans").waitFor();
  assert.equal(await page.getByRole("checkbox", { name: /Rainy day/ }).isChecked(), false);
  await button("Review & save ↓").tap();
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
  const copy = page.getByRole("checkbox",{name:/PROPOSED STAY.*Harbor Inn/i});
  const booking = page.getByRole("checkbox",{name:/CONFIRMED STAY.*Harbor Inn/i});
  await copy.check();
  await booking.check();
  assert.equal(await copy.isChecked(),false);
  assert.equal(await booking.isChecked(),true);
  await page.getByText("3 passengers · Check travelers").waitFor();
  await page.getByText(/unselected flight on 2032-08-26/).waitFor();
  assert.equal(await page.getByRole("checkbox",{name:/AB 89/}).isDisabled(),true);
  await top();
  await shot("archive");
  assert.deepEqual(errors, []);
  console.log("PASS", safari ? "WebKit" : "Chrome", "375px folder, year changes, preserved edits, partial retry, scoped save, 320px preview, mark booked");
} finally {
  await browser.close();
}

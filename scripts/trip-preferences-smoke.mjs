// From the repo root with playwright-core on NODE_PATH. Optional --webkit and SHOTS.
// Requests are intercepted in the browser. No account, server or API credentials.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { build } from "vite";
import sharp from "sharp";

const { chromium, webkit } = createRequire(import.meta.url)("playwright-core");
const safari = process.argv.includes("--webkit");
const trip = { id: "sample", name: "Kyoto in spring", startDate: "2032-04-01", endDate: "2032-04-12", windowNote: "" };
const me = { id: "emi", name: "Emi", hasPhoto: false };
const entry = resolve("scripts/synthetic-preferences-entry.jsx");
const sources = new Map([
  [entry, `
    import { createRoot } from "react-dom/client";
    import { IdeaEditor } from "@/components/IdeaEditor";
    import { TripView } from "@/components/TripView";
    import { FlightsView } from "@/components/FlightsView";
    import { TrainsView } from "@/components/TrainsView";
    import { StaysView } from "@/components/StaysView";
    import { TripListView } from "@/components/TripListView";
    import { TripShell } from "@/components/TripShell";
    import { SafeAreaInsets } from "@/components/SafeAreaInsets";
    import { ProfileView } from "@/components/ProfileView";
    import { Fixture } from "./TripProvider";
    import "@/app/globals.css";
    const View = {flights:FlightsView, trains:TrainsView, stays:StaysView}[location.pathname.split("/")[3]] ?? TripView;
    createRoot(document.getElementById("app")).render(<><SafeAreaInsets/>{location.pathname === "/" ? <TripListView/> : location.pathname === "/profile"
      ? <ProfileView /> : <Fixture><TripShell>{location.search !== "?drive" && <View />}{location.search === "?drive" &&
        <IdeaEditor state={{open:true, create:true, cityId:null, date:"2032-04-01"}} cities={[]} onClose={()=>{}}/>}</TripShell></Fixture>}</>);
  `],
  ["next/navigation", `
    export const useParams = () => ({tripId:"sample"});
    export const useSearchParams = () => new URLSearchParams(location.search);
    export const usePathname = () => location.pathname;
    export const useRouter = () => ({ back: () => history.back() });
  `],
  ["next/link", 'export default "a";'],
  ["./TripProvider", `
    import { createContext, createElement, useContext, useState } from "react";
    const context = createContext(null);
    export const useTrip = () => useContext(context);
    const us = location.search === "?us";
    const cities = (us ? ["Phoenix", "Montgomery"] : ["Kyoto", "Osaka"]).map((name,i) => ({
      id: "c"+i, name, region:"", notes:"", timeZone:us ? (i ? "America/Chicago" : "America/Phoenix") : "Asia/Tokyo",
      latitude:us ? 33 : 35, longitude:us ? -112 : 135, countryCode:us ? "US" : "JP",
      startDate:i ? "2032-04-02" : "2032-04-01", endDate:i ? "2032-04-12" : "2032-04-02",
    }));
    const bootstrap = { trip: ${JSON.stringify(trip)}, me: ${JSON.stringify(me)}, members: ["Emi","Hana","Rin","Kai"].map(name => ({ id:name.toLowerCase(), name })), cities: location.search === "?empty" ? [] : cities,
      weather:{enabled:location.search !== "?hidden", unit: location.search === "?fahrenheit" ? "f" : "c"},
      flights: [], trains: [], stays: [], ideas: [], pendingMail: [] };
    if (location.search.startsWith("?party")) {
      if (location.search.includes("hana")) bootstrap.me = bootstrap.members[1];
      if (location.search.includes("kai")) bootstrap.me = bootstrap.members[3];
      bootstrap.weather.enabled = false;
      bootstrap.members.reverse();
      const leg = (id, travelers, flightNumber, fromPlace, toPlace, departAt) => ({
        id, travelers, flightNumber, fromPlace, toPlace, departAt, airline:"NH", arriveAt:departAt && departAt.slice(0,10)+"T14:00",
        confirmation:"", confirmationUrl:null, documents:[], notes:"",
      });
      bootstrap.flights = [
        leg("both","Emi, Hana","61","HND","CTS","2032-04-03T10:00"),
        leg("first","KATO/EMIMS","12","LAX","HND","2032-04-01T08:00"),
        leg("other","Hana","22","SEA","HND","2032-04-01T07:00"),
        leg("separate","Rin","61","HND","CTS","2032-04-03T10:00"),
        leg("group","","80","CTS","HND","2032-04-11T09:30"),
        leg("legacy","OLD/TICKET","90","HND","KIX",null),
      ];
    }
    if (location.search.includes("transit")) {
      bootstrap.trains = [{id:"rail", origin:"Ueno", destination:"Tokyo", trainName:"Local", trainNumber:"42",
        date:"2032-04-02", departTime:"10:00", arriveTime:"10:15", arriveDate:null, seat:"", car:"", travelers:"",
        documents:[], confirmation:"", confirmationUrl:null, notes:""}];
    }
    if (location.search.startsWith("?ropeway")) {
      if (location.search.includes("transit")) bootstrap.walletIdeaIds = ["old"];
      bootstrap.trip.name = "Northern Japan";
      bootstrap.weather.enabled = false;
      bootstrap.cities = ["Tokyo","Sapporo","Tokyo"].map((name,i) => ({
        ...cities[0], name, id:"city"+i, startDate:null, endDate:null,
      }));
      bootstrap.stays = ["Asakusa Inn", "Sapporo Snow Lodge", "Ueno Garden Hotel"].map((name,i) => ({
        id:"stay"+i, cityId:"city"+i, name, documents:[], notes:"",
        checkIn:["2032-04-01","2032-04-03","2032-04-06"][i],
        checkOut:["2032-04-03","2032-04-06","2032-04-08"][i],
      }));
      bootstrap.ideas = [{id:"ropeway", title:"Mt Moiwa Ropeway", category:"sites", area:"", notes:"", cityId:null,
        documents:[], scheduledDate:null, startTime:null, sortOrder:1},
        {id:"old", title:"Old plan", category:"sites", area:"", notes:"", cityId:null,
        documents:[], scheduledDate:"2032-04-02", startTime:null, sortOrder:2}];
    }
    export function Fixture({children}) {
      const [historyOpen,setHistoryOpen] = useState(false);
      const [namePickerOpen,setNamePickerOpen] = useState(false);
      const [tripMenuOpen,setTripMenuOpen] = useState(false);
      const [tripEditorOpen,setTripEditorOpen] = useState(false);
      const [showTransit,setVisible] = useState(false);
      const [stops,setStops] = useState(bootstrap.cities);
      return createElement(context.Provider, {
        value: {historyOpen,setHistoryOpen,namePickerOpen,setNamePickerOpen, upsertCityLocal:c=>setStops(rows=>[...rows.filter(r=>r.id!==c.id),c]), removeCityLocal:id=>setStops(rows=>rows.filter(r=>r.id!==id)), bootstrap: {...bootstrap, transit:{enabled:false, estimates:{}, showTransit}, cities:stops, documents: [], status:{llm:"demo"}, estimates: [], trip: {...bootstrap.trip, name: location.search === "?us" ? "Phoenix to Montgomery" : bootstrap.trip.name, destinationCountry: location.search === "?us" ? "US" : "JP", transportMode: location.search === "?drive" ? "driving" : "transit"}},
          setTransitLocal: (id, visible) => setVisible(visible), showToast: message => window.lastToast = message,
          requireMember: () => true, upsertIdeaLocal: () => {}, toastUndo: () => {}, refresh: () => {}, setTripLocal: () => {},
          expenses: [], tripMenuOpen, setTripMenuOpen, tripEditorOpen, setTripEditorOpen}
      }, children);
    }
  `],
]);
const bundle = await build({
  define: { "process.env.NODE_ENV": JSON.stringify("production") },
  configFile: false, envFile: false, logLevel: "error", resolve: { alias: { "@": resolve("src") } },
  plugins: [{
    name: "preferences-fixtures", enforce: "pre",
    resolveId(id) { return sources.has(id) ? id : null; },
    load(id) { return sources.get(id); },
  }],
  build: { write: false, lib: { entry, formats: ["iife"], name: "Fixture" } },
});
const { output } = Array.isArray(bundle) ? bundle[0] : bundle;
const js = output.find(file => file.type === "chunk").code;
const css = output.find(file => file.fileName.endsWith(".css")).source;
const html = '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/fixture.css"><body><div id="app"></div><script src="/fixture.js"></script></body>';
const browser = safari ? await webkit.launch() : await chromium.launch({ channel: "chrome", args: ["--disable-background-networking"] });
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, colorScheme:"dark" });
  page.setDefaultTimeout(5000);
  const issues = [];
  const writes = [];
  const visibility = [];
  let rejectTransit = false;
  const batches = [];
  const lookups = [];
  let showWeather = true;
  const today = "2032-03-31";
  function forecast(cityId) {
    return {
      cityId, city: cityId || "Current location", timeZone:page.url().endsWith("?us") ? "America/Phoenix" : "Asia/Tokyo",
      fetchedAt:"2032-03-31T09:00:00Z", isStale:false, current:{tempC:18, weatherCode:1},
      days: Array.from({length:7},(_,i)=>({date:i?"2032-04-0"+i:today,
        weatherCode:i===1?61:0,highC:21+i,lowC:6+i,precipitationChance:i===1?80:5})),
      typical:{monthLabel:"April",highC:18,lowC:10,fromYear:2022,toYear:2031},
    };
  }
  const old = { fact: "Breakfast before 8 am", id: "old", saidBy: "Hana", canRemove: false };
  let memory = [old];
  let inviteId = null, friends = [], requests = [], incoming = [];
  // Public artwork stands in for uploaded pictures in the synthetic UI.
  const thumbnail = async path => "data:image/webp;base64," +
    (await sharp(path).resize(80,80).webp().toBuffer()).toString("base64");
  const aki = {id:"selection",name:"Aki",avatar:await thumbnail("public/images/signin-japan-panorama.jpg")};
  let friendPhoto = aki.avatar;
  let originalPhotoRequests = 0;
  page.on("pageerror", e => { console.error(e.message); issues.push(e.message); });
  await page.route("**/*", async route => {
    const request = route.request();
    const { pathname } = new URL(request.url());
    if (pathname === "/fixture.js") return route.fulfill({ contentType: "text/javascript; charset=utf-8", body: js });
    if (pathname === "/fixture.css") return route.fulfill({ contentType: "text/css; charset=utf-8", body: css });
    if (["/field-guide.html", "/field-guide.js", "/guide-reader.js", "/reader-theme.js"].includes(pathname)) return route.fulfill({
      contentType: (pathname.endsWith(".js") ? "text/javascript" : "text/html") + "; charset=utf-8", body: readFileSync("public" + pathname),
    });
    if (/^\/images\/[\w.-]+\.(?:png|webp|jpg)$/.test(pathname) && existsSync("public" + pathname)) {
      return route.fulfill({ path: resolve("public" + pathname) });
    }
    if (pathname === "/" || /^\/trips\/sample(?:\/(?:flights|trains|stays|chat|expenses))?$/.test(pathname) || pathname === "/profile") return route.fulfill({ contentType: "text/html; charset=utf-8", body: html });
    if (pathname === "/api/tickets") {
      if (new URL(request.url()).searchParams.has("id")) return route.fulfill({path:resolve("public/icons/icon-192.png")});
      return route.fulfill({json:{tickets:[{id:"pass",ideaId:"old",name:"Museum entry",mime:"image/png"}]}});
    }
    if (pathname === "/api/transit/visibility") {
      assert.equal(request.method(), "PUT");
      assert.equal(request.headers()["x-nippon-trip"], "sample");
      const data = request.postDataJSON();
      visibility.push(data.showTransit);
      return route.fulfill(rejectTransit ? { status: 503, json: { error: "Offline" } } : { json: data });
    }
    if (pathname.startsWith("/api/flights/")) {
      assert.equal(request.method(),"PATCH");
      assert.equal(request.headers()["x-nippon-trip"],"sample");
      writes.push({path:pathname, ...request.postDataJSON()});
      return route.fulfill({json:{changeId:42}});
    }
    if (pathname === "/api/ideas/ropeway" || pathname === "/api/ideas/old") {
      assert.equal(request.method(), "PATCH");
      assert.equal(request.headers()["x-nippon-trip"], "sample");
      writes.push(request.postDataJSON());
      return route.fulfill({json:{idea:{id:pathname.split("/").at(-1)}, changeId:42}});
    }
    if (pathname === "/api/trip" || pathname === "/api/ideas") {
      writes.push(request.postDataJSON());
      return route.fulfill({json:{trip, idea:{title:"Drive"}}});
    }
    if (pathname === "/api/trips/sample") return route.fulfill({ json: { members:[{...me,role:"owner"}],role:"owner" } });
    if (pathname === "/api/trips/sample/invites") return route.fulfill({ json: { invites:[] } });
    if (pathname.startsWith("/api/profile-photos/") || pathname.startsWith("/avatars/")) originalPhotoRequests++;
    if (pathname === "/api/friends") {
      if (request.method() === "GET") return route.fulfill({json:{
        friends:friends.map(name=>({name, id:"pair-"+name, inviteId:name==="Aki" ? inviteId : null,
          avatar:name==="Aki" ? friendPhoto : null})),requests,invitations:incoming,
      }});
      const {action,id,name} = request.postDataJSON();
      if (action === "search") return route.fulfill({json:{matches:name === "Aki" ? [aki] : []}});
      if (action === "requestFriend") {
        assert.equal(id,aki.id);
        requests = [{...aki,id:"pending",outgoing:true}];
      }
      if (action === "acceptFriend") friends = ["Aki"];
      if (["cancelFriend","acceptFriend","declineFriend"].includes(action)) requests = [];
      if (action === "invite") inviteId = "sent";
      if (action === "cancel") inviteId = null;
      if (action === "accept" || action === "decline") incoming = incoming.filter(item=>item.id !== id);
      if (action === "remove") friends = [];
      return route.fulfill({json:action === "accept" ? {tripId:"sample"} : {ok:true}});
    }
    if (pathname === "/api/reminders") {
      assert.equal(request.postDataJSON().action,"status");
      return route.fulfill({json:{publicKey:page.url().endsWith("panel=reminders") ? "fixture" : null,enabled:false}});
    }
    if (pathname === "/api/geocode") return route.fulfill({json:{results:[
      {name:"Tucson",region:"Arizona",countryCode:"US",latitude:32,longitude:-111,timeZone:"America/Phoenix"},
    ]}});
    if (pathname.startsWith("/api/cities")) {
      assert.equal(request.headers()["x-nippon-trip"],trip.id);
      return route.fulfill({json:request.method() === "DELETE" ? {ok:true} : {city:{id:pathname.split("/")[3] ?? "new", ...request.postDataJSON()}}});
    }
    if (pathname === "/api/changes") return route.fulfill({json:{changes:[],nextBefore:null}});
    if (pathname === "/api/trips") return route.fulfill({ json: { trips: page.url() === "http://localhost/" ? [] : [trip], me } });
    if (pathname === "/api/weather") {
      assert.equal(request.headers()["x-nippon-trip"],trip.id);
      const stops = request.postDataJSON();
      batches.push(stops);
      return route.fulfill({json:{cities:stops.map(({id}) => forecast(id))}});
    }
    if (pathname === "/api/weather/here") {
      lookups.push(request.postDataJSON());
      return route.fulfill({json:{here:forecast(null)}});
    }
    if (pathname === "/api/profile" && request.method() === "POST") {
      const data = request.postDataJSON();
      assert.equal(data.action,"journeyWeather");
      showWeather = data.journeyWeather;
      return route.fulfill({json:{profile:{...me, journeyWeather:showWeather}}});
    }
    if (pathname === "/api/profile") return route.fulfill({ json: {
      profile: {...me, journeyWeather: showWeather}, emails: [], trips: [trip], pendingMail: [], usage: { used: 7, limit: 80 },
    } });
    if (pathname === "/api/messages/memory") {
      assert.equal(request.headers()["x-nippon-trip"], trip.id);
      if (request.method() === "POST") {
        const data = request.postDataJSON();
        writes.push(data);
        memory = data.action === "share" ? [old, { fact: data.fact, id: "new", saidBy: me.name, canRemove: true }] : [old];
      }
      return route.fulfill({ json: { memory } });
    }
    return route.abort();
  });
  async function capture(name) {
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    if (process.env.SHOTS) await page.screenshot({ path: resolve(process.env.SHOTS, `${name}-${safari ? "webkit" : "chrome"}.png`) });
  }
  await page.goto("http://localhost/trips/sample?ropeway&transit");
  const transit = page.getByRole("switch", { name: "Transit" });
  await transit.waitFor();
  for (const width of [320, 360, 375, 390, 430, 520, 768]) {
    await page.setViewportSize({ width, height: 844 });
    const tools = await page.locator(".journey-tools .journey-action").evaluateAll(items =>
      items.map(el => el.getBoundingClientRect().toJSON()));
    const peek = await page.getByRole("button", { name:"Play Kabuki greeting" }).boundingBox();
    assert.equal(tools.length, 6);
    assert.equal(await page.getByRole("link", {name:"Wallet", exact:true}).getAttribute("href"), "/trips/sample/wallet");
    assert(tools.every(r => r.width >= 44 && r.height >= 44 && r.top === tools[0].top && (r.right <= peek.x || r.bottom <= peek.y)), JSON.stringify({width, tools, peek}));
    if ([320,390,768].includes(width)) await capture("transit-" + width);
  }
  await page.setViewportSize({width:390, height:844});
  const transfers = page.locator(".journey-suggestion");
  const stops = page.locator(".journey-stop");
  const stopCount = await stops.count();
  assert(stopCount > 2);
  const pin = page.getByRole("link", { name:"Open Old plan in Google Maps" });
  await pin.waitFor({state:"attached"});
  await page.getByRole("button", { name: "View tickets", exact: true }).click();
  await page.getByRole("dialog", { name: "Museum entry" }).waitFor();
  await page.getByRole("button", { name: "Close preview" }).click();
  assert.equal(await transit.isChecked(), false);
  assert.equal(await transfers.count(), 0);
  for (const visible of [true, false]) {
    await transit.tap();
    await page.locator(".transit-switch:enabled").waitFor();
    assert.equal(await transit.isChecked(), visible);
    assert.equal((await transfers.count()) > 0, visible);
    assert.equal(await stops.count(), stopCount);
    assert.equal(await page.getByText(/Train · Local 42/).count(), 1);
    assert.equal(await pin.count(), 1);
    if (visible) {
      assert.equal(await transfers.getByText("Plan", {exact:true}).count(), 0);
      const leaveBy = transfers.getByRole("button", { name: /^Leave by/ }).first();
      await leaveBy.waitFor();
      await capture("transit-on");
      await leaveBy.tap();
      await transfers.getByLabel("Travel (min)").waitFor();
      await transfers.getByRole("button", { name: /^Close/ }).tap();
    }
  }
  rejectTransit = true;
  await transit.tap();
  await page.waitForFunction(() => window.lastToast?.includes("Couldn’t save"));
  assert.equal(await transit.isChecked(), false);
  assert.equal(await transfers.count(), 0);
  assert.deepEqual(visibility, [true, false, true]);
  rejectTransit = false;
  console.log("Transit toggle, retained bookings and pins, mobile controls and failed save rollback passed.");
  await page.goto("http://localhost/trips/sample");
  await page.getByRole("button", { name: "Trip menu for Kyoto in spring" }).click();
  await page.getByRole("menuitem", { name: "Trip Settings" }).click();
  await page.getByRole("button", { name: "Trip Preferences" }).click();
  await page.getByText("Shared by Hana").waitFor();
  assert.equal(await page.getByRole("button", { name: /Remove preference/ }).count(), 0);
  assert.equal(await page.getByText(/Grok usage/i).count(), 0);
  const fact = "Quiet hotels near a station";
  await page.getByRole("textbox", { name: "New trip preference" }).fill(fact);
  await page.getByRole("button", { name: "Details", exact: true }).click();
  await page.getByRole("button", { name: "Trip Preferences" }).click();
  assert.deepEqual(writes, []);
  await page.getByRole("button", { name: "Share with everyone on this trip" }).click();
  await page.getByText("Shared by Emi").waitFor();
  await page.getByText("Shared preferences · 2").waitFor();
  await capture("trip-preferences");
  await page.getByRole("button", { name: "Remove preference " + fact }).click();
  await page.getByText("Shared by Emi").waitFor({ state: "detached" });
  assert.deepEqual(writes, [{ action: "share", fact }, { action: "remove", id: "new" }]);
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await page.getByRole("link", { name: "My profile" }).click();
  await page.getByText("7 of 80 requests").waitFor();
  assert.equal(await page.getByText("Trip Preferences").count(), 0);
  assert.equal(await page.getByText("Shared by Hana").count(), 0);
  await capture("profile-usage");
  await page.goto("http://localhost/trips/sample");
  await page.getByRole("button", { name: "Trip menu for Kyoto in spring" }).click();
  await page.getByRole("menuitem", { name: "Trip Settings" }).click();
  await page.selectOption("#trip-country", "US");
  assert.equal(await page.inputValue("#trip-mode"), "driving");
  assert.equal(await page.inputValue("#trip-currency"), "USD");
  await capture("usa");
  await page.selectOption("#trip-mode", "walking");
  await Promise.all([
    page.waitForResponse(r => new URL(r.url()).pathname === "/api/trip"),
    page.getByRole("button", { name: "Save", exact: true }).click(),
  ]);
  assert.equal(writes.at(-1).transportMode, "walking");
  await page.goto("http://localhost/trips/sample?drive");
  await page.fill("#idea-title", "Drive");
  await page.getByRole("button", { name: "Travel", exact: true }).click();
  await page.fill("#drive-origin", "Phoenix, AZ");
  await page.fill("#drive-destination", "Montgomery, AL");
  await capture("drive");
  await Promise.all([
    page.waitForResponse(r => new URL(r.url()).pathname === "/api/ideas"),
    page.getByRole("button", { name: "Save", exact: true }).click(),
  ]);
  const params = new URL(writes.at(-1).mapUrl).searchParams;
  assert.equal(params.get("travelmode"), "driving");
  assert.equal(params.get("origin"), "Phoenix, AZ");
  assert.equal(params.get("destination"), "Montgomery, AL");
  console.log("US trip settings and drive workflow passed.");
  await page.clock.setFixedTime(new Date("2032-03-31T09:05:00Z"));
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "geolocation", {value: {getCurrentPosition(ok) {
      window.locationReads = (window.locationReads ?? 0) + 1;
      ok({coords:{latitude:35.0153,longitude:135.8234}});
    }}});
    Object.defineProperty(navigator, "standalone", { value: true });
    if (location.search === "?panel=reminders") {
      Object.defineProperty(window, "Notification", {value:{permission:"denied"}});
      Object.defineProperty(window, "PushManager", {value:{}});
      Object.defineProperty(navigator.serviceWorker, "getRegistration", {value:async()=>undefined});
      Object.defineProperty(navigator.serviceWorker, "ready", {value:Promise.resolve({})});
    }
    // The offline smoke script exercises a real worker. Keep this fixture fully intercepted.
    Object.defineProperty(navigator.serviceWorker, "register", { value: async () => ({}) });
  });
  await page.setViewportSize({ width: 375, height: 667 });
  await page.goto("http://localhost/");
  await page.getByText("No trips yet").waitFor();
  await page.getByRole("link", {name:/Field Guide/}).click();
  await page.getByText("Create your first trip").waitFor();
  await capture("first-guide");
  await page.getByRole("link", {name:/Back/}).click();
  await page.getByText("No trips yet").waitFor();
  const shortcuts = page.getByRole("navigation", { name: "Bookings" });
  const weatherButton = page.getByRole("button", { name: "Weather", exact:true });
  const labels = ["Flights", "Trains", "Stays"];
  async function checkShortcuts() {
    await shortcuts.waitFor();
    await weatherButton.waitFor();
    assert.equal(await page.getByRole("button",{name:"Trip tools"}).count(),0);
    assert.deepEqual(await shortcuts.getByRole("link").allTextContents(), labels);
    const rect = await shortcuts.boundingBox();
    assert.equal(rect.height, 44);
    for (const name of labels) {
      const link = shortcuts.getByRole("link", { name });
      assert.equal(await link.getAttribute("href"), "/trips/sample/" + name.toLowerCase());
      const box = await link.boundingBox();
      assert(box.width >= 44 && box.height >= 44 && box.y === rect.y);
    }
    const dates = await page.locator("#date-strip").boundingBox();
    assert.equal(dates.y - rect.y, 52);
  }
  const firstWeather = page.locator("#day-2032-04-01").getByRole("button",{name:/Weather for/});
  const sheet = page.getByRole("dialog");
  for (const suffix of ["", "?us"]) {
    const before = batches.length;
    await page.goto("http://localhost/trips/sample" + suffix);
    await weatherButton.waitFor();
    assert.equal(await page.getByRole("link", {name:/Entry QR/}).count(), suffix ? 0 : 1);
    await checkShortcuts();
    await firstWeather.getByText("22°/7°").waitFor();
    assert((await firstWeather.boundingBox()).height >= 44);
    assert.equal(batches.length,before+1);
    await capture(suffix ? "us-journey" : "jp-journey");
    await firstWeather.tap();
    await sheet.getByText("80%").waitFor();
    await page.waitForTimeout(350);
    await capture(suffix ? "us-weather" : "jp-weather");
    assert.equal(await page.evaluate(() => window.locationReads ?? 0),0);
    await sheet.getByRole("button",{name:"Show Fahrenheit"}).tap();
    await sheet.getByText("72°/45°").waitFor();
    await sheet.getByRole("button",{name:"Show Celsius"}).tap();
    await sheet.getByLabel("Weather city").selectOption("c1");
    assert.equal(batches.length,before+1);
    await sheet.getByRole("button",{name:"Close",exact:true}).tap();
    await page.locator("#day-2032-04-09").getByRole("button",{name:/historical average/}).tap();
    await sheet.getByText(/Historical highs/).waitFor();
    await page.waitForTimeout(350);
    await capture(suffix ? "us-average" : "jp-average");
    await sheet.getByRole("button",{name:"Close",exact:true}).tap();
    await page.evaluate(() => window.scrollTo({top:0,behavior:"instant"}));
    await weatherButton.tap();
    await sheet.getByLabel("Weather city").waitFor();
    const close = sheet.getByRole("button",{name:"Close",exact:true});
    await close.tap();
    await page.getByRole("button",{name:/Settings, edit dates/}).tap();
    await page.fill("#trip-name","Draft name");
    const preference = page.getByRole("textbox",{name:"New trip preference"});
    await sheet.getByRole("button",{name:"Trip Preferences"}).tap();
    await preference.fill("Test preference");
    await sheet.getByRole("button",{name:"Cities",exact:true}).tap();
    const city = suffix ? "Montgomery" : "Osaka";
    await sheet.getByRole("button",{name:new RegExp(city)}).tap();
    await sheet.getByText(suffix ? "America/Chicago" : "Asia/Tokyo").waitFor();
    await capture(suffix ? "us-cities" : "jp-cities");
    await sheet.getByRole("button",{name:"Edit "+city}).tap();
    await page.fill("#city-notes","City note");
    await page.getByRole("dialog",{name:"Edit city"}).getByRole("button",{name:"Save",exact:true}).tap();
    await sheet.getByText("City note").waitFor();
    await sheet.getByRole("button",{name:"+ City"}).tap();
    await page.fill("#city-name","New stop");
    const dismiss = page.getByRole("dialog",{name:"Add a city"}).getByRole("button",{name:"Close",exact:true});
    page.once("dialog",d=>d.dismiss());
    await dismiss.tap();
    assert.equal(await page.inputValue("#city-name"),"New stop");
    page.once("dialog",d=>d.accept());
    await dismiss.tap();
    if (suffix) {
      await sheet.getByRole("button",{name:"+ City"}).tap();
      await page.fill("#city-name","Tucs");
      await page.getByRole("button",{name:/Tucson/}).tap();
      await page.getByRole("button",{name:"Add city",exact:true}).tap();
      await sheet.getByText(/Arizona · America\/Phoenix/).waitFor();
      await sheet.getByRole("button",{name:"Edit Tucson"}).tap();
      const remove = page.getByRole("button",{name:"Delete",exact:true});
      await remove.tap();
      await page.getByText(/Remove Tucson/).waitFor();
      await remove.tap();
      await page.getByRole("dialog",{name:"Edit city"}).waitFor({state:"detached"});
      assert.equal(await sheet.getByText(/Tucson/).count(),0);
    }
    await sheet.getByRole("button",{name:"Trip Preferences"}).tap();
    assert.equal(await preference.inputValue(),"Test preference");
    await sheet.getByRole("button",{name:"Details",exact:true}).tap();
    assert.equal(await page.inputValue("#trip-name"),"Draft name");
    page.once("dialog",d=>d.accept());
    await close.tap();
    await page.getByRole("button", {name:/Trip menu for/}).click();
    await page.getByRole("menuitem", {name:"Field Guide"}).click();
    await page.getByRole("searchbox").fill("forward");
    await page.getByText("Forward a booking email").click();
    await capture("forward-guide");
    await page.getByRole("link", {name:/Forwarding Emails/}).click();
    await page.waitForFunction(() => document.activeElement.id === "forwarding");
    const rect = await page.locator("#forwarding").boundingBox();
    assert(rect.y >= 60 && rect.y < 200);
    await page.getByRole("button",{ name:"Back",exact:true }).click();
    await page.getByRole("searchbox").waitFor();
  }
  await page.goto("http://localhost/trips/sample");
  for (const name of labels) {
    await shortcuts.getByRole("link", { name }).tap();
    await page.getByRole("heading", { name, exact: true }).waitFor();
    await page.goBack();
    await shortcuts.waitFor();
  }
  for (const [width, height] of [[320, 640], [390, 844], [1280, 820]]) {
    await page.setViewportSize({ width, height });
    await checkShortcuts();
    await capture("journey-" + width);
    if (width === 390) {
      await page.evaluate(() => { document.documentElement.dataset.theme = "light"; });
      await capture("journey-light");
      await page.evaluate(() => { document.documentElement.dataset.theme = "dark"; });
    }
    await page.evaluate(() => window.scrollTo(0, 510));
    await page.waitForFunction(() => {
      const dates = document.querySelector("#date-strip");
      return document.querySelector('nav[aria-label="Bookings"]').getBoundingClientRect().bottom < 0 &&
        Math.abs(dates.getBoundingClientRect().top - parseFloat(getComputedStyle(dates).top)) < 1;
    });
    await page.evaluate(() => window.scrollTo({top:0, behavior:"instant"}));
  }
  await page.setViewportSize({ width: 375, height: 667 });
  await page.goto("http://localhost/trips/sample/flights");
  await page.getByText(/No flights yet/).waitFor();
  assert.equal(await page.getByText("No named flights").count(),4);
  for (const who of ["emi","hana","kai"]) {
    await page.goto("http://localhost/trips/sample?party&"+who);
    await page.locator("#day-2032-04-11").getByText(/Flight · /).waitFor();
    const firstDay = page.locator("#day-2032-04-01");
    const sharedDay = page.locator("#day-2032-04-03");
    assert.equal(await firstDay.getByText(/Flight · /).count(),who === "kai" ? 0 : 1);
    assert.equal(await sharedDay.getByText(/Flight · /).count(),who === "kai" ? 0 : 1);
    assert.equal(await page.getByText(/Review incomplete bookings/).count(),0);
    assert.equal((await firstDay.innerText()).includes("LAX"),who === "emi");
    assert.equal((await firstDay.innerText()).includes("SEA"),who === "hana");
    if (who === "emi") {
      await capture("personal-journey");
      await transit.tap();
      await page.locator(".transit-switch:enabled").waitFor();
      assert.equal(await transit.isChecked(), true);
      assert.equal(await firstDay.getByText(/Flight · /).count(), 1);
      assert.equal(await sharedDay.getByText(/Flight · /).count(), 1);
    }
  }
  await page.goto("http://localhost/trips/sample/flights?party");
  const traveler = name => page.getByRole("button",{name});
  const emi = traveler(/Emi.*you.*2 flights/);
  const hana = traveler(/Hana.*2 flights/);
  const group = traveler(/Everyone.*1 flight/);
  const review = traveler(/Check travelers.*1 flight/);
  await emi.waitFor();
  assert.match(await page.locator("main h2").first().innerText(),/Emi/);
  assert.equal(await emi.getAttribute("aria-expanded"),"true");
  assert.equal(await hana.getAttribute("aria-expanded"),"false");
  assert.deepEqual(await page.getByText(/^NH [0-9]+$/).allTextContents(),["NH 12","NH 61"]);
  await page.getByRole("heading",{name:/Kai.*No named flights/}).waitFor();
  await page.getByText("Shared · Hana, Emi").waitFor();
  await page.setViewportSize({width:390,height:844});
  await capture("flights");
  await emi.tap();
  await capture("flight-groups");
  await page.setViewportSize({width:320,height:640});
  await capture("flight-list");
  for (const button of [emi,hana,group,review]) assert((await button.boundingBox()).height >= 44);
  await hana.focus();
  await page.keyboard.press("Enter");
  await page.getByText("NH 22").waitFor();
  await emi.tap();
  assert.equal(await page.getByText("Shared · Hana, Emi").count(),2);
  await emi.tap();
  await page.getByRole("button",{name:"Edit",exact:true}).last().tap();
  await page.getByRole("heading",{name:"Edit flight"}).waitFor();
  await sheet.locator('button[aria-pressed=true]').nth(1).waitFor();
  assert.equal(await sheet.locator('button[aria-pressed=true]').count(),2);
  await sheet.getByRole("button",{name:/Add reservation/}).tap();
  await sheet.getByLabel("Notes",{exact:true}).fill("Private ticket");
  const saveFlight = async () => {
    await sheet.getByRole("button",{name:"Save",exact:true}).tap();
    await sheet.waitFor({state:"hidden"});
  };
  await saveFlight();
  assert.equal(writes.at(-1).path,"/api/flights/both");
  assert.equal(writes.at(-1).reservation.notes,"Private ticket");
  assert(!("notes" in writes.at(-1)));
  assert(!("travelers" in writes.at(-1)));
  await hana.tap();
  await group.tap();
  await page.getByText(/apply to everyone/).waitFor();
  await group.tap();
  await review.tap();
  await page.getByText("OLD/TICKET").waitFor();
  await page.getByRole("button",{name:"Edit",exact:true}).tap();
  await sheet.getByText(/Ticket names/).waitFor();
  await page.fill("#flight-number","91");
  await saveFlight();
  assert.equal(writes.at(-1).path,"/api/flights/legacy");
  assert(!("travelers" in writes.at(-1)));
  await page.getByRole("button",{name:"Edit",exact:true}).tap();
  await sheet.getByRole("button",{name:/Kai/}).tap();
  await saveFlight();
  assert.deepEqual(writes.at(-1).participantIds,["kai"]);
  assert(!("reservation" in writes.at(-1)));
  console.log("Traveler disclosures, connections, shared editing, empty and legacy flights passed.");
  await page.setViewportSize({width:375,height:667});
  await page.goto("http://localhost/field-guide.html#trip=sample&topic=bookings");
  const guide = page.locator("details[open]");
  await guide.getByRole("link", { name: "Flights" }).waitFor();
  for (const name of labels) {
    assert.equal(await guide.getByRole("link", { name }).getAttribute("href"), "/trips/sample/" + name.toLowerCase());
  }
  await capture("bookings-guide");
  await guide.getByRole("link", { name: "Stays" }).tap();
  await page.getByRole("heading", { name: "Stays", exact: true }).waitFor();
  console.log("Booking links, Weather, Cities, drafts and sticky dates passed at phone and desktop widths.");
  await page.goto("http://localhost/trips/sample?panel=import");
  await page.getByRole("heading", {name:"Add documents"}).waitFor();
  for (const [panel, name] of [["settings","Trip Settings"],["cities","Trip Settings"],["reminders","Trip Settings"],["weather","Weather"],["members","Trip members"],["add","Add"],["history","History"]]) {
    await page.goto("http://localhost/trips/sample?panel=" + panel);
    await page.getByRole("heading", {name,exact:true}).waitFor();
    if (panel === "cities") await sheet.getByRole("button",{name:"+ City"}).waitFor();
    if (panel === "reminders") {
      await sheet.getByText(/Allow notifications for Nippon HQ/).waitFor();
      assert(await sheet.getByRole("button",{name:"Turn on for this trip"}).isDisabled());
      await page.waitForTimeout(350);
      await capture("reminders");
      await sheet.getByText(/Departure reminders/).tap();
      await sheet.getByText(/Allow notifications for Nippon HQ/).waitFor({state:"hidden"});
    }
  }
  console.log("First-time, Japan and US Field Guide links, forwarding and import destinations passed.");
  await page.goto("http://localhost/profile");
  const toggle = page.getByRole("switch",{name:"Show weather in Journey"});
  await toggle.tap();
  await page.waitForSelector('[role=switch][aria-checked=false]');
  await page.reload();
  await page.waitForSelector('[role=switch][aria-checked=false]');
  assert.equal(await toggle.getAttribute("aria-checked"),"false");
  await toggle.scrollIntoViewIfNeeded();
  await capture("weather-profile");
  const motionHint = page.getByText(/Reduced motion is active/);
  await page.emulateMedia({reducedMotion:"no-preference"});
  await motionHint.waitFor({state:"hidden"});
  const daruma = page.getByRole("button", { name: /Daruma wish charm/ });
  const wish = () => daruma.locator(".daruma-body").evaluate(el => getComputedStyle(el).animationName);
  const painted = () => daruma.locator('.daruma-pupil[opacity="1"]').count();
  assert.equal(await painted(), 1);
  assert.equal(await wish(), "none");
  await daruma.click();
  assert.equal(await painted(), 2);
  assert.equal(await wish(), "daruma-tap");
  await page.emulateMedia({reducedMotion:"reduce"});
  await motionHint.waitFor();
  await daruma.click();
  assert.equal(await painted(), 0);
  assert.equal(await wish(), "none");
  await daruma.click();
  assert.equal(await painted(), 1);
  assert.equal(await wish(), "none");
  await motionHint.scrollIntoViewIfNeeded();
  await capture("motion-profile");
  await page.emulateMedia({reducedMotion:"no-preference"});
  await motionHint.waitFor({state:"hidden"});
  const before = batches.length;
  await page.goto("http://localhost/trips/sample?hidden");
  await checkShortcuts();
  assert.equal(await page.getByRole("button",{name:/Weather for/}).count(),0);
  assert.equal(batches.length,before);
  await weatherButton.tap();
  await sheet.getByText("80%").waitFor();
  assert.equal(batches.length,before+1);
  await capture("weather-off");
  await page.goto("http://localhost/trips/sample?empty");
  await firstWeather.tap();
  await sheet.getByText(/Add a city in Settings/).waitFor();
  assert.equal(batches.length,before+1);
  assert.deepEqual(lookups,[]);
  await sheet.getByRole("button",{name:"Use my location for weather"}).tap();
  await sheet.getByText("80%").waitFor();
  assert.deepEqual(lookups,[{latitude:35.02,longitude:135.82}]);
  await page.goto("http://localhost/trips/sample?fahrenheit");
  await firstWeather.getByText("72°/45°").waitFor();
  console.log("Weather batch, local forecast, city switch, profile, units, averages and opt-in location passed.");
  await page.goto("http://localhost/profile");
  const appearance = page.getByRole("group",{name:"Appearance theme"});
  const mode = name => appearance.getByRole("button",{name,exact:true});
  await mode("Light").waitFor();
  assert.equal(await mode("Light").getAttribute("aria-pressed"),"true");
  assert.equal(await page.evaluate(()=>localStorage.getItem("nippon-hq:theme")),null);
  for (const choice of ["Dark","Light"]) {
    await mode(choice).tap();
    await page.reload();
    await page.waitForFunction(expected=>document.documentElement.dataset.theme===expected, choice.toLowerCase());
    assert.equal(await mode(choice).getAttribute("aria-pressed"),"true");
  }
  console.log("Light default on dark OS and explicit dark/light choices after reload passed.");
  await page.setViewportSize({width:320,height:568});
  await page.goto("http://localhost/profile?section=friends");
  const tap = name => page.getByRole("button",{name,exact:true}).tap();
  assert.equal(await page.getByText("Create friend code").count(),0);
  await page.locator("#friend-name").fill("Aki");
  await tap("Search");
  await page.getByRole("button",{name:"Add friend Aki"}).waitFor();
  await capture("friend-search");
  await page.evaluate(() => window.dispatchEvent(new Event("offline")));
  await page.getByRole("button",{name:"Add friend Aki"}).waitFor({state:"detached"});
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await tap("Search");
  await tap("Add friend Aki");
  await page.getByText("Request sent",{exact:true}).waitFor();
  assert.deepEqual(friends,[]);
  await capture("outgoing");
  await tap("Cancel request to Aki");
  await page.getByText("Request sent",{exact:true}).waitFor({state:"detached"});
  requests = [{...aki,id:"received",outgoing:false}];
  await page.goto("http://localhost/");
  await page.getByText("No trips yet").waitFor();
  await page.getByText("Aki would like to be friends.").waitFor();
  await capture("friend-inbox-320");
  await tap("Decline");
  await page.getByRole("region",{name:"Friend request"}).waitFor({state:"detached"});
  assert.deepEqual(friends,[]);
  requests = [{...aki,id:"received2",outgoing:false}];
  await page.setViewportSize({width:390,height:844});
  await page.reload();
  await page.getByText("Aki would like to be friends.").waitFor();
  await capture("friend-inbox");
  await tap("Accept");
  await page.getByRole("region",{name:"Friend request"}).waitFor({state:"detached"});
  await page.getByText("No trips yet").waitFor();
  await page.goto("http://localhost/profile?section=friends");
  await page.getByRole("button",{name:"Remove friend Aki"}).waitFor();
  assert.deepEqual(friends,["Aki"]);
  const friendImage = page.locator("#friend-list img");
  await friendImage.evaluate(img=>img.decode());
  assert.equal(await friendImage.getAttribute("src"),aki.avatar);
  await capture("friends");
  await page.setViewportSize({width:320,height:568});
  const friendToggle = page.locator('[aria-controls="friend-list"]');
  await friendToggle.tap();
  friends.push("Nao");
  await friendToggle.tap();
  await page.getByRole("button",{name:"Remove friend Nao"}).waitFor();
  await page.locator("#friend-list").getByText("N",{exact:true}).waitFor();
  assert.equal(await friendImage.count(),1);
  await capture("friends-photos-320");
  const reopenFriends = async avatar => {
    await friendToggle.tap();
    friendPhoto = avatar;
    await friendToggle.tap();
  };
  await reopenFriends(null);
  const initial = page.locator("#friend-list").getByText("A",{exact:true});
  await initial.waitFor();
  await reopenFriends(await thumbnail("public/images/icon-fuji.png"));
  await friendImage.evaluate(img=>img.decode());
  assert.equal(await friendImage.getAttribute("src"),friendPhoto);
  await reopenFriends("data:image/webp;base64,AA==");
  await initial.waitFor();
  assert.equal(await friendImage.count(),0);
  await reopenFriends(aki.avatar);
  await friendImage.evaluate(img=>img.decode());
  await page.goto("http://localhost/trips/sample?panel=members");
  const pickerPhoto = page.getByRole("button",{name:"Invite Aki"}).locator("img");
  await pickerPhoto.evaluate(img=>img.decode());
  assert.equal(await pickerPhoto.getAttribute("src"),aki.avatar);
  await page.getByRole("button",{name:"Invite Nao"}).getByText("N",{exact:true}).waitFor();
  assert.equal(originalPhotoRequests,0);
  console.log("Accepted and invite avatars, replacements, initials, bad image fallback and no photo requests passed.");
  await tap("Invite Aki");
  await page.getByText("Pending",{exact:true}).waitFor();
  await page.getByRole("button",{name:"Create invite link"}).waitFor();
  await capture("direct-invite");
  await tap("Cancel invitation to Aki");
  await page.getByRole("button",{name:"Invite Aki"}).waitFor();
  incoming = [{id:"first", sender:"Hana", tripName:"Tokyo weekend"}];
  await page.goto("http://localhost/");
  await page.getByText("No trips yet").waitFor();
  await capture("inbox");
  await tap("Decline");
  await page.getByRole("region",{name:"Trip invitation"}).waitFor({state:"detached"});
  incoming = [{id:"second", sender:"Hana", tripName:"Road trip"}];
  await page.reload();
  await tap("Accept");
  await page.waitForURL("http://localhost/trips/sample");
  await page.goto("http://localhost/profile?section=friends");
  page.once("dialog", dialog=>dialog.accept());
  await tap("Remove friend Aki");
  await page.getByText("Friend removed.").waitFor();
  console.log("Name search, friend requests, offline reset, owner picker, invite link, zero-trip accept/decline and removal passed.");
  await page.goto("http://localhost/trips/sample?ropeway");
  const backlogSchedule = page.locator("#backlog").getByRole("button",{name:"Schedule",exact:true});
  const scheduleSheet = page.getByRole("dialog",{name:"Schedule activity"});
  const start = writes.length;
  await backlogSchedule.tap();
  await scheduleSheet.getByText("Tokyo → Sapporo").waitFor();
  for (const [width,height] of [[320,568],[390,844]]) {
    await page.setViewportSize({width,height});
    await page.waitForTimeout(300);
    assert(await scheduleSheet.locator(".sheet-panel").evaluate(el => el.scrollWidth <= el.clientWidth));
    assert.equal(await scheduleSheet.getByText("Night · Sapporo Snow Lodge").count(),2);
    await capture("schedule-"+width);
  }
  await scheduleSheet.getByRole("button",{name:/Day 4,/}).tap();
  await scheduleSheet.waitFor({state:"hidden"});
  assert.deepEqual(writes.slice(start), [{scheduledDate:"2032-04-04"}]);
  await page.locator("#backlog").getByRole("button",{name:/Mt Moiwa/}).tap();
  await page.fill("#idea-title","Mt Moiwa at sunset");
  const dateChoice = page.getByRole("button",{name:/^Date /});
  await dateChoice.tap();
  const picker = page.getByRole("dialog",{name:"Choose a day"});
  await picker.getByText("Sapporo → Tokyo").waitFor();
  await page.keyboard.press("Escape");
  await picker.waitFor({state:"hidden"});
  assert.equal(await page.inputValue("#idea-title"),"Mt Moiwa at sunset");
  await dateChoice.tap();
  await picker.getByRole("button",{name:/Day 5,/}).tap();
  assert.equal(writes.length,start+1);
  assert.equal(await page.inputValue("#idea-city"),"");
  await capture("edit-activity");
  await dateChoice.tap();
  await picker.locator('[aria-current="date"]').getByText(/Apr 5/).waitFor();
  await page.waitForTimeout(300);
  await capture("selected-day");
  await picker.getByRole("button",{name:"Close",exact:true}).tap();
  await tap("Save");
  await page.locator("#idea-title").waitFor({state:"hidden"});
  assert.equal(writes.at(-1).scheduledDate,"2032-04-05");
  assert.equal(writes.at(-1).cityId,null);
  assert.equal(writes.at(-1).title,"Mt Moiwa at sunset");
  await tap("Add activity on 2032-04-04");
  await page.fill("#idea-title","Park");
  await dateChoice.getByText("Sapporo").waitFor();
  await tap("Clear");
  await dateChoice.tap();
  await picker.getByLabel("Activity date").fill("2032-04-18");
  await picker.getByRole("button",{name:"Use date"}).tap();
  await tap("Save");
  await page.locator("#idea-title").waitFor({state:"hidden"});
  assert.equal(writes.at(-1).scheduledDate,"2032-04-18");
  assert.equal(writes.at(-1).cityId,null);
  await page.getByRole("button",{name:/Flexible Old plan/}).tap();
  await dateChoice.getByText("Tokyo").waitFor();
  await tap("Clear");
  await tap("Save");
  await page.locator("#idea-title").waitFor({state:"hidden"});
  assert.equal(writes.at(-1).scheduledDate,null);
  await page.goto("http://localhost/trips/sample?empty");
  await tap("Add activity on 2032-04-02");
  await dateChoice.tap();
  await picker.getByRole("button",{name:/Day 2,/}).waitFor();
  assert.equal(await picker.getByText(/Check in|Check out|Night ·/).count(),0);
  console.log("Trip days, Sapporo transfers, scheduling, editor draft, clear and custom date passed.");
  // Model the Home Screen shell reserving 59px above the web view. Playwright
  // can check the layout and solid fill, but not the native iOS blur itself.
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "userAgent", { value: "Mozilla/5.0 (iPhone)" });
    Object.defineProperty(screen, "height", { value: 844 });
  });
  await page.setViewportSize({ width: 390, height: 785 });
  for (const path of ["/", "/profile", "/trips/sample", "/trips/sample/chat", "/trips/sample/expenses"]) {
    await page.goto("http://localhost" + path);
    await page.waitForFunction(() => document.documentElement.style.getPropertyValue("--app-safe-top") === "0px");
    const bar = page.locator("header.app-top-bar");
    await bar.waitFor();
    await bar.evaluate(el => {
      for (const theme of ["light", "dark"]) {
        document.documentElement.dataset.theme = theme;
        const style = getComputedStyle(el);
        const rect = el.getBoundingClientRect();
        if (rect.top !== 0 || rect.width !== innerWidth || parseFloat(style.paddingTop) > 14 ||
            style.backgroundColor !== getComputedStyle(document.body).backgroundColor ||
            (style.backdropFilter || style.webkitBackdropFilter || "none") !== "none") {
          throw Error("Expected a solid, full-width header with no duplicate inset on " + location.pathname);
        }
      }
    });
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForFunction(() => document.documentElement.style.getPropertyValue("--app-safe-top") === "59px");
  console.log("Standalone headers with reserved and edge-to-edge status bars passed.");
  assert.deepEqual(issues, []);
  console.log("Trip Preferences sharing, attribution, removal, draft retention and private profile placement passed.");
} finally {
  await browser.close();
}

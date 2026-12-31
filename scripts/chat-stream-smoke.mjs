// Run from the repo root with playwright-core available via NODE_PATH.
// node scripts/chat-stream-smoke.mjs [--webkit]  (optional SHOTS directory)
// Only synthetic HTTP on loopback. Nothing imports server credentials or calls a provider.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import { build } from "vite";
import sharp from "sharp";
import { readXaiStream } from "../src/lib/xai-stream.ts";

const { chromium, webkit } = createRequire(import.meta.url)("playwright-core");
const safari = process.argv.includes("--webkit");
const engine = safari ? "webkit" : "chrome";
const me = { id: "synthetic", name: "Emi" };
const trip = { name: "Spring in Kyoto", startDate: "2032-04-01", endDate: "2032-04-04" };
const bootstrap = { trip, me, members: [me], cities: [], stays: [], flights: [], trains: [],
  ideas: [{ id: "dining", title: "Hikiniku to come", scheduledDate: "2032-04-02", category: "food", area: "Dogenzaka, Shibuya", notes: "", documents: [], cityId: null, day: null, startTime: "13:00" },
    { id: "gallery", title: "Gallery Kyoto", scheduledDate: "2032-04-03", category: "events", area: "Kyoto", notes: "", documents: [], cityId: null, day: null, startTime: null }], status: { llm: "live" } };

// Render the app's components and CSS with a fixture trip and no Next router.
const entry = resolve("scripts/synthetic-chat-entry.jsx");
const sources = new Map([
  [entry, `
    import { createRoot } from "react-dom/client";
    import { ChatView } from "@/components/ChatView";
    import "@/app/globals.css";
    createRoot(document.getElementById("fixture")).render(<ChatView />);
  `],
  ["next/navigation", 'export const useParams = () => ({tripId: "synthetic"});'],
  ["next/link", 'export default "a";'],
  ["./TripProvider", `
    const state = {bootstrap: ${JSON.stringify(bootstrap)}, expenses: [], requireMember: () => true,
      upsertExpenseLocal: () => {}, upsertIdeaLocal: () => {}, toastUndo: () => {}, refresh: async () => {}, showToast: () => {}, undoChange: async () => true};
    export const useTrip = () => state;
  `],
]);
const bundle = await build({
  configFile: false,
  envFile: false,
  logLevel: "error",
  resolve: { alias: { "@": resolve("src") } },
  define: { "process.env.NODE_ENV": '"production"', "process.env.NEXT_PUBLIC_CHAT_TIMINGS": '"0"' },
  plugins: [{
    name: "chat-fixtures",
    enforce: "pre",
    resolveId(id) { return sources.has(id) ? id : null; },
    load(id) { return sources.get(id); },
  }],
  build: { write: false, lib: { entry, formats: ["iife"], name: "Fixture" } },
});
const { output } = Array.isArray(bundle) ? bundle[0] : bundle;
const js = output.find(file => file.type === "chunk").code;
const css = output.find(file => file.fileName.endsWith(".css")).source;
const html = `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1">
  <link rel="stylesheet" href="/chat.css"><body style="--app-safe-top:59px;--app-safe-bottom:34px">
  <div class="trip-shell flex min-h-dvh flex-col">
    <header class="app-top-bar shrink-0 border-b"><div class="h-13">Synthetic trip</div></header>
    <div id="app-scroll" class="flex flex-1 flex-col">
      <div id="fixture" class="mx-auto flex w-full max-w-lg flex-1 flex-col"></div>
    </div>
    <nav class="trip-bottom-tabs fixed inset-x-0 bottom-0 border-t safe-bottom"><div class="h-13">Tabs</div></nav>
  </div><script src="/chat.js"></script></body>`;

const message = (id, text, n) => ({
  id, text, role: "assistant", author: null, actions: [], expenseId: null, imageUrl: null, isDemo: false,
  createdAt: new Date(Date.UTC(2032, 3, 1, 0, n)).toISOString(),
});
const history = [
  "Can we spend the afternoon outside?", "Yes. Your afternoon in Kyoto is free after lunch.",
  "What is the Japanese word for river?", "川 (kawa) means river.",
  "How do I ask for directions?", "道を教えてください。\nCould you give me directions?",
  "What is the kanji for bridge?", "橋 (hashi) means bridge.",
  "Can we do a short walk?", "A short walk would fit between lunch and dinner.",
].map((text, i) => ({ ...message("old-" + i, text, i), ...(i % 2 ? {} : { role: "user", author: me }) }));
const request = "Where can we see the river in Kyoto?";
const first = "**鴨川** is a peaceful choice.";
const second = "\n\n- Start at Sanjō Bridge.\n- Follow the east bank. [Map](https://example.test/river)";
const done = "Check the forecast before setting out.";
history.push(message("long", "Long reply. " + "Walk along the river and return to Kyoto Station. ".repeat(32), 15));
const ready = Promise.withResolvers();
const errors = [];
const ticket = { name: "Gallery Kyoto", date: "2032-04-03", time: "14:30", live: false };
const pass = await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="600" height="450" text-anchor="middle" font-family="sans-serif">
  <rect width="600" height="450" fill="#fffcea"/><rect width="600" height="108" fill="#21445b"/>
  <text x="300" y="72" font-size="48" fill="white">Gallery Kyoto</text>
  <text x="300" y="180" font-size="32">3 APR 2032 · 14:30</text>
  <path d="M85 280 H515" stroke="#191919" stroke-width="104" stroke-dasharray="3 5 2 3 7 6 4 4 5 3 2 6 6 4"/>
  <text x="300" y="400" font-size="22">SAMPLE PASS</text></svg>`)).png().toBuffer();
let posts = 0;
let saved = [];
let pending = false;
const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, "http://localhost");
    const send = (type, body) => res.writeHead(200, { "Content-Type": type, "Cache-Control": "no-store" }).end(body);
    if (url.pathname === "/trips/synthetic/chat") return send("text/html; charset=utf-8", html);
    if (url.pathname === "/chat.js") return send("text/javascript; charset=utf-8", js);
    if (url.pathname === "/chat.css") return send("text/css", css);
    if (url.pathname === "/images/yooo-avatar.jpg") return send("image/jpeg", readFileSync("public/images/yooo-avatar.jpg"));
    if (url.pathname === "/api/trips") return send("application/json", '{"trips":[]}');
    if (url.pathname === "/api/images/entry") return send("image/png", pass);
    if (url.pathname !== "/api/messages") return res.writeHead(404).end();
    assert.equal(req.headers["x-nippon-trip"], "synthetic");
    if (req.method === "GET") {
      const messages = url.searchParams.has("requestId") ? saved : [...history, ...saved];
      return send("application/json", JSON.stringify({ messages, pending }));
    }
    assert.equal(req.method, "POST");
    assert.equal(req.headers.accept, "application/x-ndjson");
    assert.equal(req.headers["x-chat-stream"], "1");
    const form = await new Request(url, { method: "POST", headers: req.headers, body: req, duplex: "half" }).formData();
    const requestId = form.get("requestId");
    assert.ok(requestId);
    if (form.has("image")) {
      assert.equal(form.get("text"), null);
      assert.deepEqual(Buffer.from(await form.get("image").arrayBuffer()), pass);
      saved = [{ ...message("photo", "", 21), role: "user", author: me, requestId, imageUrl: "/api/images/entry" },
        { ...message("answer", "This looks like a ticket. Check the details before saving.", 22), requestId, ticketDraft: ticket }];
      return send("application/x-ndjson", JSON.stringify({ messages: saved.slice(0, 1), pending: true }) + "\n");
    }
    assert.equal(++posts, 1);
    assert.equal(form.get("text"), request);
    pending = true;
    saved = [{ ...message("question", request, 20), requestId, role: "user", author: me }];
    res.writeHead(200, { "x-chat-measure": "1", "Content-Type": "application/x-ndjson", "Cache-Control": "no-store" });
    res.write(JSON.stringify({ messages: saved, pending }) + "\n");
    ready.resolve({ res, requestId });
  } catch (error) {
    errors.push(error);
    res.destroy();
  }
});
const browser = safari ? await webkit.launch() : await chromium.launch({
  channel: "chrome", args: ["--disable-background-networking"],
});
try {
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const origin = "http://127.0.0.1:" + server.address().port;
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 }, timezoneId: "Asia/Tokyo", isMobile: true, hasTouch: true, reducedMotion: "reduce",
  });
  page.setDefaultTimeout(5000);
  page.on("pageerror", e => errors.push(e));
  await page.route("**/*", route => route.request().url().startsWith(origin + "/") ? route.continue() : route.abort());
  await page.addInitScript(() => Object.defineProperty(navigator, "standalone", { value: true }));
  const shot = name => process.env.SHOTS && page.screenshot({ path: process.env.SHOTS + "/" + engine + "-" + name + ".png" });
  const button = name => page.getByRole("button", { name, exact: true });
  const ticketWrites = [];
  await page.route("**/api/tickets", async route => {
    const req = route.request();
    const form = await new Response(req.postDataBuffer(), { headers: req.headers() }).formData();
    ticketWrites.push(JSON.parse(form.get("details")));
    await route.fulfill({ json: { id: "saved" } });
  });
  await page.goto(origin + "/trips/synthetic/chat");
  await page.getByText(history.at(-1).text).waitFor();
  await page.locator('input[type="file"]').setInputFiles({ name: "ticket.png", mimeType: "image/png", buffer: pass });
  await button("Send message").click();
  await page.getByText("Link to Gallery Kyoto").waitFor();
  await page.waitForFunction(() => document.querySelector('img[src="/api/images/entry"]')?.naturalWidth > 0);
  await shot("chat-ticket");
  await button("Dismiss").click();
  assert.equal(ticketWrites.length, 0);
  await button("Review ticket").click();
  await button("Edit").click();
  assert.equal(await page.getByLabel("Activity", { exact: true }).inputValue(), "gallery");
  if (process.env.SHOTS) {
    await page.getByRole("dialog").evaluate(el => Promise.all(el.getAnimations({ subtree: true }).map(a => a.finished)));
    await shot("chat-ticket-edit");
  }
  await page.getByLabel("Activity", { exact: true }).selectOption("");
  await button("+ Create shared activity").click();
  assert.equal(await page.getByLabel("Title", { exact: true }).inputValue(), ticket.name);
  await page.keyboard.press("Escape");
  await page.getByLabel("Activity", { exact: true }).selectOption("gallery");
  await button("Save ticket").click();
  await page.getByText("Saved in Wallet →").waitFor();
  assert.deepEqual(ticketWrites, [{ name: ticket.name, date: ticket.date, ideaId: "gallery", chatMessageId: "photo",
    documentId: null, viewerIds: [], url: null }]);
  saved = [saved[0], { ...message("answer", "A travel photo.", 22), requestId: saved[0].requestId }];
  await page.reload();
  await button("View full photo").click();
  await button("Add as ticket").click();
  await page.getByLabel("Name", { exact: true }).fill("Manual pass");
  await button("Save ticket").click();
  await page.waitForFunction(() => !document.querySelector('[role="dialog"]'));
  assert.equal(ticketWrites[1].name, "Manual pass");
  assert.equal(ticketWrites[1].ideaId, null);
  const photo = saved[0];
  const reservation = { kind: "food", name: "Hikiniku To Come Shibuya", date: "2032-04-02", time: "13:00" };
  const showReview = async photoReview => {
    saved = [photo, { ...message("answer", "Photo review", 22), requestId: photo.requestId, photoReview }];
    await page.reload();
  };
  const writes = [];
  await page.route("**/api/wallet", async route => {
    if (route.request().method() !== "GET") {
      writes.push("receipt");
      return route.fulfill({ json: { id: "r" } });
    }
    return route.fulfill({ json: { receipts: [], version: "1" } });
  });
  await page.route("**/api/expenses/draft", async route => {
    writes.push("group");
    return route.fulfill({ json: { expense: { id: "draft" } } });
  });
  let adjustment;
  await page.route("**/api/ideas/dining", async route => {
    assert.equal(route.request().method(), "PATCH");
    adjustment = route.request().postDataJSON();
    return route.fulfill({ json: { idea: { id: "dining", ...adjustment }, changeId: 1 } });
  });
  await showReview({ kind: "bookings", items: [reservation] });
  await button("Confirm").click();
  await page.getByText("✓ Confirmed").waitFor();
  assert.equal(adjustment, undefined);
  await showReview({ kind: "bookings", items: [{ ...reservation, time: "15:00" }] });
  await button("Adjust in Journey").waitFor();
  await shot("chat-adjust");
  await button("Adjust in Journey").click();
  assert.equal(await page.locator("#idea-time").inputValue(), "15:00");
  await page.getByRole("button", { name: /Date.*Apr 2.*2032/ }).waitFor();
  assert.equal(await page.getByLabel("Title", { exact: true }).inputValue(), "Hikiniku to come");
  assert.equal(adjustment, undefined);
  await button("Save").click();
  await page.waitForFunction(() => !document.querySelector('[role="dialog"]'));
  assert.equal(adjustment.scheduledDate, reservation.date);
  assert.equal(adjustment.startTime, "15:00");
  assert.deepEqual(adjustment.documents, []);
  assert.equal(adjustment.confirmationImageId, null);
  await showReview({ kind: "bookings", items: [{ ...reservation, kind: "flight", name: "Japan Airlines",
    origin: "HND", destination: "CTS", number: "JL501", endTime: "14:30" }] });
  await button("Add to Journey").click();
  assert.equal(await page.locator("#flight-depart-date").inputValue(), reservation.date);
  assert.equal(await page.locator("#flight-depart-time").inputValue(), reservation.time);
  await page.keyboard.press("Escape");
  await showReview({ kind: "bookings", items: [{ ...reservation, kind: "train", name: "Nozomi",
    origin: "Tokyo", destination: "Kyoto", number: "17" }] });
  await button("Add to Journey").click();
  assert.equal(await page.locator("#train-origin").inputValue(), "Tokyo");
  assert.equal(await page.locator("#train-date").inputValue(), reservation.date);
  await page.keyboard.press("Escape");
  await showReview({ kind: "bookings", items: [{ ...reservation, kind: "stay", name: "Kyoto Inn", endDate: "2032-04-04" }] });
  await button("Add to Journey").click();
  assert.equal(await page.locator("#stay-name").inputValue(), "Kyoto Inn");
  assert.equal(await page.locator("#stay-check-in-time").inputValue(), reservation.time);
  await page.keyboard.press("Escape");
  await showReview({ kind: "receipt", shop: "Tokyo Cafe", date: "2032-04-02", total: "600", currency: "JPY" });
  await button("Group expense").click();
  await button("Create shared draft").waitFor();
  assert.deepEqual(writes, []);
  await page.keyboard.press("Escape");
  await button("Save privately").click();
  assert.equal(await page.locator('input[name="shop"]').inputValue(), "Tokyo Cafe");
  assert.equal(await page.locator('input[name="amount"]').inputValue(), "600");
  await button("Save receipt").click();
  await page.getByText("Saved privately →").waitFor();
  assert.deepEqual(writes, ["receipt"]);
  await button("Group expense").click();
  await button("Create shared draft").click();
  await page.getByText("Review draft →").waitFor();
  assert.deepEqual(writes, ["receipt", "group"]);
  const choices = [];
  await page.route("**/api/messages/confirm", async route => {
    choices.push(route.request().postDataJSON());
    const receipt = "Added FIGURE SAPPORO.";
    saved = [{ ...message("picks", receipt, 22), actions: [{ kind: "undo-change", label: "Undo", itemId: "42" }] }];
    return route.fulfill({ json: { receipt } });
  });
  saved = [{ ...message("picks", "Add these to a Sapporo day?", 22), placeReview: {
    items: ["BEAMS Sapporo", "FIGURE SAPPORO"].map((title, i) => ({ id: i + 1, title, category: "sites", area: "Sapporo" })),
    selected: [1,2], date: "2032-04-02",
  } }];
  await page.reload();
  await button("Confirm 2 places").waitFor();
  const destination = page.getByLabel("Where to add places");
  assert.equal(await destination.inputValue(), "2032-04-02");
  await shot("chat-places");
  await destination.selectOption("");
  await page.getByRole("checkbox", { name: /BEAMS/ }).uncheck();
  assert.deepEqual(choices, []);
  await button("Confirm").click();
  await button("Undo").waitFor();
  assert.deepEqual(choices, [{ messageId: "picks", selected: [2], date: null }]);
  await page.locator('input[type="file"]').first().setInputFiles({ name: "itinerary.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4") });
  await page.getByText("itinerary.pdf", { exact: true }).first().waitFor();
  await page.keyboard.press("Escape");
  saved = [];
  console.log(engine, "recommendation selection and document handoff passed");
  console.log(engine, "receipt privacy and reservation match, adjust and add passed");
  console.log(engine, "ticket review, activity, privacy and manual save passed");
  // Measure the Daruma itself against the label, independent of viewport
  // movement. Track the eye outlines independently of the pupil highlights.
  async function checkDaruma(view, surface) {
    await view.emulateMedia({ reducedMotion: "no-preference" });
    await view.goto(origin + "/trips/synthetic/chat");
    await view.getByText("考え中…", { exact: true }).waitFor();
    const loader = view.locator('span[aria-busy="true"]').filter({ hasText: "Thinking…" });
    const sample = duration => loader.evaluate(async (el, duration) => {
      const [left, right] = el.querySelectorAll('.daruma-eyes circle');
      const angles = [], positions = [];
      const start = performance.now();
      do {
        await new Promise(resolve => requestAnimationFrame(resolve));
        const a = left.getBoundingClientRect(), b = right.getBoundingClientRect();
        angles.push(Math.atan2(b.top - a.top, b.left - a.left) * 180 / Math.PI);
        positions.push(a.left + a.width / 2 - el.getBoundingClientRect().left);
      } while (performance.now() - start < duration);
      return { min: Math.min(...angles), max: Math.max(...angles), travel: Math.max(...positions) - Math.min(...positions) };
    }, duration);
    const active = await sample(1650);
    await view.emulateMedia({ reducedMotion: "reduce" });
    await pause(100);
    const reduced = await sample(500);
    console.log({ engine, surface, active, reduced });
    assert.ok(active.min < -7 && active.max > 7 && active.travel > 2);
    assert.ok(Math.abs(reduced.min) < 0.1 && Math.abs(reduced.max) < 0.1 && reduced.travel < 0.1);
  }
  pending = true;
  await page.setViewportSize({ width: 320, height: 640 });
  await checkDaruma(page, "mobile standalone");
  const caption = page.locator(".chat-caption");
  const daruma = page.locator(".daruma-wobble");
  await caption.getByText("Still waiting for a reply").waitFor({ timeout: 10000 });
  assert.equal(await caption.evaluate(el => getComputedStyle(el).animationName), "none");
  assert.equal(await caption.evaluate(el => el.getBoundingClientRect().right <= innerWidth && el.scrollWidth <= el.clientWidth), true);
  assert.equal(await caption.evaluate(el => el.getBoundingClientRect().bottom <= document.querySelector(".chat-composer").getBoundingClientRect().top), true);
  await shot("slow");
  await page.setViewportSize({ width: 390, height: 844 });
  pending = false;
  await page.goto(origin + "/trips/synthetic/chat");
  await page.getByText(history.at(-1).text).waitFor();
  assert.doesNotMatch(await page.locator("body").innerText(), /shared notes|grok usage/i);
  // Desktop retains document scrolling and the original fixed composer.
  const desktop = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  await desktop.route("**/*", route => route.request().url().startsWith(origin + "/") ? route.continue() : route.abort());
  pending = true;
  await checkDaruma(desktop, "desktop");
  pending = false;
  await desktop.waitForFunction(() => scrollY > 150);
  assert.equal(await desktop.evaluate(() => getComputedStyle(document.querySelector(".chat-composer")).position), "fixed");
  assert.equal(await desktop.evaluate(() => document.querySelector(".chat-content").scrollTop), 0);
  await desktop.close();

  // The viewport ends at the top of the simulated keyboard and accessory.
  // Exercise iOS focus panning independently of height and transcript scroll.
  const input = page.getByLabel("Chat message");
  const draft = "駅まで歩けますか？";
  await input.fill(draft);
  const measure = (height, top, scroll) => page.evaluate(async ({ height, top, scroll }) => {
    const vv = visualViewport;
    const resize = vv.height !== height;
    Object.defineProperties(vv, {
      height: { configurable: true, value: height },
      offsetTop: { configurable: true, value: top },
    });
    if (resize) vv.dispatchEvent(new Event("resize"));
    vv.dispatchEvent(new Event("scroll"));
    window.scrollBy(0, scroll);
    window.dispatchEvent(new Event("scroll"));
    const main = document.querySelector(".chat-content");
    main.scrollTop += scroll;
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const rect = selector => document.querySelector(selector).getBoundingClientRect();
    const tabs = document.querySelector(".trip-bottom-tabs");
    return {
      header: rect("header").top - top, composer: rect(".chat-composer").bottom - top - height,
      send: rect('[aria-label="Send message"]').bottom - top - height,
      tabs: getComputedStyle(tabs).visibility, documentY: scrollY, history: main.scrollTop,
      composerHeight: rect(".chat-composer").height, gap: main.scrollHeight - main.clientHeight - main.scrollTop,
    };
  }, { height, top, scroll });
  const states = [];
  for (const [height, top, scroll] of [[650, 60, 0], [454, 0, -150], [454, 155, -120],
    [454, 378, 95], [454, 0, -180], [454, 360, 100], [454, 0, 100]]) {
    states.push(await measure(height, top, scroll));
  }
  console.log("Keyboard offsets (px)", states.map(({header, composer}) => [header, composer]));
  for (const state of states) {
    assert.ok(Math.abs(state.header) < 1 && Math.abs(state.composer) < 1 && state.send <= 0);
    assert.equal(state.tabs, "hidden");
    assert.equal(state.documentY, 0);
  }
  assert.ok(states[1].history > states[2].history && states[3].history > states[2].history);
  assert.equal(await input.inputValue(), draft);
  await shot("keyboard");
  await input.fill(draft.repeat(25));
  const expanded = await measure(454, 0, 0);
  assert.ok(expanded.composerHeight > states.at(-1).composerHeight && expanded.send <= 0);
  await input.fill(draft);
  // Playwright WebKit cannot inject a trusted iOS swipe. Send the touch
  // sequence, then apply the native scroll only if the move was not cancelled.
  const swipe = (distance, dx = 0) => page.evaluate(({ distance, dx }) => {
    const main = document.querySelector(".chat-content");
    const touch = (type, x, y) => {
      const event = new Event(type, { bubbles: true, cancelable: true });
      Object.defineProperty(event, "touches", { value: type === "touchend" ? [] : [{ clientX: x, clientY: y }] });
      return main.dispatchEvent(event);
    };
    touch("touchstart", 110, 240);
    if (!touch("touchmove", 110 + dx, 240 + distance)) throw new Error("Swipe cancelled");
    if (Math.abs(distance) >= 12 && Math.abs(distance) > Math.abs(dx)) main.scrollTop -= distance;
    touch("touchend", 0, 0);
    return document.activeElement === document.querySelector("textarea");
  }, { distance, dx });
  assert.equal(await swipe(3), true, "tap");
  assert.equal(await swipe(15, 80), true, "horizontal swipe");
  await input.dispatchEvent("compositionstart");
  assert.equal(await swipe(40), true, "IME");
  await input.dispatchEvent("compositionend");
  await input.evaluate(el => el.setSelectionRange(0, 2));
  assert.equal(await swipe(30), true, "selection");
  await input.evaluate(el => el.setSelectionRange(2, 2));
  const bottom = await measure(454, 0, 100000);
  assert.equal(await swipe(80), false, "release draft on the first swipe to history");
  const moved = await measure(454, 0, 0);
  assert.equal(bottom.history - moved.history, 80);
  for (const height of [480, 515, 578, 640, 700, 752, 804, 825]) {
    await measure(height, Math.min(85, 844 - height), 0);
  }
  const closed = await measure(844, 0, 0);
  assert.equal(closed.gap, 80, "keyboard collapse lost the swipe");
  assert.equal(closed.tabs, "visible");
  assert.equal(closed.composer, -87);
  assert.equal(await input.inputValue(), draft);
  // Reopen on a long reply with the history away from the end. Unlike
  // the first pass, now resize the actual layout and the visual viewport.
  const readingTop = (await measure(844, 0, -600)).history;
  const cycles = [];
  for (const text of ["", draft]) {
    await input.fill(text);
    await input.focus();
    // First pan the visual viewport. Then let the layout catch up while
    // WebKit still reports the earlier offset or a stale visual height.
    const panned = await measure(454, 160, 0);
    assert.equal(panned.header, 0);
    assert.equal(panned.composer, 0);
    assert.equal(panned.history, readingTop);
    await page.setViewportSize({ width: 390, height: 454 });
    for (const [visual, offset] of [[844, 390], [454, 390], [294, 160], [0, 390], [454, 0]]) {
      await measure(visual, offset, 0);
      const snapshot = await page.evaluate(() => {
        const rect = selector => document.querySelector(selector).getBoundingClientRect();
        const main = document.querySelector(".chat-content");
        const middle = document.elementFromPoint(180, rect("main").top + 30);
        return {
          top: rect("header").top, bottom: rect(".chat-composer").bottom,
          tabs: getComputedStyle(document.querySelector("nav")).visibility,
          scroll: window.scrollY, history: main.scrollTop,
          visible: main.clientHeight > 100 && main.contains(middle) && rect("textarea").height > 0,
        };
      });
      cycles.push(snapshot);
    }
    // Force a genuine root scroll as if the OS tried to reveal the field.
    // This deliberately bypasses the normal overflow clip for the fixture.
    const override = await page.addStyleTag({ content: "html { overflow: hidden !important } body { min-height: 1100px }" });
    const displaced = await page.evaluate(() => {
      window.scrollTo(0, 125);
      return window.scrollY;
    });
    assert.ok(displaced > 0);
    await page.waitForFunction(() => scrollY === 0);
    await override.evaluate(el => el.remove());
    assert.equal(await page.locator("main").evaluate(el => el.scrollTop), readingTop);
    assert.equal(await input.inputValue(), text);
    await input.blur();
    await page.setViewportSize({ width: 390, height: 844 });
    const restored = await measure(844, 0, 0);
    assert.equal(restored.tabs, "visible");
    assert.equal(restored.history, readingTop);
  }
  console.log("Reopened at 454px", cycles.map(s => [s.top, s.bottom, s.tabs, s.history, s.visible]));
  for (const state of cycles) {
    assert.equal(state.top, 0);
    assert.equal(state.bottom, 454);
    assert.equal(state.tabs, "hidden");
    assert.equal(state.scroll, 0);
    assert.equal(state.history, readingTop);
    assert.ok(state.visible);
  }
  // Match the portrait proportions of a 1260 × 2736 display at 3x.
  await page.setViewportSize({ width: 420, height: 912 });
  await measure(912, 0, 0);
  await input.fill("");
  const prior = await measure(495, 160, 0);
  await page.setViewportSize({ width: 420, height: 495 });
  const reopened = await measure(495, 0, 0);
  assert.equal(reopened.header, 0);
  assert.equal(reopened.composer, 0);
  assert.equal(reopened.tabs, "hidden");
  assert.equal(reopened.history, prior.history);
  await shot("reopened");
  await input.blur();
  await page.setViewportSize({ width: 420, height: 912 });
  assert.equal((await measure(912, 0, 0)).tabs, "visible");
  await page.setViewportSize({ width: 390, height: 844 });
  await measure(844, 0, 0);
  await input.fill(draft);
  // Chromium also supports native input injection on this fixture.
  if (!safari) {
    await input.focus();
    const before = await measure(454, 0, 100000);
    const session = await page.context().newCDPSession(page);
    const touch = (type, y) => session.send("Input.dispatchTouchEvent", {
      type, touchPoints: y ? [{ x: 190, y }] : [],
    });
    await touch("touchStart", 230);
    for (let y = 240; y <= 350; y += 10) await touch("touchMove", y);
    await pause(100);
    await touch("touchEnd");
    await session.detach();
    const after = await measure(844, 0, 0);
    assert.ok(after.gap > before.gap + 30);
    assert.equal(await input.evaluate(el => el === document.activeElement), false);
    assert.equal(await input.inputValue(), draft);
  }
  await input.fill(request);
  await measure(454, 0, 0);
  const start = performance.now();
  await page.getByRole("button", { name: "Send message" }).click();
  const { res, requestId } = await Promise.race([
    ready.promise, pause(5000, null, { ref: false }).then(() => { throw errors[0] ?? Error("No acknowledgement"); }),
  ]);
  const line = data => JSON.stringify({ requestId, ...data }) + "\n";
  const rocking = await daruma.elementHandle();
  res.write(line({ type: "status", label: "Checking trip details" }));
  res.write(line({ type: "status", label: "Checking itinerary" }));
  await page.getByText("Checking itinerary", { exact: true }).waitFor();
  assert.equal(await page.evaluate(() => performance.getEntriesByName("chat.firstContent").length), 0);
  await input.blur();
  await measure(844, 0, 0);
  assert.equal(await caption.locator('[lang="ja"]').innerText(), "旅程を確認中…");
  await page.emulateMedia({ reducedMotion: "no-preference" });
  res.write(line({ type: "status", label: "Reading documents" }));
  await caption.getByText("Finding documents").waitFor();
  res.write(line({ type: "status", label: "Researching" }));
  await caption.getByText("Searching the web").waitFor();
  assert.equal(await caption.evaluate(el => getComputedStyle(el).animationName), "chat-caption-in");
  await pause(190);
  await shot("status");
  res.write(line({ type: "status", label: "Preparing a reply" }));
  await caption.getByText("Preparing a reply").waitFor();
  assert.equal(await daruma.evaluate((el, old) => el === old, rocking), true);
  assert.equal(await page.locator("main [role=status]").count(), 1);
  assert.equal(await page.evaluate(() => performance.getEntriesByName("chat.firstContent").length), 0);
  await page.emulateMedia({ reducedMotion: "reduce" });
  res.write(line({ type: "status", label: null }));
  // Gate the upstream SSE stream on what the browser actually paints.
  // The transport parser is real. The trip, tool status and DB are fixtures.
  const upstream = new TransformStream();
  const writer = upstream.writable.getWriter();
  const event = data => Buffer.from("data: " + JSON.stringify(data) + "\n\n");
  const delta = text => event({ type: "response.output_text.delta", item_id: "answer", delta: text });
  const parsed = readXaiStream(upstream.readable, {
    requireFinalPhase: true,
    onSearch() {},
    async onText(text) {
      const bytes = Buffer.from(line({ type: "delta", text }));
      const split = bytes.indexOf("鴨") + 1;
      if (split) {
        res.write(bytes.subarray(0, split));
        await pause(40);
      }
      res.write(bytes.subarray(split));
    },
  });
  await writer.write(event({ type: "response.reasoning_text.delta", delta: "HIDDEN_FIXTURE" }));
  await writer.write(event({ type: "response.output_item.added",
    item: { id: "answer", type: "message", role: "assistant", phase: "final_answer" } }));
  const bytes = delta(first);
  const split = bytes.indexOf("鴨") + 1;
  await writer.write(bytes.subarray(0, split));
  await pause(40);
  await writer.write(bytes.subarray(split));
  const preview = page.locator("[data-chat-preview]");
  await preview.locator("strong", { hasText: "鴨川" }).waitFor();
  const firstMs = Math.round(performance.now() - start);
  await page.waitForFunction(() => performance.getEntriesByName("chat.firstContent").length === 1);
  assert.equal(await page.evaluate(() => performance.getEntriesByName("chat.finalReply").length), 0);
  assert.equal(await page.getByText("Checking itinerary", { exact: true }).count(), 0);
  assert.equal(await preview.locator("li").count(), 0);
  assert.equal(await daruma.count(), 0);
  res.write(line({ type: "status", label: "Reading documents" }));
  await shot("first");
  // Returning to the end should re-enable following the next chunk.
  assert.ok((await measure(844, 0, -180)).gap >= 175);
  assert.ok((await measure(844, 0, 100000)).gap <= 3);
  await pause(200);
  await writer.write(delta(second));
  await preview.locator("li").nth(1).waitFor();
  assert.equal(await preview.locator("a").count(), 0);
  assert.doesNotMatch(await preview.innerText(), /HIDDEN_FIXTURE/);
  assert.equal(await page.getByRole("button", { name: "Undo" }).count(), 0);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await page.waitForFunction(() => document.querySelector("[data-chat-preview]").getBoundingClientRect().bottom <= document.querySelector(".chat-composer").getBoundingClientRect().top);
  assert.equal(await caption.count(), 0);
  await shot("preview");
  // The server cannot end the response until both intermediate renders pass.
  assert.ok(await page.evaluate(() => document.querySelector(".chat-content").scrollTop > 150), "The synthetic history must scroll");
  await input.fill(draft);
  await measure(454, 0, 0);
  assert.equal(await swipe(170), false);
  await measure(454, 0, -240);
  const reading = await measure(844, 0, 0);
  assert.ok(reading.history > 0);
  await pause(120);
  await writer.write(Buffer.concat([delta("\n\n[Unsafe](javascript:alert)"), delta("\n\n" + done)]));
  await preview.getByText(done).waitFor();
  assert.equal(await preview.locator("a").count(), 0);
  assert.equal(await page.evaluate(() => document.querySelector(".chat-content").scrollTop), reading.history);
  await pause(300);
  const completeMs = Math.round(performance.now() - start);
  await writer.write(event({ type: "response.completed", response: { status: "completed",
    output: [{ type: "message", content: [{ type: "output_text", text: first + second + "\n\n" + done }] }] } }));
  const result = await parsed;
  saved.push({ ...message("reply", result.output[0].content[0].text, 21), requestId,
    actions: [{ kind: "undo-change", itemId: "42", label: "Undo" },
      { kind: "field-guide", itemId: "forward", label: "Unsafe" },
      { kind: "field-guide", itemId: "https://example.test", label: "Unsafe" }] });
  pending = false;
  res.end();
  await page.getByRole("button", { name: "Undo" }).waitFor();
  assert.equal(await page.getByRole("link", {name:"Forwarding Emails"}).getAttribute("href"),
    "/profile?section=forwarding&return=%2Ftrips%2Fsynthetic%2Fchat");
  assert.equal(await page.getByRole("link", {name:"Field Guide"}).getAttribute("href"),
    "/field-guide.html#trip=synthetic&topic=forward");
  const reconciledMs = Math.round(performance.now() - start);
  await pause(160);
  assert.equal(await page.evaluate(() => document.querySelector(".chat-content").scrollTop), reading.history);
  assert.equal(await input.inputValue(), draft);
  assert.equal(await preview.count(), 0);
  assert.equal(await daruma.count(), 0);
  console.log("Short swipe", closed.gap, "px. History held through saved reply at", reading.history);
  assert.equal(await page.getByText(request).count(), 1);
  assert.equal(await page.locator("strong", { hasText: "鴨川" }).count(), 1);
  assert.equal(await page.getByRole("link", { name: "Map" }).getAttribute("href"), "https://example.test/river");
  assert.doesNotMatch(await page.locator("body").innerText(), /Unsafe/);
  await page.evaluate(() => document.querySelector(".chat-content").scrollTo(0, 100000));
  await shot("final");
  assert.equal(posts, 1);
  // A rejected send must clear the loader, keep the draft and never revive
  // a queued caption from the preceding request.
  await page.route("**/api/messages", route => route.request().method() === "POST"
    ? route.fulfill({ status: 400, json: { error: "Synthetic rejection" } })
    : route.continue());
  await page.getByRole("button", { name: "Send message" }).click();
  await page.getByRole("alert").waitFor({ timeout: 5000 });
  await pause(300);
  assert.equal(await caption.count(), 0);
  assert.equal(await input.inputValue(), draft);
  assert.deepEqual(errors, []);
  const [firstContent, finalReply] = await page.evaluate(() => ["chat.firstContent", "chat.finalReply"]
    .map(key => Math.round(performance.getEntriesByName(key)[0].duration)));
  assert.ok(firstContent > 0 && firstContent < finalReply);
  console.log({ engine, firstMs, completeMs, reconciledMs, posts, firstContent, finalReply });
} catch (error) {
  throw errors[0] ?? error;
} finally {
  server.closeAllConnections();
  server.close();
  await browser.close();
}

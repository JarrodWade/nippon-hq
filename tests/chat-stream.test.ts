import { afterEach, expect, it, vi } from "vitest";
import { POST, GET } from "../src/app/api/messages/route";
import { sendChatTurn } from "../src/components/chat-wait";
import { sql } from "../src/lib/db";
import { departurePreview, directAnswer } from "../src/lib/chat-stream";
import { clearPrivateChat, turnMessages } from "../src/lib/store";
import { currentTrip, runWithTrip } from "../src/lib/trip-context";
import { createTrip } from "../src/lib/trips";
import { createTrain } from "../src/lib/trains";
import { shareTripFact } from "../src/lib/chat-memory";
import { createCity, createIdea, createStay, listIdeas } from "../src/lib/plan";
import { openTestSession } from "./helpers";
import { completed, functionCall, messageOutput, reasoningItem, webSearchCall } from "./stub";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

const sse = (type: string, fields: object) => new TextEncoder().encode("data: " + JSON.stringify({ type, ...fields }) + "\n\n");
const delta = (text: string) => sse("response.output_text.delta", { delta: text });
const finish = (...output: object[]) => sse("response.completed", { response: completed(output) });

const preparation = [
  { text: "", label: "Checking trip details" },
  { text: "", label: "Preparing a reply" },
];

async function fixture(text: string, id: string) {
  const cookie = await openTestSession();
  vi.stubEnv("XAI_API_KEY", "synthetic");
  vi.stubEnv("XAI_BASE_URL", "http://127.0.0.1:1/v1");
  const calls: { stream: boolean; input: unknown[]; tools: { type: string; name?: string }[]; max_turns?: number }[] = [];
  const feeds: ReadableStreamDefaultController<Uint8Array>[] = [];
  const frames: unknown[] = [];
  const controller = new AbortController();
  const trip = currentTrip().tripId;
  let posts = 0;
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    if (url === "http://127.0.0.1:1/v1/responses") {
      calls.push(JSON.parse(String(init.body)));
      return new Response(new ReadableStream({ start(c) { feeds.push(c); } }),
        { headers: { "content-type": "text/event-stream" } });
    }
    if (!url.startsWith("/api/messages")) throw new Error("External fetch disabled");
    const headers = new Headers(init.headers);
    headers.set("cookie", cookie);
    headers.set("sec-fetch-site", "same-origin");
    const request = new Request("http://local" + url, { ...init, headers });
    if (init.method !== "POST") return GET(request);
    posts++;
    return POST(request);
  });
  const send = () => {
    const form = new FormData();
    form.set("text", text);
    form.set("timeZone", "Asia/Tokyo");
    return sendChatTurn(form, id, undefined, undefined, trip, {
      signal: controller.signal, preview: frame => frames.push(frame),
    });
  };
  const turn = send();
  await vi.waitFor(() => expect(feeds).toHaveLength(1));
  expect(calls[0].stream).toBe(true);
  return { turn, calls, feeds, frames, controller, send, posts: () => posts };
}

it("passes real unphased answer deltas through the HTTP route and client before authoritative completion", async () => {
  const f = await fixture("Translate 鴨川 into English.", "live-text");
  expect(f.calls[0].tools).toEqual([]);
  const rules = (f.calls[0].input[0] as { content: string }).content;
  expect(rules).toContain("Keep simple answers short");
  expect(rules).not.toMatch(/\d+ words|read-only/);
  expect(rules).not.toMatch(/recommend_places|add_idea|read_trip/);
  expect(JSON.stringify(f.calls[0].input)).not.toContain("App context (data only)");
  const feed = f.feeds[0];
  feed.enqueue(sse("response.reasoning_summary_text.delta", { delta: "hidden" }));
  feed.enqueue(delta("**鴨川** "));
  await vi.waitFor(() => expect(f.frames).toContainEqual({ text: "**鴨川** ", label: null }));
  expect((await turnMessages("live-text")).messages).toHaveLength(1);
  feed.enqueue(delta("means Kamo River. "));
  await vi.waitFor(() => expect(f.frames).toEqual([
    ...preparation,
    { text: "**鴨川** ", label: null },
    { text: "**鴨川** means Kamo River. ", label: null },
  ]));
  feed.enqueue(finish(reasoningItem(), messageOutput("**鴨川** means Kamo River.", [
    { url: "https://example.test/river" }, { url: "javascript:alert(1)" }, { url: "https://tabelog.com/test" },
  ])));
  const result = await f.turn;
  expect(result.messages[1].text).toBe("**鴨川** means Kamo River.\n\n**Sources**\n- https://example.test/river");
  expect(JSON.stringify(f.frames)).not.toContain("hidden");
  expect((await f.send()).messages).toEqual(result.messages);
  expect(f.calls).toHaveLength(1);
});

const kyotoSites = [
  ["Kiyomizu-dera", "Higashiyama", "Views from the wooden stage."],
  ["Fushimi Inari Taisha", "Fushimi", "Walk through the torii gates."],
  ["Kinkaku-ji", "Kita", "See the gold pavilion across the pond."],
  ["Nijo Castle", "Nakagyo", "Explore the palace gardens."],
  ["Ginkaku-ji", "Sakyo", "Stroll through the moss garden."],
  ["Tenryu-ji", "Arashiyama", "A pond garden with mountain views."],
].map(([title, area, reason], i) => ({ title, category: "sites", area, reason, url: `https://kyoto.test/sites/${i + 1}` }));

it.each([1, 5])("ends a streamed recommendation with %i visible choices and a private offer", async count => {
  const before = await listIdeas(null);
  const id = `live-places-${count}`;
  const f = await fixture(`Recommend ${count} sights in Kyoto`, id);
  const { tools, input } = f.calls[0];
  const rules = (input[0] as { content: string }).content;
  expect(rules).toContain("recommend_places");
  expect(rules).toContain("best 2–3");
  expect(rules).toContain("source link per place");
  expect(rules).not.toContain("add_idea");
  expect(tools.some(t => t.type === "web_search")).toBe(true);
  expect(tools.some(t => t.name === "add_idea")).toBe(false);
  expect(tools.find(t => t.name === "recommend_places")).toMatchObject({
    type: "function", parameters: { required: ["places"], properties: { places: { minItems: 1, maxItems: 5 } } },
  });

  const places = kyotoSites.slice(0, count);
  const intro = count === 5 ? "Allow time to travel between districts." : undefined;
  const call = functionCall("choices", "recommend_places", { intro, places });
  const feed = f.feeds[0];
  feed.enqueue(sse("response.function_call_arguments.delta", { item_id: "choices", delta: call.arguments }));
  feed.enqueue(sse("response.output_text.delta", { phase: "final_answer", delta: call.arguments }));
  feed.enqueue(finish(webSearchCall(), call));
  const reply = (await f.turn).messages[1];
  expect(f.calls).toHaveLength(1);
  expect(f.frames.filter(Boolean)).toEqual(preparation);
  expect(reply.actions).toEqual([]);
  expect(JSON.stringify(reply)).not.toMatch(/recommend_places|planRevision|"offer"|"places"/);
  expect(reply.text).not.toContain("{");
  expect(reply.text.match(/^\d+\. \*\*/gm)).toHaveLength(count);
  expect(reply.text.startsWith(intro ?? "1. **Kiyomizu-dera**")).toBe(true);
  for (const [i, place] of places.entries()) {
    expect(reply.text).toContain(`${i + 1}. **${place.title}** · sites · ${place.area}`);
    expect(reply.text).toContain(`${place.reason} [kyoto.test](${place.url})`);
  }
  expect(reply.text).toMatch(/backlog\?$/);
  expect((await turnMessages(id)).messages[1]).toEqual(reply);
  const [row] = await sql("select tool_results->0->'offer' as offer from chat_messages where id = $1", [reply.id]);
  expect(row.offer).toEqual({
    kind: "places",
    items: places.map(({ title, category, area }, i) => ({ id: i + 1, title, category, area })),
  });
  expect(await listIdeas(null)).toEqual(before);
});

it.each([0, 6])("rejects a streamed list of %i places without saving or retrying", async count => {
  const before = await listIdeas(null);
  const f = await fixture("Recommend sights in Kyoto", `live-invalid-places-${count}`);
  f.feeds[0].enqueue(finish(functionCall("invalid", "recommend_places", { places: kyotoSites.slice(0, count) })));
  const reply = (await f.turn).messages[1];
  expect(reply.text).toContain("Nothing was added");
  expect(reply.actions).toEqual([]);
  expect(f.calls).toHaveLength(1);
  expect(await listIdeas(null)).toEqual(before);
});

it("blocks a matching write when the stream also contains an unsolicited recommendation", async () => {
  const before = await listIdeas(null);
  const f = await fixture("Add Riverside stroll to the backlog", "live-mixed-places");
  const { input, tools } = f.calls[0];
  expect(tools.some(t => t.name === "add_idea")).toBe(true);
  expect(tools.some(t => t.name === "recommend_places")).toBe(false);
  expect((input[0] as { content: string }).content).not.toContain("recommend_places");
  f.feeds[0].enqueue(finish(
    functionCall("write", "add_idea", { title: "Riverside stroll", category: "sites" }),
    functionCall("unexpected", "recommend_places", { places: kyotoSites.slice(0, 1) }),
  ));
  const reply = (await f.turn).messages[1];
  expect(reply.text).toContain("Nothing was added");
  expect(reply.actions).toEqual([]);
  expect(f.calls).toHaveLength(1);
  expect(await listIdeas(null)).toEqual(before);
});

it("shows only verified tool status and never publishes a proposed change as a saved action", async () => {
  const f = await fixture("Add Riverside stroll", "live-review");
  const feed = f.feeds[0];
  feed.enqueue(delta("I saved it."));
  feed.enqueue(finish(functionCall("review", "add_idea", { title: "Riverside stroll", category: "sites", notes: "Extra" })));
  const reply = (await f.turn).messages[1];
  expect(reply.actions[0].kind).toBe("confirm-change");
  expect(reply.text).toMatch(/Nothing has been changed/);
  expect(f.frames.filter(Boolean)).toEqual(preparation);
  expect((await listIdeas(null)).some(idea => idea.title === "Riverside stroll")).toBe(false);
});

it("withholds a claimed change when the model skipped the write tool", async () => {
  const f = await fixture("Add Riverside stroll", "live-claim");
  f.feeds[0].enqueue(delta("I saved it."));
  f.feeds[0].enqueue(finish(messageOutput("I saved it.")));
  const reply = (await f.turn).messages[1];
  expect(reply.text).toContain("No trip change was made");
  expect(reply.actions).toEqual([]);
  expect(f.frames.filter(Boolean)).toEqual(preparation);
});

it("resets broken and sensitive previews and never retries inference", async () => {
  const f = await fixture("Hello", "live-secret");
  f.feeds[0].enqueue(delta("Good morning! "));
  f.feeds[0].enqueue(delta("API "));
  f.feeds[0].enqueue(delta("key: CANARY "));
  f.feeds[0].enqueue(finish(messageOutput("API key: CANARY")));
  const reply = (await f.turn).messages[1];
  expect(JSON.stringify([f.frames, reply])).not.toContain("CANARY");
  expect(f.frames.at(-1)).toBeNull();
  const broken = await fixture("Hello", "live-broken");
  broken.feeds[0].enqueue(delta("Partial text "));
  broken.feeds[0].close();
  const failure = await broken.turn;
  expect(failure.messages[1].text).toContain("couldn't reach Grok");
  expect(broken.frames.at(-1)).toBeNull();
  expect(broken.calls).toHaveLength(1);
});

it("detaches previews on trip switch and never replays the accepted turn", async () => {
  const f = await fixture("Hello", "live-abort");
  f.controller.abort();
  await expect(f.turn).rejects.toMatchObject({ name: "AbortError" });
  f.feeds[0].enqueue(delta("Private response "));
  f.feeds[0].enqueue(finish(messageOutput("Saved after disconnect")));
  await vi.waitFor(async () => expect((await turnMessages("live-abort")).messages).toHaveLength(2));
  expect(f.frames).toEqual(preparation);
  expect(f.posts()).toBe(1);
});

it("blocks late previews and persistence when trip access is revoked", async () => {
  const scope = currentTrip();
  const date = "2031-04-04";
  const trip = await createTrip(scope.user, { name: "Revocation", startDate: date, endDate: date });
  await runWithTrip({ ...scope, tripId: trip.id }, async () => {
    const f = await fixture("Hello", "live-revoked");
    const { tripId, user } = currentTrip();
    await sql("delete from trip_members where trip_id = $1 and user_id = $2", [tripId, user.id]);
    f.feeds[0].enqueue(delta("Private response "));
    f.feeds[0].enqueue(finish(messageOutput("Private response")));
    const result = await f.turn;
    expect(JSON.stringify([result, f.frames])).not.toContain("Private response");
    expect(await sql("select id from chat_messages where request_id = $1 and role = 'assistant'", ["live-revoked"])).toHaveLength(0);
  });
});

it("never revives a cleared chat on a delayed provider response", async () => {
  const f = await fixture("Hello", "live-clear");
  await clearPrivateChat();
  f.feeds[0].enqueue(delta("No longer visible "));
  f.feeds[0].enqueue(finish(messageOutput("This should not return")));
  expect((await f.turn).messages).toEqual([]);
  expect(f.frames.filter(Boolean)).toEqual(preparation);
  expect((await turnMessages("live-clear")).messages).toEqual([]);
});

it("keeps search and records available for fresh, personal and recommendation questions", () => {
  for (const text of ["Tell me about restaurants in Osaka", "What is the best sushi in Kyoto?", "When is our flight?",
    "What can we do before our next train?", "Tell me about nearby shrines", "What is a good coffee shop?"]) {
    expect(directAnswer(text)).toBe(false);
  }
});

it("compares local departures across zones and skips assignments, ambiguity and edits", () => {
  const now = Date.parse("2031-04-04T00:00Z");
  const flight = {
    id: "f", airline: "Test", flightNumber: "XX1", fromPlace: "TPE", toPlace: "KIX",
    departAt: "2031-04-04T10:00+08:00", arriveAt: null, travelers: "", confirmation: "private",
    notes: "", confirmationUrl: null, documents: [], updatedBy: null,
  };
  const earlier = { ...flight, id: "g", fromPlace: "HND", departAt: "2031-04-04T10:30+09:00" };
  const preview = (flights: typeof flight[], text = "When is my next flight?") =>
    departurePreview(text, { flights, trains: [] }, now);
  expect(preview([flight, earlier])).toBe("Journey · Next flight departure\n\n**10:30** · 2031-04-04 · Asia/Tokyo");
  expect(preview([flight, { ...earlier, departAt: "2031-04-04T11:00+09:00" }])).toBeUndefined();
  expect(preview([{ ...flight, travelers: "Aki" }])).toBeUndefined();
  expect(preview([{ ...flight, departAt: "2031-04-04T10:00+09:00" }])).toBeUndefined();
  expect(preview([flight], "When is my next flight? Move it.")).toBeUndefined();
});

it("previews a saved departure before inference finishes without exposing draft text or dropping tools", async () => {
  const scope = currentTrip();
  const date = "2031-04-04";
  const trip = await createTrip(scope.user, { name: "Rail", startDate: date, endDate: date });
  await runWithTrip({ ...scope, tripId: trip.id }, async () => {
    const actor = { name: "Traveler", via: "app" as const };
    await createTrain({ origin: "Kyoto Station", destination: "Tokyo", trainName: "private details", date, departTime: "12:00" }, actor);
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2031-04-04T00:59:30Z") });
    const f = await fixture("What time is my next train?", "live-departure");
    await vi.waitFor(() => expect(f.frames).toContainEqual({ text: "Journey · Next train departure\n\n**12:00** · 2031-04-04 · Asia/Tokyo", label: null }));
    expect(f.calls[0].tools.some(t => t.name === "read_trip")).toBe(true);
    expect(f.calls[0].tools.some(t => t.type === "web_search")).toBe(true);
    f.feeds[0].enqueue(delta("Unverified draft "));
    f.feeds[0].enqueue(sse("response.output_item.added", { item: { id: "answer", type: "message", phase: "final_answer" } }));
    f.feeds[0].enqueue(sse("response.output_text.delta", { item_id: "answer", delta: "At noon. " }));
    await vi.waitFor(() => expect(f.frames.at(-1)).toEqual({ text: "At noon. ", label: null }));
    expect(JSON.stringify(f.frames)).not.toMatch(/private details|Unverified/);
    f.feeds[0].enqueue(finish(messageOutput("At noon.")));
    expect((await f.turn).messages[1].text).toBe("At noon.");
    expect(f.calls).toHaveLength(1);

    await createTrain({ origin: "Taipei", destination: "Taoyuan", trainName: "Unknown zone", date, departTime: "11:00" }, actor);
    const missing = await fixture("When is my next train?", "live-uncertain");
    missing.feeds[0].enqueue(finish(messageOutput("Which train?")));
    await missing.turn;
    expect(missing.frames.filter(Boolean)).toEqual(preparation);
  });
});

it("bounds a restaurant search near two hotels without losing place choices or trip preferences", async () => {
  const scope = currentTrip();
  const trip = await createTrip(scope.user, { name: "Test", startDate: "2031-04-04", endDate: "2031-04-15" });
  await runWithTrip({ ...scope, tripId: trip.id }, async () => {
    const actor = { name: "Traveler", via: "app" as const };
    const { value: city } = await createCity({ name: "Tokyo", timeZone: "Asia/Tokyo", startDate: "2031-04-04", endDate: "2031-04-15" }, actor);
    for (const [name, checkIn, checkOut] of [["Park Inn Ueno", "2031-04-04", "2031-04-07"], ["Harbor Inn Ginza", "2031-04-12", "2031-04-15"]]) {
      await createStay({ cityId: city.id, name, checkIn, checkOut, notes: "PRIVATE_NOTE",
        confirmationUrl: "https://example.test/PRIVATE_CODE" }, actor);
    }
    await createTrain({ origin: "Tokyo", destination: "Kyoto", trainName: "Hikari", date: "2031-04-07", departTime: "12:00" }, actor);
    await createIdea({ cityId: city.id, category: "food", title: "Station grill" }, actor);
    await shareTripFact("Avoid shellfish.");
    const question = "What are your top recommendations for hamburg in Tokyo. Ideally near my hotels";
    const failed = await fixture(question, "near-timeout");
    failed.feeds[0].error(new DOMException("Timed out", "TimeoutError"));
    const failure = (await failed.turn).messages[1];
    expect(failure.text).toContain("couldn't reach Grok");
    expect(failed.calls).toHaveLength(1);
    const f = await fixture(question, "near-stays");
    const retryContent = f.calls[0].input.map(item => (item as { content: string }).content);
    expect(retryContent.filter(text => text === question)).toHaveLength(1);
    expect(retryContent).not.toContain(failure.text);
    expect((await turnMessages("near-timeout")).messages[1].text).toBe(failure.text);
    const req = f.calls[0];
    if (process.env.CHAT_COMPARE_DRY_RUN === "1") console.info("Restaurant fixture", {
      bytes: Buffer.byteLength(JSON.stringify(req)), tools: req.tools.length, turns: req.max_turns,
    });
    const raw = JSON.stringify({
      places: [{ title: "Park Grill", area: "Ueno", category: "food", reason: "Hamburg steak.", url: "https://example.test/grill" }],
    });
    f.feeds[0].enqueue(sse("response.output_text.delta", { phase: "final_answer", delta: "{" }));
    f.feeds[0].enqueue(sse("response.output_text.delta", { phase: "final_answer", delta: raw.slice(1) }));
    f.feeds[0].enqueue(finish(webSearchCall(), messageOutput(raw)));
    const result = await f.turn;
    expect(f.calls).toHaveLength(1);
    expect(result.messages[1].text).toContain("1. **Park Grill**");
    expect(JSON.stringify(f.frames)).not.toContain("Park Grill");
    expect(result.messages[1].actions).toEqual([]);
    expect((await listIdeas(null)).map(i => i.title)).toEqual(["Station grill"]);
    const prompt = JSON.stringify(req.input);
    for (const value of ["Park Inn Ueno", "Harbor Inn Ginza", "Station grill", "Avoid shellfish."]) expect(prompt).toContain(value);
    expect(prompt).not.toMatch(/PRIVATE_|Hikari|read_trip|read_documents|read_weather/);
    expect(req.tools.map(t => t.name ?? t.type)).toEqual(["web_search", "recommend_places"]);
    expect(req.max_turns).toBe(2);
    const mixed = await fixture("Recommend restaurants near my hotels in Tokyo before our next train", "near-mixed");
    mixed.feeds[0].enqueue(finish(messageOutput("Check the train.")));
    await mixed.turn;
    expect(mixed.calls[0].tools.some(t => t.name === "read_trip")).toBe(true);
    expect(mixed.calls[0].max_turns).toBe(4);
  });
});

it("supplies a preference-ranked local window only on relevant turns and keeps itinerary tools", async () => {
  const scope = currentTrip();
  const date = "2031-04-04";
  const trip = await createTrip(scope.user, { name: "Test", startDate: date, endDate: date });
  await runWithTrip({ ...scope, tripId: trip.id }, async () => {
    const actor = { name: "Traveler", via: "app" as const };
    const { value: city } = await createCity({ name: "Kyoto", timeZone: "Asia/Tokyo", startDate: date, endDate: date }, actor);
    await createTrain({ origin: "Kyoto Station", destination: "Tokyo", trainName: "Hikari", date, departTime: "12:00" }, actor);
    await createIdea({ cityId: city.id, category: "coffee", title: "Station café" }, actor);
    await shareTripFact("We like coffee.");
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2031-04-04T00:59:30Z"));
    const f = await fixture("What can we do before our next train?", "live-gap");
    const prompt = JSON.stringify(f.calls[0].input);
    expect(prompt).toMatch(/Schedule window.*12:00 Asia.Tokyo.*120 min maximum.*Station café/);
    expect(prompt).toContain("Starting point unknown");
    expect(f.calls[0].tools).toContainEqual(expect.objectContaining({ type: "web_search" }));
    expect(f.calls[0].tools.some(t => t.name === "add_idea")).toBe(false);
    f.feeds[0].enqueue(delta("Unverified draft "));
    f.feeds[0].enqueue(finish(reasoningItem(), functionCall("lookup", "read_trip", {})));
    await vi.waitFor(() => expect(f.feeds).toHaveLength(2));
    expect(f.frames).toContainEqual({ text: "", label: "Checking itinerary" });
    expect(JSON.stringify(f.calls[1].input)).toContain("function_call_output");
    f.feeds[1].enqueue(sse("response.output_item.added", { item: { id: "search", type: "web_search_call" } }));
    f.feeds[1].enqueue(sse("response.output_item.done", { item: { id: "search", type: "web_search_call" } }));
    f.feeds[1].enqueue(sse("response.output_item.added", { item: { id: "answer", type: "message", phase: "final_answer" } }));
    f.feeds[1].enqueue(sse("response.output_text.delta", { item_id: "answer", delta: "Leave a boarding margin. " }));
    await vi.waitFor(() => expect(f.frames).toContainEqual({ text: "Leave a boarding margin. ", label: null }));
    expect(f.frames).toContainEqual({ text: "", label: "Researching" });
    expect(JSON.stringify(f.frames)).not.toMatch(/Unverified|enc-keep|lookup/);
    f.feeds[1].enqueue(finish(messageOutput("Leave a boarding margin.")));
    expect((await f.turn).messages[1].actions).toEqual([]);
    const ordinary = await fixture("Hello", "ordinary");
    expect(JSON.stringify(ordinary.calls[0].input)).not.toContain("Schedule window");
    ordinary.feeds[0].enqueue(finish(messageOutput("Hello")));
    await ordinary.turn;
  });
});

it("blocks a split unsupported progress claim in both preview and persisted answer", async () => {
  const f = await fixture("The other three hikes you just mentioned", "live-progress-claim");
  const feed = f.feeds[0];
  feed.enqueue(sse("response.output_item.added", { item: { id: "answer", type: "message", phase: "final_answer" } }));
  feed.enqueue(sse("response.output_text.delta", { item_id: "answer", delta: "Add" }));
  feed.enqueue(sse("response.output_text.delta", { item_id: "answer", delta: "ing three hikes now." }));
  feed.enqueue(finish(messageOutput("Adding three hikes now.")));
  const result = (await f.turn).messages[1];
  expect(result.text).toContain("No trip change");
  expect(result.actions).toEqual([]);
  expect(JSON.stringify(f.frames)).not.toContain("Adding");
});

it.each(["literal", "escaped", "entities"])("renders Grok's Sapporo pseudo-tag as a card without streaming its markup (%s)", async encoding => {
  const before = await listIdeas(null);
  const f = await fixture("Hey there - is there a beams, nbhd, or wtaps in sapporo", "sapporo-" + encoding);
  const places = [
    ["BEAMS Sapporo", "Chuo-ku, Sapporo", "Main Odori-area store, with women's on 1F and men's on 2F. Open 11:00–20:00, seven days.", "https://www.beams.co.jp/shop/sp/"],
    ["BEAMS Sapporo Stellar Place", "Sapporo Station, Sapporo", "Station-connected East B1F shop, easiest if you are coming off the airport train or subway.", "https://www.beams.co.jp/shop/stellar/"],
    ["FIGURE SAPPORO", "Susukino, Sapporo", "Select shop in NORBESA that regularly stocks NEIGHBORHOOD and WTAPS. No brand flagship in the city.", "https://figure-online.net/"],
  ].map(([title,area,reason,url]) => ({ title, area, reason, url, category: "sites" }));
  const json = JSON.stringify(places);
  const attr = encoding === "escaped" ? JSON.stringify(json).slice(1,-1) : encoding === "entities" ? json.replaceAll('"', "&quot;") : json;
  const intro = "BEAMS has two Sapporo stores. There is no official NEIGHBORHOOD or WTAPS shop; FIGURE SAPPORO in Susukino stocks both as an authorized dealer. Hours are typically 11:00–20:00.";
  const tag = '<grok type="recommend_places" intro="' + intro + '" places="' + attr + '" />';
  const feed = f.feeds[0];
  for (const part of ["<", "gr", "ok ", tag.slice(6, 64), tag.slice(64)]) {
    feed.enqueue(sse("response.output_text.delta", { phase: "final_answer", delta: part }));
  }
  feed.enqueue(finish(webSearchCall(), messageOutput(tag, [{ url: places[2].url }])));
  const answer = (await f.turn).messages[1];
  expect(JSON.stringify(f.frames)).not.toMatch(/grok|recommend_places|intro=|places=|FIGURE/);
  expect(answer.text).toContain(intro);
  expect(answer.text).not.toMatch(/<grok|recommend_places|places=|intro=/);
  expect(answer.placeReview?.items.map(p => p.title)).toEqual(places.map(p => p.title));
  expect(answer.placeReview?.items.map(p => p.url)).toEqual([undefined, undefined, places[2].url]);
  expect((await turnMessages("sapporo-" + encoding)).messages[1]).toEqual(answer);
  expect(f.calls).toHaveLength(1);
  expect(await listIdeas(null)).toEqual(before);
});

it.each([
  '<grok type="recommend_places" places="[{"title":"cut off',
  '<grok type="add_idea" title="Not authorized" />',
  'Here you go. <grok type="recommend_places" places="[]" />',
  '<grok type="recommend_places" places="[]" /><grok type="add_idea" />',
])("does not print or execute incomplete, mixed or unrelated tags (%#)", async tag => {
  const before = await listIdeas(null);
  const f = await fixture("Find some Sapporo shops", "bad-tag-" + tag.length);
  f.feeds[0].enqueue(sse("response.output_text.delta", { phase: "final_answer", delta: tag }));
  f.feeds[0].enqueue(finish(webSearchCall(), messageOutput(tag)));
  const answer = (await f.turn).messages[1];
  expect(answer.text).toContain("Nothing was added");
  expect(JSON.stringify([f.frames, answer])).not.toMatch(/<grok|recommend_places|add_idea/);
  expect(answer.placeReview).toBeUndefined();
  expect(answer.actions).toEqual([]);
  expect(f.calls).toHaveLength(1);
  expect(await listIdeas(null)).toEqual(before);
});

it("answers the Akasaka nearest-branch question separately from an optional one-place card", async () => {
  const scope = currentTrip();
  const trip = await createTrip(scope.user, { name: "Tokyo", startDate: "2031-04-04", endDate: "2031-04-15" });
  await runWithTrip({ ...scope, tripId: trip.id }, async () => {
    const actor = { name: "Traveler", via: "app" as const };
    const { value: city } = await createCity({ name: "Tokyo", timeZone: "Asia/Tokyo", startDate: "2031-04-04", endDate: "2031-04-15" }, actor);
    await createStay({ cityId: city.id, name: "Example Inn Akasaka", checkIn: "2031-04-04", checkOut: "2031-04-07", notes: "PRIVATE_NOTE" }, actor);
    await createIdea({ cityId: city.id, category: "food", title: "PRIVATE_BACKLOG" }, actor);
    const question = "What’s the closest yakiniku like to my hotel in Akasaka";
    const timeout = await fixture(question, "closest-timeout");
    timeout.feeds[0].error(new DOMException("Timed out", "TimeoutError"));
    const failure = (await timeout.turn).messages[1];
    expect(failure.text).toContain("google.com/maps/search/?api=1&query=yakiniku%20like%20Akasaka");
    expect(failure.text).not.toContain("Example Inn");
    expect(failure.placeReview).toBeUndefined();
    expect(timeout.calls).toHaveLength(1);

    const f = await fixture(question, "closest-branch");
    const req = f.calls[0];
    expect(req.tools.map(t => t.type)).toEqual(["web_search"]);
    expect(req.max_turns).toBe(2);
    expect(req).toMatchObject({text: {format: {name: "nearest_place", strict: true}}});
    const context = JSON.stringify(req.input);
    expect(context).toContain("Example Inn Akasaka");
    expect(context).not.toMatch(/PRIVATE_|recommend_places|couldn’t verify/);
    const answer = "The Akasaka branch closed. Try Yakiniku Like Shimbashi.";
    const place = { title: "Yakiniku Like Shimbashi", category: "food", area: "Shimbashi, Tokyo" };
    const raw = JSON.stringify({answer, place});
    f.feeds[0].enqueue(sse("response.output_text.delta", {phase: "final_answer", delta: raw}));
    f.feeds[0].enqueue(finish(webSearchCall(), messageOutput(raw, [{url: "https://example.test/directory"}])));
    const result = (await f.turn).messages[1];
    expect(JSON.stringify(f.frames)).not.toContain("Shimbashi");
    expect(result.text).toContain(answer);
    expect(result.text).toContain("https://example.test/directory");
    expect(result.placeReview).toEqual({items:[{...place, id:1}], selected:[1], date:null});
    expect(f.calls).toHaveLength(1);
    const follow = await fixture("What's the nearest coffee shop to my hotel?", "closest-unclear");
    const clarification = "Which hotel should I use?";
    follow.feeds[0].enqueue(finish(messageOutput(JSON.stringify({answer: clarification, place:null}))));
    expect((await follow.turn).messages[1].text).toBe(clarification);
    const broken = await fixture(question, "closest-malformed");
    broken.feeds[0].enqueue(finish(webSearchCall(), messageOutput(JSON.stringify({answer, place:{ title:"Wrong" }}))));
    const safe = (await broken.turn).messages[1];
    expect(safe.text).toBe(answer);
    expect(safe.placeReview).toBeUndefined();
    const mixed = await fixture(question + " before my train", "closest-full-trip");
    expect(mixed.calls[0].tools.some(t => t.name === "read_trip")).toBe(true);
    mixed.feeds[0].enqueue(finish(messageOutput("Check the departure time.")));
    await mixed.turn;
    expect((await listIdeas(null)).map(i => i.title)).toEqual(["PRIVATE_BACKLOG"]);
  });
});

it("keeps prose around provider citation markup and keeps the source", async () => {
  const f = await fixture("Is the Akasaka branch open?", "citation-guard");
  const answer = 'The branch closed.<grok type="render_inline_citation" citation_id="2" /> Check the directory.';
  f.feeds[0].enqueue(finish(webSearchCall(), messageOutput(answer, [{url:"https://example.test/shop"}])));
  expect((await f.turn).messages[1].text).toBe("The branch closed. Check the directory.\n\n**Sources**\n- https://example.test/shop");
});

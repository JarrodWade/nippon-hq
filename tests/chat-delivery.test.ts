import { afterEach, expect, it, vi } from "vitest";
import { openChatStream } from "../src/components/chat-stream-reader";
import { sendChatTurn } from "../src/components/chat-wait";

const user = { role: "user", requestId: "one", text: "東京" };
const pending = { messages: [user], pending: true };
const completed = { messages: [user, { role: "assistant", requestId: "one", text: "Saved" }], pending: false };
const sleep = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));

function stream(ms: number, drop = false) {
  return new Response(new ReadableStream({
    start(controller) {
      const bytes = new TextEncoder().encode(JSON.stringify(pending) + "\n");
      // Split a multi-byte character across chunks.
      controller.enqueue(bytes.slice(0, bytes.indexOf(230) + 1));
      controller.enqueue(bytes.slice(bytes.indexOf(230) + 1));
      setTimeout(() => drop ? controller.error(new Error("Lost connection")) : controller.close(), ms);
    },
  }), { headers: { "content-type": "application/x-ndjson" } });
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

it("benchmarks delivery after acknowledgement against the release's 1s serial polls", async () => {
  vi.useFakeTimers();
  const samples: { baseline: number; elapsed: number; oldReads: number; reads: number }[] = [];
  // Mock elapsed time from ACK to commit, one-way signal and GET round trip.
  // Both modes see the same snapshot taken halfway through each GET.
  for (const rtt of [60, 240]) {
    for (const commit of [80, 420, 980, 1050, 1640, 2500, 3950, 7200, 12100, 20100]) {
      let baseline = 0;
      let oldReads = 0;
      do {
        baseline += 1000 + rtt;
        oldReads++;
      } while (baseline - rtt / 2 < commit);
      const start = Date.now();
      let reads = 0;
      vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
        if (init.method === "POST") return stream(commit + rtt / 2);
        reads++;
        await sleep(rtt);
        return Response.json(Date.now() - start - rtt / 2 >= commit ? completed : pending);
      });
      const turn = sendChatTurn(new FormData(), "one").then(result => ({ result, elapsed: Date.now() - start }));
      await vi.runAllTimersAsync();
      const { result, elapsed } = await turn;
      expect(result).toEqual(completed);
      samples.push({ baseline, elapsed, oldReads, reads });
    }
  }
  const mean = (key: keyof typeof samples[number]) => samples.reduce((sum, row) => sum + row[key], 0) / samples.length;
  console.info("Synthetic delivery", { n: samples.length, beforeMs: mean("baseline"), afterMs: mean("elapsed"),
    oldReads: mean("oldReads"), reads: mean("reads") });
  expect(mean("elapsed")).toBeLessThan(mean("baseline"));
  expect(mean("reads")).toBeLessThan(mean("oldReads"));
});

it("pauses hidden reads and checks immediately on iPhone-style foreground resume", async () => {
  vi.useFakeTimers();
  const page = Object.assign(new EventTarget(), { visibilityState: "visible" });
  vi.stubGlobal("document", page);
  const fetcher = vi.fn(async (_url: string, init: RequestInit) =>
    init.method === "POST" ? stream(400) : Response.json(completed));
  vi.stubGlobal("fetch", fetcher);
  const turn = sendChatTurn(new FormData(), "one");
  await vi.advanceTimersByTimeAsync(100);
  page.visibilityState = "hidden";
  page.dispatchEvent(new Event("visibilitychange"));
  await vi.advanceTimersByTimeAsync(5000);
  expect(fetcher).toHaveBeenCalledTimes(1);
  page.visibilityState = "visible";
  page.dispatchEvent(new Event("visibilitychange"));
  await vi.advanceTimersByTimeAsync(0);
  expect(await turn).toEqual(completed);
  expect(fetcher).toHaveBeenCalledTimes(2);
});

it("recovers from a broken stream and a failed read without repeating a POST", async () => {
  vi.useFakeTimers();
  const accepted = vi.fn();
  const methods: string[] = [];
  vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
    methods.push(init.method ?? "GET");
    if (init.method === "POST") return stream(50, true);
    if (methods.length === 2) throw new TypeError("Load failed");
    return Response.json(completed);
  });
  const preview = vi.fn();
  const turn = sendChatTurn(new FormData(), "one", accepted, undefined, undefined, {
    signal: new AbortController().signal, preview,
  });
  await vi.runAllTimersAsync();
  expect(await turn).toEqual(completed);
  expect(accepted).toHaveBeenCalledWith([user]);
  expect(preview.mock.calls).toEqual([[{ text: "", label: "Checking for a reply" }]]);
  expect(methods).toEqual(["POST", "GET", "GET"]);
});

it("rejects unrelated and arbitrary stages, keeps usable text and honors safety resets", async () => {
  const events = [
    { type: "status", label: "Checking weather", requestId: "older" },
    ...["secret text", "__proto__", ["Researching"], "Trip updated", "Checking for a reply", "Reading documents"]
      .map(label => ({ type: "status", label })),
    { type: "schedule", text: "12:00" },
    { type: "status", label: "Preparing a reply" },
    { type: "delta", text: " " },
    { type: "delta", text: "Noon." },
    { type: "status", label: null },
    { type: "status", label: "Researching" },
    { type: "reset" },
    { type: "status", label: "Checking weather" },
  ];
  const body = [pending, ...events.map(event => ({ requestId: "one", ...event }))];
  const stream = await openChatStream(new Response(body.map(frame => JSON.stringify(frame) + "\n").join("")));
  const frames: unknown[] = [];
  await stream.consume("one", frame => frames.push(frame));
  expect(frames).toEqual([
    { text: "", label: "Reading documents" },
    { text: "12:00", label: null },
    { text: " Noon.", label: null },
    null,
    { text: "", label: "Checking weather" },
  ]);
});

it("checks a legacy JSON response early, then backs off without overlapping reads", async () => {
  vi.useFakeTimers();
  const start = Date.now();
  const checks: number[] = [];
  vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
    if (init.method === "POST") return Response.json(pending);
    checks.push(Date.now() - start);
    await sleep(50);
    return Response.json(checks.length < 4 ? pending : completed);
  });
  const turn = sendChatTurn(new FormData(), "one");
  await vi.runAllTimersAsync();
  expect(await turn).toEqual(completed);
  expect(checks).toEqual([250, 950, 2000, 3550]);
});

it("stops after membership loss without showing a reply or retrying the write", async () => {
  vi.useFakeTimers();
  const fetcher = vi.fn(async (_url: string, init: RequestInit) => init.method === "POST"
    ? stream(100) : Response.json({ error: "Trip not found" }, { status: 404 }));
  vi.stubGlobal("fetch", fetcher);
  const turn = sendChatTurn(new FormData(), "one");
  await vi.runAllTimersAsync();
  expect(await turn).toEqual(pending);
  expect(fetcher).toHaveBeenCalledTimes(2);
});

it("interrupts a stalled progress read after EOF without retrying the POST", async () => {
  vi.useFakeTimers();
  vi.stubEnv("NEXT_PUBLIC_CHAT_TIMINGS", "1");
  const log = vi.spyOn(console, "info").mockImplementation(() => {});
  const start = Date.now();
  let posts = 0;
  const reads: number[] = [];
  vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
    if (init.method === "POST") {
      posts++;
      const response = stream(1500);
      response.headers.set("x-chat-measure", "1");
      return response;
    }
    reads.push(Date.now() - start);
    if (reads.length === 1) {
      return new Promise<Response>((_, reject) => {
        init.signal!.addEventListener("abort", () => reject(new Error("stalled")));
      });
    }
    await sleep(60);
    return Response.json(completed);
  });
  const turn = sendChatTurn(new FormData(), "one");
  await vi.advanceTimersByTimeAsync(1860);
  expect(reads).toEqual([1000, 1800]);
  expect(await turn).toEqual(completed);
  expect(posts).toBe(1);
  expect(log.mock.calls).toEqual([["chat.delivery", { ackMs: 0, totalMs: 1860, polls: 2 }]]);
  expect(vi.getTimerCount()).toBe(0);
});

it("does not log or start local timing without the authenticated pilot response header", async () => {
  vi.stubEnv("NEXT_PUBLIC_CHAT_TIMINGS", "1");
  const log = vi.spyOn(console, "info").mockImplementation(() => {});
  const measure = vi.fn();
  vi.stubGlobal("fetch", async (_url: string, init: RequestInit) =>
    init.method === "POST" ? stream(5) : Response.json(completed));
  await sendChatTurn(new FormData(), "one", undefined, undefined, null, {
    signal: new AbortController().signal, preview: () => {}, measure,
  });
  expect(log).not.toHaveBeenCalled();
  expect(measure).not.toHaveBeenCalled();
});

it("keeps a healthy in-flight read when the signal arrives first", async () => {
  vi.useFakeTimers();
  const fetcher = vi.fn(async (_url: string, init: RequestInit) => {
    if (init.method === "POST") return stream(1040);
    await sleep(160);
    expect(init.signal!.aborted).toBe(false);
    return Response.json(completed);
  });
  vi.stubGlobal("fetch", fetcher);
  const turn = sendChatTurn(new FormData(), "one");
  await vi.runAllTimersAsync();
  expect(await turn).toEqual(completed);
  expect(fetcher).toHaveBeenCalledTimes(2);
});

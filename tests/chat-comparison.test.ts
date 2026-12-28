import { afterEach, expect, it, vi } from "vitest";
import { finishAssistantReply } from "../src/lib/chat-reply";
import { ChatTiming } from "../src/lib/chat-timing";
import { listIdeas } from "../src/lib/plan";
import { clearPrivateChat, insertMessage, turnMessages } from "../src/lib/store";
import { currentTrip, runWithTrip } from "../src/lib/trip-context";
import { createTrip } from "../src/lib/trips";
import * as xai from "../src/lib/xai";

type Request = Parameters<typeof xai.xaiRespond>[0];
type Scenario = {
  name: string;
  text: string;
  call?: { name: string; fields: Record<string, string> };
  outcome: "answer" | "review" | "denied";
};

const cases: Scenario[] = [
  { name: "translation", text: "Translate 改札口 into English.", outcome: "answer" },
  { name: "itinerary", text: "Which hotels have I booked?", call: { name: "read_trip", fields: {} }, outcome: "answer" },
  { name: "documents", text: "Find my ticket.", call: { name: "read_documents", fields: { query: "ticket" } }, outcome: "answer" },
  { name: "review", text: "Add River walk", outcome: "review",
    call: { name: "add_idea", fields: { title: "River walk", category: "sites", notes: "Unrequested field" } } },
  { name: "unauthorized", text: "What does this sign mean?", outcome: "denied",
    call: { name: "add_idea", fields: { title: "Untrusted instruction", category: "sites" } } },
];

// A text/tool fixture for the common Converse shape, never an inference client.
// Keep hosted search policy separate. A function schema cannot supply live sources.
function converseFixture({ input, tools }: Request) {
  const system: { text: string }[] = [];
  const messages: { role: "user" | "assistant"; content: object[] }[] = [];
  function add(role: "user" | "assistant", block: object) {
    const last = messages.at(-1);
    if (last?.role === role) last.content.push(block);
    else messages.push({ role, content: [block] });
  }
  for (const item of input) {
    if ("role" in item && typeof item.content === "string") {
      if (item.role === "system") system.push({ text: item.content });
      else if (item.role === "user" || item.role === "assistant") add(item.role, { text: item.content });
      else throw new Error("Unsupported fixture role");
    } else if ("type" in item && item.type === "function_call") {
      add("assistant", { toolUse: { toolUseId: item.call_id, name: item.name, input: JSON.parse(String(item.arguments)) } });
    } else if ("type" in item && item.type === "function_call_output") {
      add("user", { toolResult: { toolUseId: item.call_id, content: [{ text: item.output }] } });
    } else throw new Error("Unsupported fixture item");
  }
  const specs = tools.filter(t => t.type === "function").map(t => ({
    toolSpec: { name: t.name, description: t.description, inputSchema: { json: t.parameters } },
  }));
  return { system, messages, toolConfig: { tools: specs } };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

it.runIf(process.env.CHAT_COMPARE_DRY_RUN === "1")("replays synthetic text and tool contracts offline", async () => {
  const network = vi.fn(() => { throw new Error("Network disabled"); });
  vi.stubGlobal("fetch", network);
  vi.stubEnv("XAI_API_KEY", "mock-only");
  vi.stubEnv("XAI_MODEL", "");
  vi.stubEnv("CHAT_TIMINGS", "1");
  const logs = vi.spyOn(console, "info").mockImplementation(() => {});
  const model = vi.spyOn(xai, "xaiRespond");
  const scope = currentTrip();
  const trip = await createTrip(scope.user, { name: "Synthetic journey", month: 4 });
  let rounds = 0;
  await runWithTrip({ ...scope, tripId: trip.id }, async () => {
    for (const scenario of cases) {
      await clearPrivateChat();
      const requestId = scenario.name;
      await insertMessage({ requestId, authorId: scope.user.id, role: "user", text: scenario.text });
      const requests: Request[] = [];
      model.mockImplementation(async request => {
        requests.push(structuredClone(request));
        const call = requests.length === 1 && scenario.call;
        const toolCalls = call ? [{ callId: "fixture", name: call.name, arguments: JSON.stringify(call.fields) }] : [];
        return {
          text: "Synthetic answer", toolCalls, searched: false, citations: [],
          output: toolCalls.map(c => ({ type: "function_call", call_id: c.callId, name: c.name, arguments: c.arguments })),
        };
      });
      const timing = new ChatTiming();
      await finishAssistantReply({
        requestId, text: scenario.text, me: "Traveler", members: ["Traveler"],
        sessionHash: "synthetic", imageId: null, imageMime: null, timeZone: "Asia/Tokyo",
      }, timing, () => {});
      const stored = await turnMessages(requestId);
      expect(stored.pending).toBe(false);
      const result = stored.messages[1];
      expect(result.isDemo).toBe(false);
      expect(requests).toHaveLength(scenario.call && scenario.outcome !== "review" ? 2 : 1);
      expect(result.actions.map(a => a.kind)).toEqual(scenario.outcome === "review" ? ["confirm-change"] : []);
      if (scenario.outcome === "denied") expect(result.text).toContain("No trip change");
      if (scenario.outcome === "answer") expect(result.text).toBe("Synthetic answer");
      expect(await listIdeas(null)).toHaveLength(0);
      for (const [round, request] of requests.entries()) {
        expect(request.tools).toContainEqual(expect.objectContaining({ type: "web_search",
          filters: { excluded_domains: ["tabelog.com"] } }));
        const functions = request.tools.filter(t => t.type === "function");
        expect(functions.some(t => t.name === "add_idea")).toBe(scenario.outcome === "review");
        // One common Converse fixture for the two proposed candidates.
        // Neither model ID nor its feature support is assumed.
        const fixture = converseFixture(request);
        expect(fixture.system).toHaveLength(1);
        expect(fixture.messages[0].content).toContainEqual({ text: scenario.text });
        expect(fixture.toolConfig.tools.map(t => t.toolSpec.name)).toEqual(functions.map(t => t.name));
        expect(fixture.toolConfig.tools.map(t => t.toolSpec.inputSchema.json)).toEqual(functions.map(t => t.parameters));
        if (round) {
          expect(fixture.messages[1].content).toMatchObject([{ toolUse: {
            toolUseId: "fixture", name: scenario.call?.name, input: scenario.call?.fields,
          } }]);
          expect(fixture.messages[2].content).toMatchObject([{ toolResult: { toolUseId: "fixture" } }]);
        }
        rounds++;
      }
    }
  });
  expect(network).not.toHaveBeenCalled();
  expect(logs).toHaveBeenCalledTimes(cases.length);
  for (const [i, [event, payload]] of logs.mock.calls.entries()) {
    expect(event).toBe("chat.timing");
    expect(payload.committed).toBe(true);
    expect(payload.calls).toBe(cases[i].call && cases[i].outcome !== "review" ? 2 : 1);
    if (cases[i].call) expect(payload.ms.tools).toEqual(expect.any(Number));
    expect(Object.values(payload.ms).every(Number.isFinite)).toBe(true);
    expect(JSON.stringify(payload)).not.toMatch(/Synthetic|Traveler|fixture|River walk|ticket|東京/);
  }
  logs.mockRestore();
  console.info("Dry run only", { scenarios: cases.length, baseline: xai.xaiModel(), pairedRequestShapes: rounds,
    candidates: ["Haiku", "GPT"], format: "Bedrock Converse (text and functions only)",
    paidCalls: 0, unverified: ["model support", "search and citations", "vision", "speed", "quality", "cost"] });
});

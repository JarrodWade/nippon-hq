import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { afterEach, describe, expect, it } from "vitest";
import type { ExpensePayload } from "../src/lib/contract";
import { formatPaymentNote, requestIdFor, sendToTracker } from "../src/lib/tracker";

const payload: ExpensePayload = {
  schema: "nippon-hq.expense.v1",
  id: "11111111-1111-4111-8111-111111111111",
  trip: "Nippon V3",
  description: "Dinner at Ramiro",
  merchant: { name: "Ramiro", originalName: "" },
  date: "2027-05-03",
  paidBy: "Ana",
  participants: ["Ana", "Joel"],
  splits: [
    { name: "Ana", jpy: 2275, usd: 22.75 },
    { name: "Joel", jpy: 2275, usd: 22.75 },
  ],
  lineItems: [],
  taxJpy: 0,
  totalJpy: 4550,
  totalUsd: 45.5,
  fx: { rate: 0.01, source: "test", asOf: "2026-12-22", isFallback: true },
  notes: "",
  submittedBy: "Ana",
  createdAt: "2026-12-22T00:00:00.000Z",
};

type Handler = (req: IncomingMessage, body: string, res: ServerResponse) => void;

async function withServer(handler: Handler): Promise<{ url: string; close: () => Promise<void> }> {
  const server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c) => chunks.push(c as Buffer));
    req.on("end", () => handler(req, Buffer.concat(chunks).toString("utf8"), res));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("no port");
  return {
    url: `http://127.0.0.1:${address.port}/notes`,
    close: () => new Promise((resolve, reject) => server.close((err) => (err ? reject(err) : resolve()))),
  };
}

describe("payment note text", () => {
  it("writes date, what, full amount, currency, and who paid", () => {
    expect(formatPaymentNote(payload)).toBe("2027-05-03 Dinner at Ramiro with Joel 4550 JPY, Ana paid");
  });

  it("keeps the same request_id for the same expense text", () => {
    const text = formatPaymentNote(payload);
    expect(requestIdFor(payload.id, text)).toBe(requestIdFor(payload.id, text));
    expect(requestIdFor(payload.id, text)).toMatch(/^[A-Za-z0-9._:-]{1,100}$/);
    expect(requestIdFor(payload.id, `${text} extra`)).not.toBe(requestIdFor(payload.id, text));
  });
});

describe("notes endpoint client", () => {
  afterEach(() => {
    delete process.env.NOTES_URL;
  });

  it("treats 202 pending_review and 200 already_received as done", async () => {
    let calls = 0;
    const stub = await withServer((_req, _body, res) => {
      calls += 1;
      if (calls === 1) {
        res.writeHead(202, { "content-type": "application/json" });
        res.end(JSON.stringify({ id: "n1", status: "pending_review", duplicate: false }));
        return;
      }
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ id: "n1", status: "already_received", duplicate: true }));
    });
    process.env.VITEST = "true";
    process.env.NOTES_URL = stub.url;
    await sendToTracker(payload, "vpt_test_token_1");
    await sendToTracker(payload, "vpt_test_token_1");
    expect(calls).toBe(2);
    await stub.close();
  });

  it("retries 5xx with the same request_id and waits Retry-After on 429", async () => {
    const ids: string[] = [];
    const waits: number[] = [];
    let calls = 0;
    const stub = await withServer((_req, body, res) => {
      calls += 1;
      ids.push((JSON.parse(body) as { request_id: string }).request_id);
      if (calls === 1) {
        res.writeHead(503, { "content-type": "application/json" });
        res.end(JSON.stringify({ error: { code: "server_error", message: "busy" } }));
        return;
      }
      if (calls === 2) {
        res.writeHead(429, { "content-type": "application/json", "retry-after": "2" });
        res.end(JSON.stringify({ error: { code: "rate_limited", message: "slow down" } }));
        return;
      }
      res.writeHead(202, { "content-type": "application/json" });
      res.end(JSON.stringify({ id: "n1", status: "pending_review", duplicate: false }));
    });
    process.env.VITEST = "true";
    process.env.NOTES_URL = stub.url;
    await sendToTracker(payload, "vpt_test_token_1", {
      sleep: async (ms) => {
        waits.push(ms);
      },
    });
    expect(calls).toBe(3);
    expect(new Set(ids).size).toBe(1);
    expect(waits).toEqual([250, 2000]);
    await stub.close();
  });

  it("does not retry a 401 and never puts the token in the error", async () => {
    let calls = 0;
    const stub = await withServer((_req, _body, res) => {
      calls += 1;
      res.writeHead(401, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: { code: "unauthorized", message: "nope" } }));
    });
    process.env.VITEST = "true";
    process.env.NOTES_URL = stub.url;
    await expect(sendToTracker(payload, "vpt_secret_token_value")).rejects.toThrow(/token is wrong/);
    try {
      await sendToTracker(payload, "vpt_secret_token_value");
    } catch (err) {
      expect(String(err)).not.toContain("vpt_secret_token_value");
    }
    expect(calls).toBe(2);
    await stub.close();
  });
});

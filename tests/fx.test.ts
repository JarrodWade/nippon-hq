import { createServer } from "node:http";
import { describe, expect, it } from "vitest";
import { parseFrankfurterQuote } from "../src/lib/fx";

describe("FX quotes", () => {
  it("reads the current Frankfurter v2 payload", () => {
    expect(parseFrankfurterQuote([{ date: "2026-12-23", base: "JPY", quote: "USD", rate: 0.0061829 }])).toEqual({
      rate: 0.0061829,
      asOf: "2026-12-23",
    });
  });

  it("still reads the older latest payload", () => {
    expect(parseFrankfurterQuote({ date: "2026-12-22", rates: { USD: 0.0061849 } })).toEqual({
      rate: 0.0061849,
      asOf: "2026-12-22",
    });
  });

  it("fetches the live Frankfurter rate from this machine", async () => {
    const response = await fetch("https://api.frankfurter.dev/v2/rates?base=JPY&quotes=USD", {
      redirect: "error",
      signal: AbortSignal.timeout(8000),
    });
    expect(response.ok).toBe(true);
    const parsed = parseFrankfurterQuote(await response.json());
    expect(parsed).toBeTruthy();
    expect(parsed!.rate).toBeGreaterThan(0);
    expect(parsed!.rate).not.toBe(1 / 150);
  });

  it("does not treat the old frankfurter.app URL as a live source", async () => {
    const server = createServer((_req, res) => {
      res.writeHead(301, { location: "https://api.frankfurter.dev/v2/rates?base=JPY&quotes=USD" });
      res.end();
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("no port");
    await expect(
      fetch(`http://127.0.0.1:${address.port}/latest?from=JPY&to=USD`, {
        redirect: "error",
        signal: AbortSignal.timeout(8000),
      }),
    ).rejects.toThrow();
    await new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
  });
});

import { describe, expect, it } from "vitest";
import { RESEND_COOLDOWN_MS, resendSecondsLeft } from "../src/lib/resend-cooldown";

describe("resend cooldown", () => {
  it("counts down a 60-second cooldown and then reaches zero", () => {
    const start = 1_000_000;
    const until = start + RESEND_COOLDOWN_MS;
    expect(resendSecondsLeft(until, start)).toBe(60);
    expect(resendSecondsLeft(until, start + 1_000)).toBe(59);
    expect(resendSecondsLeft(until, start + 59_001)).toBe(1);
    expect(resendSecondsLeft(until, start + 60_000)).toBe(0);
  });
});

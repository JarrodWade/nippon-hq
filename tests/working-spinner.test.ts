import { describe, expect, it } from "vitest";
import { spinAngle } from "../src/components/WorkingSpinner";

describe("working spinner", () => {
  it("keeps turning from elapsed time instead of a CSS animation", () => {
    expect(spinAngle(0)).toBe(0);
    expect(spinAngle(200)).toBe(90);
    expect(spinAngle(400)).toBe(180);
    expect(spinAngle(800)).toBe(0);
    expect(spinAngle(1000)).toBe(90);
  });
});

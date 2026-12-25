import { describe, expect, it } from "vitest";
import { safeNextPath } from "../src/lib/safe-next";

describe("safe next path", () => {
  it("keeps same-app paths", () => {
    expect(safeNextPath("/")).toBe("/");
    expect(safeNextPath("/trips/trip-nippon-v3?city=tokyo")).toBe("/trips/trip-nippon-v3?city=tokyo");
  });

  it("rejects off-site and protocol-relative redirects", () => {
    expect(safeNextPath("//evil.example")).toBe("/");
    expect(safeNextPath("/\\evil.example")).toBe("/");
    expect(safeNextPath("https://evil.example")).toBe("/");
    expect(safeNextPath("/%2f%2fevil.example")).toBe("/");
    expect(safeNextPath("/\\/evil.example")).toBe("/");
  });
});

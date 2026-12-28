import { describe, expect, it } from "vitest";
import { safeNextPath } from "../src/lib/safe-next";

describe("safe next path", () => {

  it("keeps trip and invitation paths without looping through auth pages", () => {
    for (const path of ["/invite/example", "/trips/japan?date=2030-04-04#coffee"]) expect(safeNextPath(path)).toBe(path);
    for (const path of ["/unlock?next=/", "/setup", "/sign-out", "/%73etup", "/api/profile"]) expect(safeNextPath(path)).toBe("/");
  });

  it("rejects off-site and protocol-relative redirects", () => {
    expect(safeNextPath("//evil.example")).toBe("/");
    expect(safeNextPath("/\\evil.example")).toBe("/");
    expect(safeNextPath("https://evil.example")).toBe("/");
    expect(safeNextPath("/%2f%2fevil.example")).toBe("/");
    expect(safeNextPath("/\\/evil.example")).toBe("/");
  });
});

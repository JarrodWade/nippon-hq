import { describe, expect, it } from "vitest";
import { clientKey, groupClientAddress } from "../src/lib/auth";

describe("client key", () => {
  it("groups IPv6 addresses by /64", () => {
    expect(groupClientAddress("2001:db8:abcd:0012:0000:0000:0000:0001")).toBe("2001:0db8:abcd:0012::/64");
    expect(groupClientAddress("2001:db8:abcd:12::99")).toBe(groupClientAddress("2001:db8:abcd:12:ffff::1"));
  });

  it("does not trust X-Forwarded-For", () => {
    const request = new Request("http://local/api/unlock", {
      headers: { "x-forwarded-for": "203.0.113.9, 10.0.0.1" },
    });
    expect(clientKey(request)).toBe("local");
  });
});

import { describe, expect, it } from "vitest";
import { currentAppPath, profileHref, safeReturnPath } from "../src/components/profile-return";

describe("profile return path", () => {
  it("keeps the trips list and the trip the user was viewing", () => {
    expect(safeReturnPath("/")).toBe("/");
    expect(safeReturnPath("/trips/trip-nippon-v3?city=tokyo")).toBe("/trips/trip-nippon-v3?city=tokyo");
    expect(profileHref("/trips/trip-nippon-v3")).toBe("/profile?return=%2Ftrips%2Ftrip-nippon-v3");
    expect(currentAppPath("/trips/trip-nippon-v3", "city=tokyo")).toBe("/trips/trip-nippon-v3?city=tokyo");
  });

  it("rejects off-site and profile destinations", () => {
    expect(safeReturnPath("https://example.com")).toBeNull();
    expect(safeReturnPath("//evil.example")).toBeNull();
    expect(safeReturnPath("/profile")).toBeNull();
    expect(safeReturnPath("/profile?return=/")).toBeNull();
    expect(profileHref("/profile")).toBe("/profile");
  });
});

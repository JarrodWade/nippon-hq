import { describe, expect, it } from "vitest";
import {
  CLERK_SESSION_INACTIVITY_SECONDS,
  CLERK_SESSION_MAX_SECONDS,
  CLERK_SESSION_SETTINGS,
} from "../src/lib/clerk-session";

describe("Clerk session persistence", () => {
  it("uses Clerk's 10-year maximum lifetime and a slightly shorter sliding inactivity window", () => {
    expect(CLERK_SESSION_MAX_SECONDS).toBe(315_360_000);
    expect(CLERK_SESSION_INACTIVITY_SECONDS).toBeLessThan(CLERK_SESSION_MAX_SECONDS);
    expect(CLERK_SESSION_INACTIVITY_SECONDS).toBeGreaterThan(365 * 24 * 60 * 60);
    expect(CLERK_SESSION_SETTINGS).toEqual({
      maximum_lifetime: CLERK_SESSION_MAX_SECONDS,
      inactivity_timeout: CLERK_SESSION_INACTIVITY_SECONDS,
    });
  });
});

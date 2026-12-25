import { describe, expect, it } from "vitest";
import { LIVE_APP_ORIGIN, publicAppOrigin } from "../src/lib/app-origin";

describe("public app origin", () => {
  it("uses the live app URL when the request host is a Vercel deployment", () => {
    const request = new Request(
      "https://nippon-hq-apps-grok-ergj28cq7-cursor-user57790633-yluuvdi7.vercel.app/api/profile/emails",
    );
    expect(publicAppOrigin(request)).toBe(LIVE_APP_ORIGIN);
    expect(publicAppOrigin(request)).toBe("https://nippon-hq.apps.grok.bot");
  });

  it("keeps a local request origin for tests and the dev server", () => {
    expect(publicAppOrigin(new Request("http://local/api/profile/emails"))).toBe("http://local");
    expect(publicAppOrigin(new Request("http://localhost:3000/api/profile/emails"))).toBe("http://localhost:3000");
  });
});

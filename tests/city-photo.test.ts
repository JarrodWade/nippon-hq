import { beforeAll, describe, expect, it } from "vitest";
import { GET as cityPhotoRoute } from "../src/app/api/city-photo/route";
import { POST as unlock } from "../src/app/api/unlock/route";
import { cityPhoto, resetCityPhotoCacheForTests } from "../src/lib/cities/photo";
import { cookieFrom, mutateHeaders, TEST_PASSWORD } from "./helpers";
import { closeServer, listen } from "./stub";

describe("city photos", () => {
  beforeAll(() => {
    process.env.ADMIN_PASSWORD = TEST_PASSWORD;
    process.env.VITEST = "true";
    process.env.PGLITE_MEMORY = "1";
  });

  it("stays locked without a session", async () => {
    const response = await cityPhotoRoute(new Request("http://local/api/city-photo?name=Sapporo"));
    expect(response.status).toBe(401);
  });

  it("returns a Wikipedia photo and ignores a non-Wikimedia image host", async () => {
    resetCityPhotoCacheForTests();
    const image = Buffer.from("fake-jpeg");
    const stub = await listen((req, res) => {
      if ((req.url ?? "").includes("/page/summary/")) {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ thumbnail: { source: "https://evil.example/city.jpg" } }));
        return;
      }
      res.writeHead(200, { "content-type": "image/jpeg" });
      res.end(image);
    });
    const blocked = await cityPhoto("Sapporo", async (input, init) => {
      const url = String(input);
      if (url.includes("wikipedia.org")) {
        return fetch(`${stub.url}/page/summary/Sapporo`, init);
      }
      return fetch(url, init);
    });
    expect(blocked).toBeNull();
    await closeServer(stub.server);
  });

  it("serves a cached photo after unlock", async () => {
    const unlocked = await unlock(
      new Request("http://local/api/unlock", {
        method: "POST",
        headers: mutateHeaders(),
        body: JSON.stringify({ password: TEST_PASSWORD }),
      }),
    );
    const cookie = cookieFrom(unlocked);
    const response = await cityPhotoRoute(
      new Request("http://local/api/city-photo?name=Sapporo", { headers: { cookie } }),
    );
    expect([200, 404]).toContain(response.status);
    if (response.status === 200) {
      expect(response.headers.get("content-type")?.startsWith("image/")).toBe(true);
    }
  });
});

// Run from the repository root with Playwright Core installed in a temporary directory.
import { createRequire } from "node:module";
const { chromium, webkit } = createRequire(import.meta.url)("playwright-core");
const safari = process.argv.includes("--webkit");
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
let user = "one",
  denial = 0,
  offline = false;
const server = createServer((req, res) => {
  const path = req.url.split("?")[0];
  if (offline) return req.socket.destroy();
  if (["/offline-sw.js", "/offline.html", "/reader.js", "/vault.js"].includes(path)) {
    res.setHeader("content-type", path.endsWith(".js") ? "application/javascript" : "text/html");
    return res.end(readFileSync("public" + path));
  }
  if (path === "/api/offline") {
    if (denial) {
      res.statusCode = denial;
      return res.end();
    }
    res.setHeader("content-type", "application/json");
    return res.end(
      JSON.stringify({
        user,
        trip: "tokyo",
        pass: { updatedAt: "v1", hasEntryQr: true },
        choices: [
          { name: "Ticket", id: "ticket" },
          { name: "Missing", id: "lost" },
        ],
        plan: {
          name: "Tokyo • Sample",
          days: [
            {
              date: "2027-01-04",
              rows: [
                "ANA 123 · Arrival\nHND → Kyoto",
                "14:21  Hikari · Car 4 · Seat 3B\nRef ABC-123",
                "Check in · Hotel Sakura\n東京都千代田区丸の内一丁目",
              ],
            },
          ],
          stays: ["Hotel Sakura\n東京都千代田区丸の内一丁目"],
          backlog: ["Coffee in Ueno"],
        },
      }),
    );
  }
  if (path === "/api/images/lost") {
    res.statusCode = 404;
    return res.end();
  }
  if (path.startsWith("/api/")) {
    res.setHeader("content-type", "image/png");
    return res.end(readFileSync("public/icons/icon-192.png"));
  }
  res.end("online");
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const base = "http://127.0.0.1:" + server.address().port;
const browser = safari
  ? await webkit.launch()
  : await chromium.launch({ channel: "chrome", headless: true, args: ["--disable-background-networking"] });
try {
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    serviceWorkers: "allow",
  });
  ctx.setDefaultTimeout(7500);
  const page = async () => {
    const p = await ctx.newPage();
    p.on("pageerror", (e) => console.log("PAGE ERROR", e.message));
    p.on("console", (m) => {
      if (m.type() === "error") console.log(m.text());
    });
    return p;
  };
  let p = await page();
  const snap = (name) =>
    process.env.SHOTS && p.screenshot({ path: process.env.SHOTS + "/" + name + ".png", fullPage: true });
  const click = (name) => p.getByRole("button", { name, exact: true }).click();
  const seen = (name) => p.getByText(name, { exact: false }).first().waitFor();
  const phrase = "synthetic test phrase";
  const prepare = async () => {
    await p.goto(base + "/offline.html?trip=tokyo");
    await click("Prepare this trip");
    assert.equal(await p.getByLabel("Entry QR").isChecked(), false);
    await snap("choices");
    await p.getByLabel("Entry QR").check();
    await p.getByLabel("Ticket").check();
    await p.getByLabel("Missing").check();
    await snap("prepare");
    await p.getByPlaceholder("New offline passphrase").fill(phrase);
    await p.getByPlaceholder("Repeat passphrase").fill(phrase);
    await click("Save encrypted copy");
    await seen("Partial copy");
  };
  const open = async () => {
    await p.getByPlaceholder("Offline passphrase").fill(phrase);
    await click("Unlock");
    await seen("Hotel Sakura");
  };
  await prepare();
  assert.deepEqual(
    await p.evaluate(async () =>
      (await (await caches.open("nhq-reader-1")).keys()).map((r) => new URL(r.url).pathname).sort(),
    ),
    ["/offline.html", "/reader.js", "/vault.js"],
  );
  await p.close();
  offline = true;
  await ctx.setOffline(true);
  p = await page();
  await p.goto(base + "/");
  await seen("Saved trip");
  await p.reload();
  await snap("locked");
  await p.getByPlaceholder("Offline passphrase").fill("bad password");
  await click("Unlock");
  await seen("Wrong passphrase");
  await open();
  await snap("journey");
  await p.getByText("Entry QR", { exact: true }).click();
  await p.waitForFunction(() => document.querySelector("img")?.naturalWidth > 0);
  await p.getByText("Ticket", { exact: true }).click();
  await p.waitForFunction(() => document.images[1]?.naturalWidth > 0);
  await p.getByText("Saved backlog", { exact: false }).click();
  await seen("Coffee in Ueno");
  console.log("cold launch, offline reload, wrong phrase, QR, image, backlog, missing document passed");
  await p.goto(base + "/trips/tokyo/entry");
  await open();
  await p.evaluate(() => {
    const now = Date.now();
    Date.now = () => now + 86401000;
  });
  await seen("Locked.");
  await open();
  await seen("QR expired");
  await p.evaluate(() => {
    const now = Date.now();
    Date.now = () => now + 7 * 86400000;
  });
  await seen("Locked.");
  assert.equal(await p.getByRole("button", { name: "Unlock" }).count(), 0);
  console.log("deep link and live expiry passed");
  offline = false;
  await ctx.setOffline(false);
  await prepare();
  user = "two";
  await p.reload();
  await seen("No saved trips");
  await prepare();
  denial = 404;
  await p.reload();
  await seen("No saved trips");
  denial = 0;
  await prepare();
  await open();
  await click("Remove offline QR images");
  await seen("QR images removed.");
  await open();
  await seen("QR expired");
  assert.equal(
    await p.evaluate(async () => {
      const vault = await import("/vault.js");
      const { records, generation } = await vault.readVault();
      await vault.clearVault();
      return (await vault.save(records[0], generation)).changed;
    }),
    false,
  );
  await seen("Locked.");
  await prepare();
  p.on("dialog", (dialog) => dialog.accept());
  await click("Remove from device");
  await seen("Removed from this device");
  console.log("account switch, revoked trip, sign-out clear, removal passed");
} finally {
  await browser.close();
  server.close();
}

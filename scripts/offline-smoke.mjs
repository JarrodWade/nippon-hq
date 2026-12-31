// Run from the repository root with Playwright Core installed in a temporary directory.
import { createRequire } from "node:module";
const { chromium, webkit } = createRequire(import.meta.url)("playwright-core");
const safari = process.argv.includes("--webkit");
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
let user = "one",
  scope,
  walletDownloads = 0,
  denial = 0,
  offline = false;
const server = createServer((req, res) => {
  const path = req.url.split("?")[0];
  if (offline) return req.socket.destroy();
  if (["/offline-sw.js", "/field-guide.html", "/field-guide.js", "/guide-reader.js", "/offline.html", "/reader-theme.js", "/reader.js", "/vault.js"].includes(path)) {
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
        scope,
        trip: "tokyo",
        pass: { updatedAt: "v1", hasEntryQr: true },
        choices: [
          { name: "2027-01-04 · Museum admission", id: "wallet-ticket:gate", scopeKey: "ticket1" },
          { name: "Other admission", id: "wallet-ticket:skip", scopeKey: "skip" },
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
  if (path === "/api/tickets") {
    assert.match(req.url, /^\/api\/tickets\?id=(gate|skip)$/);
    assert.equal(req.headers["x-nippon-trip"], "tokyo");
    assert.equal(req.headers["x-offline-owner"], user);
    walletDownloads++;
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
    colorScheme: "dark",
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
  const extra = () => p.getByLabel("Require an extra passphrase");
  const prepare = async (protectedMode = false) => {
    await p.goto(base + "/offline.html?trip=tokyo");
    await click("Prepare this trip");
    assert.equal(await p.getByLabel("Entry QR").isChecked(), false);
    assert.equal(await p.getByLabel("Museum admission").isChecked(), true);
    await p.getByLabel("Other admission").uncheck();
    await seen("Live ticket links need internet");
    assert.equal(await extra().isChecked(), false);
    await seen("Anyone with access to your unlocked phone");
    await snap("choices");
    if (protectedMode) await extra().check();
    await p.getByLabel("Entry QR").check();
    await p.getByLabel("Ticket").check();
    await p.getByLabel("Missing").check();
    await snap(protectedMode ? "protected" : "prepare");
    if (protectedMode) {
      await p.getByPlaceholder("New offline passphrase").fill(phrase);
      await p.getByPlaceholder("Repeat passphrase").fill(phrase);
    }
    const before = walletDownloads;
    await click("Save encrypted copy");
    await seen("Partial copy");
    assert.equal(walletDownloads, before + 1);
  };
  const open = async (protectedMode = false) => {
    if (protectedMode) {
      await p.getByPlaceholder("Offline passphrase").fill(phrase);
      await click("Unlock");
    } else {
      await seen("Open trip");
      assert.equal(await p.locator("input[type=password]").count(), 0);
      await click("Open trip");
    }
    await seen("Hotel Sakura");
  };
  // An update retires the old shell without touching unrelated storage.
  await p.goto(base + "/");
  await p.evaluate(async () => {
    await caches.open("nhq-reader-20");
    await caches.open("other-app");
  });
  for (const protectedMode of [true, false]) {
    if (!protectedMode) await p.evaluate(() => localStorage.setItem("nippon-hq:theme", "dark"));
    const theme = async () => assert.equal(await p.locator("html").getAttribute("data-theme"), protectedMode ? "light" : "dark");
    await prepare(protectedMode);
    await theme();
    assert.deepEqual(await p.evaluate(async () => (await caches.keys()).sort()), ["nhq-reader-21", "other-app"]);
    assert.deepEqual(
      await p.evaluate(async () =>
        (await (await caches.open("nhq-reader-21")).keys()).map((r) => new URL(r.url).pathname).sort(),
      ),
      ["/field-guide.html", "/field-guide.js", "/guide-reader.js", "/offline.html", "/reader-theme.js", "/reader.js", "/vault.js"],
    );
    await p.close();
    offline = true;
    await ctx.setOffline(true);
    p = await page();
    await p.goto(base + "/");
    await seen("Saved trip");
    await p.reload();
    await theme();
    await snap(protectedMode ? "locked" : "personal");
    await p.getByRole("link", { name: /Field Guide/ }).click();
    await p.reload();
    await theme();
    const search = p.getByRole("searchbox");
    await search.fill("google sheets");
    await search.press("Enter");
    assert.equal(await search.evaluate(el => document.activeElement === el), false);
    await p.locator("summary").click();
    await seen("Export Google Docs");
    assert.equal(await p.locator("main a:visible").count(), 0);
    assert.equal(await p.locator("body").innerText().then(text => text.includes("Saved trip")), false);
    await search.fill("shortcuts");
    await p.locator("summary").click();
    await seen("just above the dates in Journey");
    assert.equal(await p.locator("main a:visible").count(), 0);
    await search.fill("train windows");
    await p.locator("summary").click();
    await seen("turn off Reduce Motion");
    assert.equal(await p.locator("main a:visible").count(), 0);
    await search.fill("friend request");
    await p.locator("summary").click();
    await seen("Search for their display name");
    assert.equal(await p.locator("main a:visible").count(), 0);
    for (const [term, instruction] of [
      ["ticket screenshot", "Add as ticket"],
      ["share a ticket", "Share with"],
      ["private receipts", "Open receipts"],
      ["ignore", "Save ignored choices"],
      ["near me", "Update location"],
    ]) {
      await search.fill(term);
      await p.locator("summary").first().click();
      await seen(instruction);
      assert.equal(await p.locator("main a:visible").count(), 0);
    }
    await search.fill("nonsense");
    await seen("No results");
    await search.fill("");
    await p.locator("summary").last().click();
    assert(await p.evaluate(() => scrollY > 0 && document.documentElement.scrollWidth <= innerWidth));
    await p.getByRole("link", { name: /Back/ }).click();
    await seen("Saved trip");
    if (protectedMode) {
      await p.getByPlaceholder("Offline passphrase").fill("bad password");
      await click("Unlock");
      await seen("Wrong passphrase");
    }
    await open(protectedMode);
    await snap("journey");
    await p.getByText("Entry QR", { exact: true }).click();
    await p.waitForFunction(() => document.querySelector("img")?.naturalWidth > 0);
    await p.getByText("Ticket", { exact: true }).click();
    await p.waitForFunction(() => document.images[1]?.naturalWidth > 0);
    await p.getByText("2027-01-04 · Museum admission", { exact: true }).click();
    await p.waitForFunction(() => document.querySelector("img[alt*='Museum admission']")?.naturalWidth > 0);
    assert.equal(await p.getByText("Other admission").count(), 0);
    await p.getByText("Saved backlog", { exact: false }).click();
    await seen("Coffee in Ueno");
    console.log(
      protectedMode ? "passphrase" : "personal phone",
      "cold launch, offline reload, QR, image, wallet ticket, backlog, missing document passed",
    );
    await p.goto(base + "/trips/tokyo/entry");
    await open(protectedMode);
    await p.evaluate(() => {
      const now = Date.now();
      Date.now = () => now + 86401000;
    });
    await seen("A copy expired or changed.");
    await open(protectedMode);
    await seen("QR expired");
    await p.evaluate(() => {
      const now = Date.now();
      Date.now = () => now + 7 * 86400000;
    });
    await seen("A copy expired or changed.");
    assert.equal(await p.getByRole("button", { name: /Unlock|Open trip/ }).count(), 0);
    console.log("deep link and live expiry passed");
    offline = false;
    await ctx.setOffline(false);
  }
  // Fixed ciphertext created by the shipped 30a4329 vault using the synthetic phrase.
  await p.goto(base + "/offline.html");
  await seen("No saved trips");
  await p.evaluate(async () => {
    const vault = await import("/vault.js");
    Date.now = () => 1800000000100;
    const bytes = (str) => Uint8Array.from(atob(str), (c) => c.charCodeAt(0));
    const legacy = {
      user: "one",
      trip: "tokyo",
      saved: 1800000000000,
      version: "v1",
      salt: bytes("tIT1mJ6kYCmLSVQafVBwkA=="),
      id: "c89c5615-4fc4-4bee-9006-0952bb9967b8",
      plan: {
        iv: bytes("0SXXbH5rdcsGJlIn"),
        bytes: bytes(
          "01KtiH02C+ZRP9pBwEgLW69RYpEN9S6lI0FmjdX3SFpAhTyohFMz7ODqbj6nSMOw4smXBug24GlN1YL69wUFt+glsylAeQEhEOlKGNX60+BLlPLjP9QOLmi+U5ricc4CEVqIk/xn4Gh6c9oMmqe8hNQi3SWO",
        ).buffer,
      },
    };
    await vault.save(legacy, await vault.revision());
    const candidate = await vault.seal(null, { ...legacy, pass: { updatedAt: "v1" } }, Date.now(), {}, null);
    const result = await vault.save(candidate, await vault.revision());
    if (result.changed) throw Error("An unconfirmed refresh replaced a protected copy");
  });
  await click("Check again");
  await p.getByPlaceholder("Offline passphrase").fill(phrase);
  await click("Unlock");
  await seen("Original protected trip");
  await click("Lock");
  await click("Refresh online");
  assert.equal(await extra().isChecked(), true);
  await extra().uncheck();
  p.once("dialog", (d) => d.dismiss());
  await click("Save encrypted copy");
  await click("Cancel");
  await seen("Unlock");
  await click("Refresh online");
  await extra().uncheck();
  // Simulate unsupported CryptoKey storage and check that the old record survives.
  await p.evaluate(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (value, key) {
      if (value.deviceKey) {
        IDBObjectStore.prototype.put = put;
        throw new DOMException("Unavailable", "DataCloneError");
      }
      return put.call(this, value, key);
    };
  });
  p.once("dialog", (d) => d.accept());
  await click("Save encrypted copy");
  await seen("Couldn’t store");
  await click("Cancel");
  await p.getByPlaceholder("Offline passphrase").fill(phrase);
  await click("Unlock");
  await seen("Original protected trip");
  await click("Lock");
  await click("Refresh online");
  await extra().uncheck();
  p.once("dialog", (d) => d.accept());
  await click("Save encrypted copy");
  await open();
  await click("Close trip");
  p.once("dialog", (d) => d.accept());
  await click("Remove from device");
  await seen("Removed from this device");
  console.log("shipped copy, cancelled replacement, storage failure and explicit replacement passed");
  await prepare();
  // A new server supplies permission evidence. Legacy unscoped copies must
  // disappear on reconnect, even when the account and trip still match.
  scope = ["ticket1", "skip"];
  await p.reload();
  await seen("No saved trips");
  await prepare();
  scope = ["ticket1", "another"];
  await p.reload();
  await seen("This trip");
  scope = ["another"];
  await p.reload();
  await seen("No saved trips");
  console.log("pre-upgrade copy, deselected ticket removal, unrelated addition and ticket revocation passed");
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
  await seen("A copy expired or changed.");
  await prepare();
  p.on("dialog", (dialog) => dialog.accept());
  await click("Remove from device");
  await seen("Removed from this device");
  console.log("account switch, revoked trip, sign-out clear, removal passed");
} finally {
  await browser.close();
  server.close();
}

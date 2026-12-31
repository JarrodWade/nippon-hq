// Synthetic mobile fixture, no provider or user data. Run with playwright-core on NODE_PATH.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { build } from "vite";
const { chromium, webkit } = createRequire(import.meta.url)("playwright-core");
const safari = process.argv.includes("--webkit");
const entry = resolve("scripts/synthetic-wallet-entry.jsx");
const sources = new Map([
  [entry, `
    import { createRoot } from "react-dom/client";
    import { WalletView } from "@/components/WalletView";
    import "@/app/globals.css";
    createRoot(document.querySelector("#fixture")).render(<WalletView />);
  `],
  ["next/navigation", 'export const useParams = () => ({tripId:"sample"});'],
  ["next/link", 'export default "a";'],
  ["./TripProvider", 'export const useTrip=()=>({bootstrap:{me:{id:"emi"},trip:{name:"Spring trip", currency:"JPY"}}});'],
]);
const bundle = await build({
  configFile: false, envFile: false, logLevel: "error",
  resolve: { alias: { "@": resolve("src") } },
  define: { "process.env.NODE_ENV": '"production"' },
  plugins: [{
    name: "wallet-fixture", enforce: "pre",
    resolveId(id) { return sources.has(id) ? id : null; },
    load(id) { return sources.get(id); },
  }],
  build: { write: false, lib: { entry, formats: ["iife"], name: "Fixture" } },
});
const { output } = Array.isArray(bundle) ? bundle[0] : bundle;
const js = output.find(file => file.type === "chunk").code;
const css = output.find(file => file.fileName.endsWith(".css")).source;
let receipt, offline = false, denied = false;
const server = createServer(async (req, res) => {
  if (offline) return req.socket.destroy();
  const path = req.url.split("?")[0];
  const send = (type, value) => { res.setHeader("content-type", type); res.end(value); };
  if (/^\/(offline-sw|field-guide|guide-reader|reader-theme|reader|vault)\.js$|^\/(field-guide|offline)\.html$/.test(path)) {
    return send(path.endsWith("js") ? "application/javascript" : "text/html", readFileSync("public" + path));
  }
  if (path === "/api/wallet") {
    if (denied || req.headers["x-wallet-owner"] !== "emi" || req.headers["x-nippon-trip"] !== "sample") {
      res.writeHead(403); return res.end();
    }
    if (req.method === "POST") {
      const form = await new Request("http://localhost/", { method:"POST", headers:req.headers, body:req, duplex:"half" }).formData();
      receipt = { ...JSON.parse(form.get("details")), id:"r1", revision:"v1", photos:form.getAll("photo").length };
      return send("application/json", JSON.stringify(receipt));
    }
    if (req.method === "PATCH") {
      receipt = { ...receipt, ...await new Response(req).json(), revision:"v2" };
      return send("application/json", JSON.stringify(receipt));
    }
    if (req.url.includes("photo=")) return send("image/png", readFileSync("public/icons/icon-192.png"));
    return send("application/json", JSON.stringify({ receipts:receipt ? [receipt] : [], version:receipt?.revision ?? "", usdPerYen:1/150 }));
  }
  if (path === "/wallet.js") return send("application/javascript", js);
  if (path === "/wallet.css") return send("text/css",css);
  send("text/html", `<!doctype html><html data-theme="light"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
    <link rel="stylesheet" href="/wallet.css"><body><div id="fixture"></div><script src="/wallet.js"></script></body></html>`);
});
await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
const url = "http://127.0.0.1:" + server.address().port + "/trips/sample/wallet";
const browser = safari ? await webkit.launch() : await chromium.launch({channel:"chrome",headless:true});
try {
  const ctx = await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
  ctx.setDefaultTimeout(9000);
  let page = await ctx.newPage();
  const button = name => page.getByRole("button", {name,exact:true}).click();
  const shot = name => process.env.SHOTS && page.screenshot({path:process.env.SHOTS + "/wallet-" + name + ".png"});
  page.on("pageerror", e => console.error(e.message));
  await page.goto(url);
  await button("Receipt");
  await page.locator("input[type=file]").setInputFiles(["public/icons/icon-192.png","public/images/icon-fuji.png"]);
  await page.getByLabel("Store",{exact:true}).fill("Tokyo Shop");
  await page.getByLabel("Amount").fill("1200");
  await page.getByLabel("Tax-free purchase").check();
  await shot("add");
  await button("Save receipt");
  await page.getByText(/Available offline/).waitFor();
  assert.equal(receipt.photos,2);
  await page.getByText("¥1,200 · ≈ $8.00").waitFor();
  await shot("list");
  await button("Tax-free");
  await page.getByText("Tokyo Shop",{exact:true}).click();
  await button("Zoom in");
  await button("Next");
  await button("Edit receipt");
  await page.getByLabel("Amount").fill("1500");
  await button("Save receipt");
  await page.getByText("¥1,500 · ≈ $10.00").waitFor();
  await page.getByText(/Available offline/).waitFor();
  await page.close();
  offline = true;
  await ctx.setOffline(true);
  page = await ctx.newPage();
  await page.goto(url);
  await page.getByRole("button", {name:/Open .*receipts/}).click();
  await page.locator("summary").filter({hasText:"Tokyo Shop"}).click();
  await page.waitForFunction(()=>document.images.length === 2 && [...document.images].every(i=>i.naturalWidth>0));
  await page.getByText("¥1,500 · ≈ $10.00").waitFor();
  await shot("offline");
  denied=true;
  offline=false;
  await ctx.setOffline(false);
  await page.goto(new URL("/offline.html",url).href);
  await page.getByText(/No saved trips/).waitFor();
  assert.equal(await page.locator("summary").count(),0);
  // Verify that the same IndexedDB cleanup and race guards as Journey
  // cover wallet images, even with no offline itinerary.
  const checks = await page.evaluate(async () => {
    const vault = await import("/vault.js");
    const receipt = { id: "photo", photos: 1 };
    const save = async (generation, download = async () => new Blob(["test"])) =>
      vault.saveWallet("emi","sample","v", {name:"Private shop", items:[receipt]}, [receipt], download, generation);
    const count = () => new Promise(resolve => {
      const open = indexedDB.open("nhq-offline",1);
      open.onsuccess = () => {
        const q = open.result.transaction("packs").objectStore("packs").getAll();
        q.onsuccess = () => resolve([q.result.length, JSON.stringify(q.result).includes("Private shop")]);
        open.result.close();
      };
    });
    const race = await save(await vault.revision(), async () => {
      await vault.clearVault();
      return new Blob(["test"]);
    });
    const fresh = await save(await vault.revision());
    const sealed = await count();
    await vault.reconcile("different-user");
    const revoked = await count();
    await save(await vault.revision());
    const plan = await vault.seal("extra passphrase", {user:"emi",trip:"sample",pass:{updatedAt:null}}, Date.now(), {}, null);
    await vault.save(plan,await vault.revision());
    const blocked = await save(await vault.revision());
    const protectedCount = await count();
    await vault.clearVault();
    return {race,fresh,sealed,revoked,blocked,protectedCount};
  });
  assert.deepEqual(checks, {race:false,fresh:true,sealed:[3,false],revoked:[1,false],blocked:false,protectedCount:[2,false]});
  console.log("PASS: capture, private totals, zoom, edit, cold offline launch, both photos and access revocation");
} finally {
  await browser.close();
  server.close();
}

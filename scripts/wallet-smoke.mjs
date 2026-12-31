// Synthetic mobile fixture, no provider or user data. Run with playwright-core on NODE_PATH.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { build } from "vite";
import sharp from "sharp";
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
  ["next/navigation", 'export const useParams = () => ({tripId:"sample"}); export const useSearchParams = () => new URLSearchParams(location.search);'],
  ["next/link", 'export default "a";'],
  ["./TripProvider", `export const useTrip=()=>({refresh:async()=>{}, bootstrap:{
    me:{id:"emi"},trip:{name:"Spring trip", currency:"JPY"}, cities:[],
    members:[{id:"emi",name:"Emi"},{id:"jo",name:"Jo"}],
    ideas:[
      {id:"later",title:"Digital Art Museum",scheduledDate:"2030-03-13"},
      {id:"gallery",title:"Digital Art Museum",scheduledDate:"2030-03-12"},
      {id:"park",title:"Osaka Castle admission",scheduledDate:"2030-03-15"}
    ],
    documents:[
      {kind:"email",id:"mail",sourceInboundId:"email1",name:"Digital Art Museum tickets",body:"Admission 2030-03-12"},
      ...[1,2].map(i=>({kind:"file",id:"file"+i,sourceInboundId:"email1",imageId:"image"+i,
        name:"Entry "+i+".png",mime:"image/png",body:""}))
    ]
  }});`],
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
const other = { id:"r2", shop:"Kyoto Market", amount:null, currency:"JPY", purchased:"2026-12-15", taxFree:false, photos:1, revision:"v3" };
async function sample(shop, color, item, amount) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="560" height="920" font-family="monospace" fill="#1d2025" font-size="24">
    <rect width="560" height="920" fill="#fffdf6"/>
    <rect x="44" y="48" width="472" height="94" rx="6" fill="${color}"/>
    <text x="280" y="109" text-anchor="middle" fill="white" font-weight="bold" font-size="38">${shop}</text>
    <text x="280" y="210" text-anchor="middle" letter-spacing="4">PURCHASE RECEIPT</text>
    <path d="M44 252 H516 M44 435 H516 M44 568 H516" stroke="#555" stroke-width="2" stroke-dasharray="8 6"/>
    <text x="48" y="325">${item}</text><text x="510" y="325" text-anchor="end">${amount}</text>
    <text x="48" y="380">Quantity: 1</text>
    <g font-size="32" font-weight="bold"><text x="48" y="510">TOTAL</text><text x="510" y="510" text-anchor="end">${amount}</text></g>
    <text x="280" y="664" text-anchor="middle">Thank you for visiting!</text>
    <path d="M78 768 H482" stroke="#191919" stroke-width="90" stroke-dasharray="3 5 2 3 7 6 4 4 5 3 2 6 6 4"/>
    <text x="280" y="862" text-anchor="middle" font-size="18">SAMPLE RECEIPT</text>
  </svg>`;
  const image = sharp(Buffer.from(svg));
  return { original: await image.png().toBuffer(), preview: await image.resize(144,168,{position:"top"}).png().toBuffer() };
}
const tokyo = await sample("TOKYO SHOP","#ba3027","Cotton tote","¥1,200");
const kyoto = await sample("KYOTO MARKET","#14695c","Green tea","¥900");
const second = await sample("TAX FREE","#343e55","Cotton tote","¥1,200");
async function samplePass(number, color) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="480" height="660" font-family="sans-serif" fill="#192034" text-anchor="middle">
    <rect width="480" height="660" fill="white"/>
    <rect width="480" height="220" fill="${color}"/>
    <circle cx="240" cy="86" r="46" fill="#fff9ec"/>
    <text x="240" y="184" font-size="36" font-weight="bold" fill="white">GALLERY</text>
    <text x="240" y="302" font-size="28" letter-spacing="4">ADMIT ONE</text>
    <text x="240" y="392" font-size="55" font-weight="bold">MAR 12</text>
    <path d="M60 507 H420" stroke="#171717" stroke-width="112" stroke-dasharray="8 4 7 6 4 4 5 3 2 6 6 4"/>
    <text x="240" y="614" font-size="24">SAMPLE PASS · 0${number}</text>
  </svg>`;
  const image = sharp(Buffer.from(svg));
  return { original: await image.png().toBuffer(), preview: await image.resize(144,168,{position:"top"}).png().toBuffer() };
}
const passes = [await samplePass(1,"#b43126"),await samplePass(2,"#275469")];
// A compact two-page PDF to exercise the actual viewer and worker.
function passPdf() {
  let pdf = "%PDF-1.4\n";
  const offsets = [];
  for (const body of [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Count 2 /Kids [3 0 R 4 0 R] /MediaBox [0 0 300 400] >>",
    "<< /Type /Page /Parent 2 0 R /Contents 5 0 R >>",
    "<< /Type /Page /Parent 2 0 R /Contents 5 0 R >>",
    "<< /Length 19 >>\nstream\n30 30 240 340 re S\nendstream",
  ]) {
    offsets.push(pdf.length);
    pdf += offsets.length + " 0 obj\n" + body + "\nendobj\n";
  }
  const start = pdf.length;
  pdf += "xref\n0 6\n0000000000 65535 f \n" + offsets.map(n=>String(n).padStart(10,"0")+" 00000 n \n").join("");
  return Buffer.from(pdf+"trailer\n<< /Root 1 0 R /Size 6 >>\nstartxref\n"+start+"\n%%EOF");
}
const pdf = passPdf();
let receipt, offline = false, denied = false;
let tickets = [];
const server = createServer(async (req, res) => {
  if (offline) return req.socket.destroy();
  const path = req.url.split("?")[0];
  const send = (type, value) => { res.setHeader("content-type", type); res.end(value); };
  if (/^\/(offline-sw|field-guide|guide-reader|reader-theme|reader|vault)\.js$|^\/(field-guide|offline)\.html$/.test(path)) {
    return send(path.endsWith("js") ? "application/javascript" : "text/html", readFileSync("public" + path));
  }
  if (path === "/pdf.worker.min.mjs") return send("application/javascript",readFileSync("public"+path));
  if (path.startsWith("/api/images/")) return send("image/png",passes[path.endsWith("1") ? 0 : 1].preview);
  if (path === "/api/tickets") {
    const q = new URL(req.url, "http://localhost").searchParams;
    if (q.has("id")) {
      assert.equal(q.get("trip"), "sample");
      if (tickets.find(t=>t.id===q.get("id"))?.mime==="application/pdf") return send("application/pdf",pdf);
      const art = passes[Number(q.get("id")) - 1] || tokyo;
      return send("image/png", q.has("preview") ? art.preview : art.original);
    }
    assert.equal(req.headers["x-wallet-owner"],"emi");
    assert.equal(req.headers["x-nippon-trip"],"sample");
    if (req.method === "POST") {
      const form = await new Request("http://localhost/", { method:"POST", headers:req.headers, body:req, duplex:"half" }).formData();
      const body = JSON.parse(form.get("details"));
      const ticket = {...body,id:String(tickets.length+1),revision:"one",ownerId:"emi",mime:body.url?null:form.get("file")?.type||"image/png"};
      tickets.push(ticket);
      return send("application/json",JSON.stringify(ticket));
    }
    if (req.method === "PATCH") {
      const data = await new Response(req).json();
      const row = tickets.find(t=>t.id===data.id);
      Object.assign(row,data,{revision:"two"});
      return send("application/json",JSON.stringify(row));
    }
    if (req.method === "DELETE") {
      const data = await new Response(req).json();
      tickets=tickets.filter(t=>t.id!==data.id);
      return send("application/json","{}");
    }
    return send("application/json",JSON.stringify({tickets}));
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
    if (req.url.includes("photo=")) {
      const q = new URL(req.url, "http://localhost").searchParams;
      const image = q.get("id") === "r2" ? kyoto : q.get("photo") === "1" ? second : tokyo;
      return send("image/png", q.get("photo") === "preview" ? image.preview : image.original);
    }
    return send("application/json", JSON.stringify({ receipts:receipt ? [receipt, other] : [], version:receipt?.revision ?? "", usdPerYen:1/150 }));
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
  await page.getByRole("button",{name:/Review 2 possible tickets/}).click();
  await page.getByRole("button",{name:/Entry 1.png/}).click();
  await page.locator("summary").filter({hasText:"More tickets"}).click();
  await page.getByLabel("Entry 2.png").check();
  const match = page.getByRole("button",{name:/Suggested activity/});
  const activity = page.getByRole("combobox",{name:"Activity"});
  assert.equal(await activity.inputValue(),"");
  await page.getByLabel("Date",{exact:true}).fill("");
  assert.equal(await match.count(),0);
  await page.getByLabel("Date",{exact:true}).fill("2030-03-12");
  await match.waitFor();
  await page.getByLabel("Date",{exact:true}).blur();
  await shot("activity-match");
  await match.click();
  assert.equal(await activity.inputValue(),"gallery");
  assert.equal(await match.count(),0);
  await activity.selectOption("later");
  assert.equal(await activity.inputValue(),"later");
  await activity.selectOption("gallery");
  await button("Save 2 tickets");
  await page.getByText(/2 tickets saved privately/).waitFor();
  assert.deepEqual(tickets.map(t=>[t.documentId,t.date,t.ideaId,t.viewerIds]), [
    ["file1","2030-03-12","gallery",[]],["file2","2030-03-12","gallery",[]],
  ]);
  await page.getByRole("button",{name:/^Edit or share .*1$/}).click();
  assert.equal(await activity.inputValue(),"gallery");
  assert.equal(await match.count(),0);
  await page.locator("summary").filter({hasText:"Share with"}).click();
  await page.getByLabel("Jo",{exact:true}).check();
  await shot("share-ticket");
  await button("Save ticket");
  await page.getByText(/Shared with 1/).waitFor();
  assert.deepEqual(tickets.map(t=>t.viewerIds),[["jo"],[]]);
  await page.getByText(/Shared with 1/).click();
  const image = page.locator("dialog img");
  await image.waitFor();
  await image.dispatchEvent("touchstart",{touches:[{identifier:1,clientX:280,clientY:310}]});
  await image.dispatchEvent("touchend",{changedTouches:[{identifier:1,clientX:65,clientY:310}]});
  await page.getByText(/2 of 2/).first().waitFor();
  await button("Close preview");
  await button("Ticket");
  await button("Use a ticket link");
  await page.getByLabel("Ticket link").fill("https://issuer.example/tickets/123");
  await page.getByLabel("Name",{exact:true}).fill("Concert");
  await button("Save ticket");
  assert.equal(await page.getByRole("link",{name:/Concert/}).getAttribute("href"),"https://issuer.example/tickets/123");
  await button("Ticket");
  await page.locator("input[type=file]").setInputFiles("public/icons/icon-192.png");
  await page.getByLabel("Name",{exact:true}).fill("Osaka Castle admission");
  await match.waitFor();
  await button("Save ticket");
  await page.getByText("Osaka Castle admission",{exact:true}).waitFor();
  assert.equal(tickets[3].mime,"image/png");
  assert.equal(tickets[3].ideaId,null);
  await button("Edit or share Osaka Castle admission");
  page.once("dialog",dialog=>dialog.accept());
  await button("Delete");
  await page.getByText(/Ticket removed/).waitFor();
  assert.equal(tickets.length,3);
  await button("Ticket");
  await page.locator("input[type=file]").setInputFiles({name:"Osaka Castle admission.pdf", mimeType:"application/pdf",buffer:pdf});
  await match.click();
  assert.equal(await activity.inputValue(),"park");
  assert.equal(await page.getByLabel("Date",{exact:true}).inputValue(),"2030-03-15");
  await button("Save ticket");
  await page.getByText("Osaka Castle admission",{exact:true}).waitFor();
  await shot("tickets");
  await page.getByText("Osaka Castle admission",{exact:true}).click();
  await page.locator('dialog canvas[aria-label="Page 2 of 2"]').waitFor({state:"attached"});
  await button("Close viewer");
  await button("Receipts");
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
  await page.waitForFunction(() => [...document.querySelectorAll("button img")].filter(i => i.naturalWidth === 144).length === 2);
  await shot("list");
  await page.getByText("Tokyo Shop",{exact:true}).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByText("Photo 1 of 3").waitFor();
  await page.waitForFunction(() => document.querySelector("dialog img")?.naturalWidth === 560);
  await shot("viewer");
  await page.keyboard.press("ArrowRight");
  await dialog.getByText("Photo 2 of 3").waitFor();
  const slide = dialog.locator("img");
  await slide.dispatchEvent("touchstart", {touches:[{identifier:1,clientX:300,clientY:300}]});
  await slide.dispatchEvent("touchend", {changedTouches:[{identifier:1,clientX:90,clientY:300}]});
  await dialog.getByText("Photo 3 of 3").waitFor();
  await dialog.getByText("Kyoto Market").waitFor();
  await button("Edit receipt");
  assert.equal(await page.getByLabel("Store",{exact:true}).inputValue(), "Kyoto Market");
  await button("Close");
  await button("Tax-free");
  await page.getByText("Tokyo Shop",{exact:true}).click();
  await dialog.getByText("Photo 1 of 2").waitFor();
  await button("Zoom in");
  await page.getByRole("button",{name:"Zoom out"}).waitFor();
  await button("Next");
  await dialog.getByText("Photo 2 of 2").waitFor();
  assert.equal(await page.getByRole("button",{name:"Next", exact:true}).isDisabled(),true);
  await page.getByRole("button",{name:"Zoom in"}).waitFor();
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
  console.log("PASS: activity suggestions and overrides, forwarded batch, individual sharing, swipe, issuer URL, direct upload, deletion, PDF pages, receipt gallery, totals, cold offline launch and revocation");
} finally {
  await browser.close();
  server.close();
}

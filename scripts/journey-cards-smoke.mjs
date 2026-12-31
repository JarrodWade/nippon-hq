// Local fixture only. Point NODE_PATH to playwright-core and pass --webkit for iOS-sized WebKit.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { build } from "vite";

const { chromium, webkit } = createRequire(import.meta.url)("playwright-core");
const safari = process.argv.includes("--webkit");
const entry = resolve("scripts/journey-cards-fixture.jsx");
const source = `
  import {useState} from "react";
  import {createRoot} from "react-dom/client";
  import {DaySection, Activity} from "@/components/JourneyCards";
  import {TransitContext} from "@/components/JourneyTransfer";
  import "@/app/globals.css";
  const ideas=["Ueno Park","Ameyoko","Tokyo National Museum","Glitch Coffee"].map((title,i)=>({
    title, id:"idea-"+i, category:i===3?"coffee":"sites", area:i===1?"":"Tokyo", documents:[],
    mapUrl:i===0?"https://www.google.com/maps/search/?api=1&query=Ueno+Park":i===3?"https://www.google.com/maps/search/?api=1&query=35.68%2C139.76":null,
    ticketUrl:i===2?"https://example.org/ticket":null, startTime:null,
  }));
  function Demo(){
    const [items,setItems]=useState(ideas);
    const [message,say]=useState("");
    const actions={ cities:[], mode:"transit", edit:idea=>say("Edit "+idea.title), schedule:()=>{},
      move:(idea,patch)=>{ if(patch.scheduledDate===null){setItems(items.filter(i=>i!==idea));say("Moved to backlog");} },
      reorder:(_,id,to)=>{
        const next=items.slice();
        next.splice(to,0,...next.splice(items.findIndex(i=>i.id===id),1));
        setItems(next);
      }
    };
    const day={date:"2025-03-10",items:items.map(idea=>({
      kind:"idea", key:idea.id, label:idea.title, enter:idea.title, exit:idea.title, time:null, idea
    }))};
    return <main id="journey" className="safe-x mx-auto max-w-lg pt-3">
      <TransitContext.Provider value={{scope:"fixture",enabled:false,estimates:{}}}>
        <DaySection showTransit day={day} number={3} actions={actions} add={()=>say("Add activity")} jump={null}/>
      </TransitContext.Provider>
      {location.hash==="#controls" && <div id="other">
        <Activity idea={{...ideas[1],startTime:"14:00"}} actions={actions}/>
        <Activity idea={ideas[3]} actions={actions} backlog/>
      </div>}
      <p role="status" className="my-3 text-center text-sm">{message}</p>
      <button className="journey-action" onClick={()=>{setItems(ideas);say("")}}>Reset preview</button>
    </main>;
  }
  createRoot(document.getElementById("root")).render(<Demo/>);
`;
const pack = await build({
  define: { "process.env.NODE_ENV": '"production"' },
  configFile: false, envFile: false, logLevel: "error", resolve: { alias: { "@": resolve("src") } },
  plugins: [{ name: "cards-fixture", enforce: "pre", resolveId(id) { if(id===entry) return id; }, load(id) { if(id===entry) return source; } }],
  build: { write: false, lib: { entry, formats: ["iife"], name: "Cards" } },
});
const { output } = Array.isArray(pack) ? pack[0] : pack;
const css = output.find(f => f.fileName.endsWith(".css")).source;
const js = output.find(f => f.type === "chunk").code;
const html = '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Journey · Preview</title><style>'+css+'</style><div id="root"></div><script>'+js.replaceAll("</script","<\\/script")+"</script>";
if (process.env.PREVIEW) writeFileSync(process.env.PREVIEW,html);
const browser = safari ? await webkit.launch() : await chromium.launch({ channel:"chrome", args:["--disable-background-networking"] });
try {
  const page = await browser.newPage({isMobile:true, hasTouch:true, viewport:{width:390,height:844}});
  const errors=[];
  page.on("pageerror",e=>errors.push(e.message));
  page.setDefaultTimeout(4000);
  await page.addInitScript(()=>Object.defineProperty(navigator,"standalone",{value:true}));
  await page.route("**/*",route=>route.request().isNavigationRequest() ?
    route.fulfill({ contentType:"text/html; charset=utf-8", body:html }) : route.abort());
  await page.goto("http://localhost/");
  const cards=page.locator(".journey-stop .journey-card");
  const shot=async name=>process.env.SHOTS && page.screenshot({path:process.env.SHOTS+"/"+(safari?"webkit":"chrome")+"-"+name+".png"});
  const button=name=>page.getByRole("button",{name,exact:true});
  await cards.first().waitFor();
  for(const width of [390,320,375,768]){
    await page.setViewportSize({width,height:820});
    const heights=await cards.evaluateAll(rows=>rows.map(el=>el.offsetHeight));
    console.log(width,heights);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    assert.ok(await page.locator(".journey-shortcut,.journey-handle").evaluateAll(els=>els.length===12 && els.every(el=>el.offsetWidth>=44 && el.offsetHeight>=44)));
    if(width===390) assert.ok(heights.every(h=>h<=80));
    await shot("cards-"+width);
  }
  await page.setViewportSize({width:375,height:812});
  const pin=page.getByRole("link",{name:"Open Ueno Park in Google Maps"});
  assert.equal(await pin.getAttribute("href"),"https://www.google.com/maps/search/?api=1&query=Ueno+Park");
  const fallback=new URL(await page.getByRole("link",{name:"Open Glitch Coffee in Google Maps"}).getAttribute("href"));
  assert.equal(fallback.pathname,"/maps/search/");
  assert.equal(fallback.searchParams.get("query"),"Glitch Coffee Tokyo");
  assert.equal(await page.locator(".journey-suggestion button").count(),0);
  assert(await page.locator(".journey-suggestion a").evaluateAll(links =>
    links.every(link => link.offsetWidth === link.closest(".journey-suggestion").clientWidth)));
  const transfer=new URL(await page.locator(".journey-suggestion a").first().getAttribute("href"));
  assert.equal(transfer.pathname,"/maps/dir/");
  assert.equal(transfer.searchParams.get("travelmode"),"transit");
  await cards.first().getByText("Ueno Park").tap();
  await page.getByText("Edit Ueno Park").waitFor();
  const more=button("More actions for Ueno Park");
  await more.tap();
  assert.ok(await button("Move Ueno Park up").isDisabled());
  assert.equal(await cards.first().getByRole("link",{name:"Map",exact:true}).count(),0);
  await shot("open");
  await button("Move Ueno Park down").tap();
  await cards.nth(1).getByText("Ueno Park").waitFor();
  await more.press("Escape");
  assert.equal(await more.getAttribute("aria-expanded"),"false");
  const grip=button("Drag Ueno Park or use arrow keys");
  await grip.press("ArrowUp");
  await cards.first().getByText("Ueno Park").waitFor();
  await page.waitForTimeout(200);
  const a=await grip.boundingBox(), b=await cards.nth(2).boundingBox();
  await page.mouse.move(a.x+20,a.y+24);
  await page.mouse.down();
  await page.mouse.move(a.x+20,b.y+20,{steps:10});
  await page.mouse.up();
  await cards.nth(2).getByText("Ueno Park").waitFor();
  await page.waitForTimeout(200);
  await button("More actions for Tokyo National Museum").tap();
  assert.equal(await page.getByRole("link",{name:"Ticket",exact:true}).getAttribute("href"),"https://example.org/ticket");
  await button("To backlog").tap();
  await page.getByText("Moved to backlog").waitFor();
  assert.equal(await cards.count(),3);
  await page.goto("http://localhost/other#controls");
  await page.locator("#other").getByText("Schedule").waitFor();
  assert.equal(await page.locator("#other").getByText("To backlog").count(),1);
  const backlog=page.locator("#other .journey-card").last();
  assert.equal(await backlog.getByRole("link",{name:"Map",exact:true}).getAttribute("href"),fallback.href);
  const directions=new URL(await backlog.getByRole("link",{name:"Directions ↗"}).getAttribute("href"));
  assert.equal(directions.searchParams.get("destination"),"35.68,139.76");
  assert.deepEqual(errors,[]);
  console.log("PASS",safari?"WebKit":"Chrome","compact cards, actions, drag, arrows and non-flexible layouts");
} finally {
  await browser.close();
}

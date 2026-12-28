// From the repo root with playwright-core on NODE_PATH. Optional --webkit and SHOTS.
// Requests are intercepted in the browser. No account, server or API credentials.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { build } from "vite";

const { chromium, webkit } = createRequire(import.meta.url)("playwright-core");
const safari = process.argv.includes("--webkit");
const entry = resolve("scripts/synthetic-onboarding.jsx");
const sources = new Map([
  [entry, `
    import { createRoot } from "react-dom/client";
    import { UnlockView } from "@/components/UnlockView";
    import { ProfileSetupView } from "@/components/ProfileSetupView";
    import { InviteView } from "@/components/InviteView";
    import "@/app/globals.css";
    const query = new URLSearchParams(location.search);
    const nextPath = query.get("next") || "/";
    createRoot(document.getElementById("app")).render(location.pathname === "/unlock"
      ? <UnlockView clerkReady ticket="test-ticket" nextPath={nextPath} />
      : location.pathname === "/setup" ? <ProfileSetupView nextPath={nextPath} />
      : <InviteView token="sample" />);
  `],
  ["@clerk/nextjs", `
    export const useAuth = () => ({ isLoaded:true });
    export const useSignIn = () => ({ signIn:{} });
    export const SignUp = () => null;
    export const useSignUp = () => ({signUp:{
      ticket:async ({ticket}) => {
        if(ticket !== "test-ticket") throw Error();
        sessionStorage.setItem("ticket","accepted");
        return {};
      },
      status:"complete",
      finalize:async ({navigate}) => {
        navigate({session:{}, decorateUrl:path=>path});
        return {};
      }
    }});
  `],
]);
const bundle = await build({
  define: { "process.env.NODE_ENV": JSON.stringify("production") },
  configFile: false, envFile: false, logLevel: "error", resolve: { alias: { "@": resolve("src") } },
  plugins: [{
    name: "profile-fixtures", enforce: "pre",
    resolveId(id) { return sources.has(id) ? id : null; },
    load(id) { return sources.get(id); },
  }],
  build: { write: false, lib: { entry, formats: ["iife"], name: "Fixture" } },
});
const { output } = Array.isArray(bundle) ? bundle[0] : bundle;
const js = output.find(file => file.type === "chunk").code;
const css = output.find(file => file.fileName.endsWith(".css")).source;
const html = '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/fixture.css"><body><div id="app"></div><script src="/fixture.js"></script></body>';
const browser = safari ? await webkit.launch() : await chromium.launch({ channel: "chrome", args: ["--disable-background-networking"] });
try {
  const page = await browser.newPage({ viewport: { width: 320, height: 670 }, isMobile: true, hasTouch: true });
  page.setDefaultTimeout(5000);
  const issues = [];

  const writes = [];
  let mode = "ready";
  page.on("pageerror", error => issues.push(error.message));
  await page.addInitScript(() => {
    if (location.pathname === "/unlock" || location.search.includes("hidden")) {
      Object.defineProperty(document, "prerendering", { configurable: true, value: true });
    }
  });
  await page.route("**/*", async route => {
    const request = route.request();
    const { pathname, origin } = new URL(request.url());
    if (origin !== "https://example.test") return route.abort();
    if (pathname === "/fixture.js") return route.fulfill({ contentType: "text/javascript", body: js });
    if (pathname === "/fixture.css") return route.fulfill({ contentType: "text/css", body: css });
    if (["/unlock","/setup","/invite/sample"].includes(pathname)) return route.fulfill({ contentType: "text/html", body: html });
    if (pathname === "/api/profile" && request.method() === "POST") {
      writes.push(request.postDataJSON());
      if (mode === "error") return route.fulfill({ status: 503, json: { error: "Try again" } });
      return route.fulfill({json:mode === "fifth" ? {canCreate:true} : {ready:true}});
    }
    if (pathname === "/api/invites/sample" && request.method() === "GET")
      return route.fulfill({json:{invite:{tripName:"Kyoto"}}});
    if (pathname === "/" || pathname === "/trips/sample") return route.fulfill({contentType:"text/html",body:"Trips"});
    if (request.method() !== "GET") issues.push("Unexpected mutation");
    return route.abort();
  });
  const activate = () => page.evaluate(() => {
    Object.defineProperty(document, "prerendering", { value:false });
    document.dispatchEvent(new Event("prerenderingchange"));
  });
  const snap = async name => {
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    if (process.env.SHOTS) await page.screenshot({ path: resolve(process.env.SHOTS, `${name}-${safari ? "webkit" : "chrome"}.png`) });
  };
  await page.goto("https://example.test/unlock?next=/invite/sample");
  await page.getByText("Nippon HQ", {exact:true}).first().waitFor();
  assert.equal(await page.evaluate(() => sessionStorage.getItem("ticket")), null);
  await activate();
  await page.getByText("Join Kyoto").waitFor();
  assert.equal(await page.evaluate(() => sessionStorage.getItem("ticket")), "accepted");
  assert.deepEqual(writes, [{action:"claim"}]);
  await snap("invite-return");
  await page.goto("https://example.test/setup?hidden&next=/trips/sample");
  await page.getByText("Opening your trips…").waitFor();
  await snap("opening-trips");
  assert.equal(writes.length, 1);
  mode = "error";
  await activate();
  await page.getByRole("alert").waitFor();
  mode = "ready";
  await page.getByRole("button", {name:"Retry"}).click();
  await page.waitForURL("https://example.test/trips/sample");
  mode = "fifth";
  await page.goto("https://example.test/setup?next=//other.test");
  await page.getByLabel("Choose your name").fill("Emi");
  await snap("fifth-name");
  assert.deepEqual(writes, Array(4).fill({action:"claim"}));
  await page.getByRole("button", {name:"Open trips"}).click();
  await page.waitForURL("https://example.test/");
  assert.deepEqual(writes[4], {action:"create",name:"Emi"});
  assert.deepEqual(issues, []);
  console.log("Invitation, visible-only setup, trip join confirmation, retry, fifth profile and safe return passed.");
} finally {
  await browser.close();
}

import { expect, it, vi } from "vitest";
import { bookingLinks, destination, guideHref, searchTopics, topics } from "../public/field-guide.js";
import { guideAnswer, guideTopic } from "@/lib/field-guide";
import { POST } from "@/app/api/messages/route";
import { openTestSession, TEST_TRIP } from "./helpers";
import * as xai from "@/lib/xai";

it("uses the same guide for searchable instructions and Chat", () => {
  expect(searchTopics("How do I forward my hotel confirmation?").map(t => t.id)).toEqual(["forward"]);
  expect(searchTopics("Google sheets").map(t => t.id)).toEqual(["import"]);
  expect(searchTopics("unknownxyz")).toEqual([]);
  expect(new Set(topics.map(t => t.id)).size).toBe(topics.length);
  for (const [prompt, id] of [
    ["How do I forward my hotel confirmation?", "forward"],
    ["Where can I verify my email?", "forward"],
    ["How do I approve recommended bookings?", "import"],
    ["How do I select all imported plans?", "import"],
    ["How can I upload a Google Sheet?", "import"],
    ["How can I retry unfinished sections?", "review"],
    ["How do I change the year on a hotel spreadsheet?", "review"],
    ["Can I import photos of handwritten notes?", "import"],
    ["How do I share this trip?", "invite"],
    ["How do I invite a friend to my trip?", "invite"],
    ["How do I add a friend?", "friends"],
    ["Where is my friend code?", "friends"],
    ["How do I find a friend?", "friends"],
    ["How do I search for friends by display name?", "friends"],
    ["How do I accept a friend request?", "friends"],
    ["How do I invite someone to be a friend?", "friends"],
    ["How do I turn on Transit in Journey?", "settings"],
    ["Where is Trip Settings?", "settings"],
    ["How do I add a flight?", "bookings"],
    ["Where can I see everyone’s flights?", "bookings"],
    ["How do I hide weather in Journey?", "weather"],
    ["How do I add a city?", "cities"],
    ["Where can I fix the time zone?", "cities"],
    ["How do I set departure reminders?", "reminders"],
    ["How do I see the Daruma animations?", "motion"],
    ["How can I save an idea?", "backlog"],
    ["How do I add a drive?", "drive"],
    ["How do I upload a receipt?", "wallet"],
    ["Can I send a restaurant reservation screenshot to Chat?", "chat"],
    ["How do I keep a receipt private?", "wallet"],
    ["Where is the receipt wallet?", "wallet"],
    ["How do I save concert tickets?", "tickets"],
    ["How do I share my ticket with Robby?", "ticket-sharing"],
    ["How do I forward a ticket email?", "forward"],
    ["Can I send a ticket screenshot to Chat?", "tickets"],
    ["Where do I find a forwarded ticket?", "tickets"],
    ["How do I link my ticket to an activity?", "ticket-sharing"],
    ["How do I add a ticket to an event?", "ticket-sharing"],
    ["How do I share a ticket screenshot?", "ticket-sharing"],
    ["Can I see my tickets offline?", "offline"],
    ["How do I get my tickets without internet?", "offline"],
    ["Where can I see my saved tickets?", "ticket-sharing"],
    ["How do I give access to my ticket?", "bookings"],
    ["How do I split a receipt?", "expenses"],
    ["How can I save a tax-free receipt?", "wallet"],
    ["How do I ignore one row in review?", "review"],
    ["How can I undo ignore during import?", "review"],
    ["How do I fix an inferred checkout on an import?", "review"],
    ["How do I reorder flexible stops?", "backlog"],
    ["How do I filter the backlog by city?", "nearby"],
    ["How do I find saved places near me?", "nearby"],
    ["How do I use Leave by?", "settings"],
    ["Where is my Grok usage?", "chat"],
    ["How do I clear my chat?", "chat"],
    ["How do I use this app offline?", "offline"],
    ["How do I start a trip?", "start"],
    ["How do I undo an edit?", "history"],
    ["How do I find my Entry QR?", "entry"],
    ["How does Chat work?", "chat"],
    ["How do I add this to my home screen?", "phone"],
  ]) {
    const result = guideAnswer(prompt)!;
    expect(result?.actions[0]?.itemId, prompt).toBe(id);
    expect(result.text).toContain(topics.find(t => t.id === id)!.steps[0]);
  }
});

it("leaves edits, ambiguity and travel questions to existing Chat", () => {
  for (const text of [
    "How do I buy tickets for a concert?", "How do I get a refund for my ticket?",
    "Can I transfer my ticket?", "Where can I buy a boarding pass?",
    "How do I get to my hotel?", "How do I get to a cafe in my backlog?",
    "How is the weather in Kyoto?", "Where can I see snow in Japan?", "How can I save money on my flight?", "Can I add a bag to my flight?",
    "How do I drive from Phoenix to Montgomery?", "How do I book a train?",
    "Where can I find a friend in Kyoto?", "Where is my hotel?", "Can I invite my friend to dinner?",
    "Can you add a flight?", "Can you save sushi to my backlog?", "Yes", "Add it to Friday",
    "How do I import a PDF and add it to my trip?", "How do I invite someone? Delete my trip",
    "How do I forward this email to https://example.test", "What can you do?",
  ]) expect(guideAnswer(text), text).toBeUndefined();
  expect(guideTopic("Open the Field Guide")).toBe("index");
});

it("finds the visible Journey shortcuts and limits list links to a safe trip", () => {
  for (const term of ["motion", "animations", "Daruma", "train windows"]) {
    expect(searchTopics(term).map(t => t.id)).toContain("motion");
  }
  expect(searchTopics("shortcuts")[0].id).toBe("bookings");
  expect(guideAnswer("How do I add a friend?")?.text).toContain("display name");
  expect(guideAnswer("How do I add a friend?")?.text).not.toContain("code");
  expect(guideAnswer("How do I add a flight?")?.text).toContain("just above the dates in Journey");
  expect(destination("bookings", "trip_42")?.href).toBe("/trips/trip_42?panel=add");
  expect(bookingLinks("trip_42").map(link => link.href)).toEqual([
    "/trips/trip_42/flights", "/trips/trip_42/trains", "/trips/trip_42/stays",
  ]);
  for (const invalid of [undefined, "", "../other", "bad?panel=import", "//evil"]) {
    expect(bookingLinks(invalid)).toEqual([]);
  }
});

it("never uses an external destination, an injected path or arbitrary panel", () => {
  for (const topic of topics) {
    const url = new URL(destination(topic.id, "trip_42")!.href, "https://local.test");
    expect(url.origin).toBe("https://local.test");
    expect(url.pathname).toMatch(/^\/(?:trips\/trip_42(?:\/(?:expenses|chat|wallet))?|profile|offline\.html)?$/);
  }
  for (const id of ["weather","cities","reminders"])
    expect(destination(id, "sample")?.href).toBe("/trips/sample?panel=" + id);
  expect(destination("forward", "sample")?.href).toBe("/profile?section=forwarding");
  for (const invalid of ["__proto__", "constructor", "//evil", "../../x", "javascript:x", "https://example.test", "delete"]) {
    expect(destination(invalid, "trip")).toBeNull();
    expect(guideHref(undefined, invalid)).toBe("/field-guide.html");
    if (invalid.includes("/") || invalid.includes(":")) expect(destination("settings", invalid)?.href).toBe("/");
  }
});

it("persists a guide reply after the question, without calling Grok or issuing a write action", async () => {
  const cookie = await openTestSession();
  const spy = vi.spyOn(xai, "xaiRespond").mockRejectedValue(new Error("unexpected model call"));
  try {
    const form = new FormData();
    const question = "How do I forward my hotel confirmation?";
    form.set("text", question);
    const response = await POST(new Request("http://local/api/messages", {
      method: "POST", headers: { "sec-fetch-site": "same-origin", cookie, "x-nippon-trip": TEST_TRIP }, body: form,
    }));
    expect(response.status).toBe(200);
    const { messages } = await response.json();
    expect(messages.slice(-2)).toMatchObject([
      { role: "user", text: question },
      { role: "assistant", text: expect.stringContaining("Forwarding Emails"),
        actions: [{ kind: "field-guide", itemId: "forward" }] },
    ]);
    expect(spy).not.toHaveBeenCalled();
  } finally { spy.mockRestore(); }
});

it("ranks the specific Wallet or itinerary task first and links into the right trip", () => {
  for (const [query, id] of [
    ["tickets", "tickets"], ["ticket screenshot", "tickets"], ["share a ticket", "ticket-sharing"],
    ["private receipts", "wallet"], ["forward a ticket", "forward"], ["ticket offline", "offline"],
    ["my saved tickets", "ticket-sharing"], ["add a ticket to an event", "ticket-sharing"],
    ["share boarding passes", "ticket-sharing"], ["import email", "forward"], ["group expense", "expenses"],
    ["ignore", "review"], ["inferred checkout", "review"], ["near me", "nearby"], ["drag", "backlog"],
  ]) expect(searchTopics(query)[0]?.id, query).toBe(id);
  expect(destination("ticket-sharing", "sample")?.href).toBe("/trips/sample/wallet");
  expect(destination("wallet", "sample")?.href).toBe("/trips/sample/wallet?tab=receipts");
  expect(destination("review", "sample")?.href).toBe("/trips/sample?panel=import");
  expect(destination("nearby", "sample")?.href).toBe("/trips/sample?jump=backlog");
});

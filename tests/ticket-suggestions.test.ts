import { expect, it } from "vitest";
import type { ImportItem, TripFolderDocument } from "../src/lib/contract";
import { plainTicketLink, ticketFileHints, ticketSuggestions, ticketUrl } from "../src/lib/ticket-suggestions";

function doc(fields: Partial<TripFolderDocument> = {}): TripFolderDocument {
  return {
    id: "pass", name: "IMG_0042.png", mime: "image/png", kind: "file", status: "kept",
    category: null, imageId: "img", body: "", createdAt: "2026-05-03", attachedKind: null,
    attachedId: null, attachedLabel: null, ...fields,
  };
}

it("groups forwarded attachments only with their source and leaves ordinary files selectable", () => {
  const suggestions = ticketSuggestions([
    doc({ sourceInboundId: "first" }),
    doc({ name: "invoice.pdf", mime: "application/pdf", id: "bill", sourceInboundId: "first" }),
    doc({ kind: "email", name: "Fwd: teamLab Tickets", id: "mail", sourceInboundId: "first",
      body: "Purchased on 2026-11-15\nEntry: February 15, 2027\nQR code refreshes every minute", ticketUrl: "https://example.com/display" }),
    doc({ id: "other", sourceInboundId: "other" }),
    doc({ id: "solo" }),
    doc({ kind: "email", id: "manual", name: "Manual", body: "2027-03-05" }),
    doc({ kind: "file", mime: "text/plain" }),
    doc({ kind: "file", imageId: null }),
  ]);
  expect(suggestions.map(x => x.documentId)).toEqual(["pass", "bill", "mail", "other", "solo"]);
  expect(suggestions[0]).toMatchObject({ name: "teamLab Tickets", date: "2027-02-15", suggested: true, live: true, url: null });
  expect(suggestions[1].suggested).toBe(false);
  expect(suggestions[2]).toMatchObject({ url: "https://example.com/display", live: true, suggested: true });
  for (const source of suggestions.slice(3)) expect(source).toMatchObject({ suggested: false, live: false, date: null });
});

it("uses the local date and label of a single extracted event, never the upload time", () => {
  const item = { title: "Museum pass", kind: "idea", checkIn: "2027-04-24" } as ImportItem;
  const flight = { title: "UA 11", kind: "flight", departAt: "2027-04-25T23:58:00-07:00" } as ImportItem;
  const results = ticketSuggestions([
    doc({ extractedItems: [item] }), doc({ name: "boarding_pass.pdf", extractedItems: [flight] }),
    doc({ extractedItems: [item, flight] }), doc({ id: "first", name: "乗車券_2027年4月24日.pdf" }),
  ]);
  expect(results[0]).toMatchObject({ name: "Museum pass", date: "2027-04-24", suggested: true });
  expect(results[1]).toMatchObject({ name: "UA 11", date: "2027-04-25", suggested: true });
  expect(results[2].date).toBeNull();
  expect(results[3]).toMatchObject({ date: "2027-04-24", suggested: true });
  expect(ticketFileHints("Osaka_museum_2027-04-25.pdf")).toEqual({ name: "Osaka museum", date: "2027-04-25" });
  expect(ticketFileHints("IMG_1034.HEIC")).toEqual({ name: "", date: null });
  expect(ticketFileHints("Screenshot 2026-08-05 at 15.30.10.png")).toEqual({ name: "", date: null });
  expect(ticketFileHints("Entry May 5.pdf").date).toBeNull();
  expect(ticketFileHints("Entry 2027-05-05 to 2027-05-06.pdf").date).toBeNull();
});

it("only suggests likely ticket links, with no tracking, unauthorized protocols or embedded credentials", () => {
  expect(plainTicketLink("Your ticket:\nhttps://venue.example/view?a=1&b=2.")).toBe("https://venue.example/view?a=1&b=2");
  expect(plainTicketLink("https://venue.example/e-ticket/a")).toBe("https://venue.example/e-ticket/a");
  for (const url of ["javascript:alert(1)", "http://tickets.example.com", "https://username:pw@tickets.example.com",
    "https://127.0.0.1", "https://localhost", "https://[::1]", "https://example.com/" + "x".repeat(4096)]) {
    expect(ticketUrl(url)).toBeNull();
  }
  for (const url of ["https://track.example.com/tickets", "https://example.com/tickets?utm_source=s",
    "https://example.com/privacy", "https://example.com/unsubscribe", "https://example.com/qr.png"]) {
    expect(plainTicketLink("View ticket: " + url)).toBeNull();
  }
  expect(plainTicketLink("Visit https://tickets.example.com/contact-us")).toBeNull();
});

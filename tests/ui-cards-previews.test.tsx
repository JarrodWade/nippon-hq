import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { Bootstrap, Expense } from "../src/lib/contract";

const mockExpenses: Expense[] = [
  {
    id: "exp-draft",
    status: "draft",
    payload: {
      schema: "nippon-hq.expense.v1",
      id: "exp-draft",
      trip: "Nippon V3",
      description: "Ichiran Ramen Shibuya",
      merchant: { name: "Ichiran Shibuya", originalName: "一蘭 渋谷店" },
      date: "2026-05-14",
      paidBy: "Jarrod",
      participants: ["Jarrod", "Joel", "Robby", "Sam"],
      splits: [
        { name: "Jarrod", jpy: 1200, usd: 8 },
        { name: "Joel", jpy: 1200, usd: 8 },
        { name: "Robby", jpy: 1200, usd: 8 },
        { name: "Sam", jpy: 1200, usd: 8 },
      ],
      lineItems: [{ original: "天然とんこつラーメン", translated: "Tonkotsu Ramen", quantity: 4, amountJpy: 4800 }],
      taxJpy: 0,
      totalJpy: 4800,
      totalUsd: 32,
      fx: { rate: 1 / 150, source: "frankfurter", asOf: "2026-05-14", isFallback: false },
      notes: "",
      submittedBy: "Jarrod",
      createdAt: "2026-05-14T10:00:00Z",
    },
    trackerNote: "2026-05-14 Ichiran Ramen Shibuya with Joel, Robby, and Sam 4800 JPY",
    canSendToTracker: true,
    error: null,
    retryAt: null,
  },
  {
    id: "exp-failed",
    status: "failed",
    payload: {
      schema: "nippon-hq.expense.v1",
      id: "exp-failed",
      trip: "Nippon V3",
      description: "Narita Express Tickets",
      merchant: { name: "JR East", originalName: "JR東日本" },
      date: "2026-05-12",
      paidBy: "Joel",
      participants: ["Jarrod", "Joel"],
      splits: [
        { name: "Jarrod", jpy: 3250, usd: 21.67 },
        { name: "Joel", jpy: 3250, usd: 21.67 },
      ],
      lineItems: [],
      taxJpy: 0,
      totalJpy: 6500,
      totalUsd: 43.33,
      fx: { rate: 1 / 150, source: "frankfurter", asOf: "2026-05-12", isFallback: false },
      notes: "",
      submittedBy: "Joel",
      createdAt: "2026-05-12T08:00:00Z",
    },
    trackerNote: "2026-05-12 Narita Express Tickets with Jarrod 6500 JPY",
    canSendToTracker: true,
    error: "Tracker token expired.",
    retryAt: null,
  },
  ...["exp-sent-1", "exp-sent-2", "exp-sent-3"].map(
    (id, i): Expense => ({
      id,
      status: "sent",
      payload: {
        schema: "nippon-hq.expense.v1",
        id,
        trip: "Nippon V3",
        description: `Sent Dinner ${i + 1}`,
        merchant: { name: `Izakaya ${i + 1}`, originalName: "" },
        date: `2026-05-1${i + 1}`,
        paidBy: "Jarrod",
        participants: ["Jarrod", "Joel", "Robby", "Sam"],
        splits: [
          { name: "Jarrod", jpy: 2000, usd: 13.33 },
          { name: "Joel", jpy: 2000, usd: 13.33 },
          { name: "Robby", jpy: 2000, usd: 13.33 },
          { name: "Sam", jpy: 2000, usd: 13.34 },
        ],
        lineItems: [],
        taxJpy: 0,
        totalJpy: 8000,
        totalUsd: 53.33,
        fx: { rate: 1 / 150, source: "frankfurter", asOf: "2026-05-11", isFallback: false },
        notes: "",
        submittedBy: "Jarrod",
        createdAt: "2026-05-11T12:00:00Z",
      },
      trackerNote: undefined,
      canSendToTracker: false,
      error: null,
      retryAt: null,
    }),
  ),
];

const mockBootstrap = {
  trip: { id: "trip-nippon-v3", name: "Nippon V3", startDate: "2026-05-10", endDate: "2026-05-24" },
  me: { id: "m-jarrod", name: "Jarrod", photoUrl: null },
  members: [
    { id: "m-jarrod", name: "Jarrod", photoUrl: null },
    { id: "m-joel", name: "Joel", photoUrl: null },
    { id: "m-robby", name: "Robby", photoUrl: null },
    { id: "m-sam", name: "Sam", photoUrl: null },
  ],
  status: { tracker: "live", llm: "live", legacyTrackerToken: false },
  unmatchedMail: [],
} as unknown as Bootstrap;

vi.mock("next/navigation", () => ({
  useParams: () => ({ tripId: "trip-nippon-v3" }),
  usePathname: () => "/trips/trip-nippon-v3/expenses",
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock("../src/components/TripProvider", () => ({
  useTrip: () => ({
    bootstrap: mockBootstrap,
    expenses: mockExpenses,
    loading: false,
    expensesError: null,
    refresh: vi.fn(),
    refreshExpenses: vi.fn(),
    requireMember: () => true,
    showToast: vi.fn(),
    upsertExpenseLocal: vi.fn(),
  }),
}));

import { DocumentThumbs } from "../src/components/DocumentAttach";
import { DocumentViewer } from "../src/components/DocumentViewer";
import { ExpenseCard } from "../src/components/ExpenseCard";
import { ExpensesView } from "../src/components/ExpensesView";

describe("Expenses cards UI", () => {
  it("shows the Draft sent notice once above the list and collapses settled cards while keeping draft/failed collapsible", () => {
    const html = renderToStaticMarkup(
      <ExpensesView
        summaryOverride={{
          loggedCount: 4,
          loggedTotalJpy: 30500,
          loggedTotalUsd: 203.33,
          draftCount: 1,
          failedCount: 1,
        }}
      />,
    );

    const hintMatches = html.match(/In Payments → Paste from notes, choose who paid and check the split\./g) ?? [];
    expect(hintMatches).toHaveLength(1);
    expect(html).toContain("3 drafts sent.");

    // ExpenseSummaryCard train-stop styling preserved
    expect(html).toContain("EX");
    expect(html).toContain("精算");
    expect(html).toContain("確定");
    expect(html).toContain("下書");
    expect(html).toContain("要確認");

    // 3 sent cards start collapsed, 2 active (draft + failed) start expanded and remain collapsible
    expect((html.match(/data-open="false"/g) ?? [])).toHaveLength(3);
    expect((html.match(/data-open="true"/g) ?? [])).toHaveLength(2);
    expect((html.match(/aria-expanded="false"/g) ?? [])).toHaveLength(4); // 3 sent cards + TrackerTokenPanel Manage button
    expect((html.match(/aria-expanded="true"/g) ?? [])).toHaveLength(2); // 1 draft + 1 failed
  });

  it("keeps concise sent hint on standalone ExpenseCard for ChatView usage", () => {
    const sentExpense = mockExpenses.find((e) => e.status === "sent")!;
    const html = renderToStaticMarkup(React.createElement(ExpenseCard, { expense: sentExpense }));
    expect(html).toContain("Draft sent. In Payments → Paste from notes, choose who paid and check the split.");
  });

  it("keeps Send tracker draft reachable on a logged card that can still send", () => {
    const logged: Expense = {
      ...mockExpenses[0]!,
      id: "exp-logged-send",
      status: "logged",
      canSendToTracker: true,
      payload: { ...mockExpenses[0]!.payload, id: "exp-logged-send", description: "Logged ramen" },
    };
    const html = renderToStaticMarkup(React.createElement(ExpenseCard, { expense: logged }));
    expect(html).toContain("Send tracker draft");
    expect(html).toContain('data-open="true"');
  });

  it("keeps Log and send draft reachable if a draft card is collapsed", () => {
    const html = renderToStaticMarkup(React.createElement(ExpenseCard, { expense: mockExpenses[0]! }));
    expect(html).toContain("Log &amp; send draft");
  });
});

describe("Document previews and thumbs UI", () => {
  it("renders compact lazy tappable thumbnails and PDF chips in DocumentThumbs", () => {
    const html = renderToStaticMarkup(
      React.createElement(DocumentThumbs, {
        documents: [
          { id: "img-1", name: "boarding-pass.jpg", mime: "image/jpeg" },
          { id: "pdf-1", name: "Park-Hyatt-Tokyo-Confirmation-2026.pdf", mime: "application/pdf" },
        ],
      }),
    );

    expect(html).not.toContain("/api/images/");
    expect(html).toContain('aria-haspopup="dialog"');
    expect(html).toContain("Preview boarding-pass.jpg");
    expect(html).toContain("PDF");
    expect(html).toContain("Park-Hyatt-Tokyo-Confirmation-2026.pdf");
  });

  it("renders email body immediately with linked URLs, taller PDF preview with primary Open PDF action, and Office file card", () => {
    const emailHtml = renderToStaticMarkup(
      React.createElement(DocumentViewer, {
        documents: [
          {
            id: "doc-email",
            documentId: "doc-email",
            kind: "email",
            name: "Park Hyatt Tokyo Confirmation",
            mime: "text/plain",
            url: null,
            body: "Reservation confirmed! Manage at https://hyatt.example.com/booking/12345",
            attachedLabel: "Park Hyatt Tokyo",
          },
        ],
        onClose: () => {},
      }),
    );
    expect(emailHtml).toContain("Reservation confirmed!");
    expect(emailHtml).toContain('href="https://hyatt.example.com/booking/12345"');
    expect(emailHtml).not.toContain("Loading preview");

    const pdfHtml = renderToStaticMarkup(
      React.createElement(DocumentViewer, {
        documents: [
          {
            id: "pdf-1",
            name: "shinkansen-e-ticket.pdf",
            mime: "application/pdf",
            url: "/api/images/pdf-1",
          },
        ],
        onClose: () => {},
      }),
    );
    expect(pdfHtml).toContain("Open PDF ↗");
    expect(pdfHtml).toContain("h-[min(78dvh,640px)]");

    const docxHtml = renderToStaticMarkup(
      React.createElement(DocumentViewer, {
        documents: [
          {
            id: "docx-1",
            name: "Kyoto-Ryokan-Directions.docx",
            mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
            url: "/api/images/docx-1",
          },
        ],
        onClose: () => {},
      }),
    );
    expect(docxHtml).toContain("DOC");
    expect(docxHtml).toContain("Open / Download ↗");
    expect(docxHtml).not.toContain("Preview unavailable for this file type.");

    const photoHtml = renderToStaticMarkup(
      React.createElement(DocumentViewer, {
        documents: [
          {
            id: "img-1",
            name: "Boarding Pass QR.jpg",
            mime: "image/jpeg",
            url: "/api/images/img-1",
          },
        ],
        onClose: () => {},
      }),
    );
    expect(photoHtml).toContain("<dialog");
    expect(photoHtml).toContain("Zoom 2×");
    expect(photoHtml).toContain("Original ↗");
    expect(photoHtml).toContain("bg-black/70");
  });
});

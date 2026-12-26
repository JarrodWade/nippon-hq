import { beforeEach, describe, expect, it } from "vitest";
import {
  BOOTSTRAP_BODY_PREVIEW_MAX,
  clearDocumentTextCache,
  documentBadgeInfo,
  folderDocToViewable,
  formatFileSize,
  getCachedDocumentText,
  isCsvDocument,
  isIosWebKit,
  isPdfDocument,
  setCachedDocumentText,
  shouldFetchEmailBody,
  tripDocToViewable,
} from "../src/components/document-viewer-helpers";

describe("document viewer helpers", () => {
  beforeEach(() => {
    clearDocumentTextCache();
  });

  it("avoids refetching email body when full body is already in memory", () => {
    expect(
      shouldFetchEmailBody({
        kind: "email",
        documentId: "doc-1",
        body: "Booking confirmed for Park Hyatt Tokyo. Check-in May 12.",
      }),
    ).toBe(false);

    expect(
      shouldFetchEmailBody({
        kind: "email",
        documentId: "doc-2",
        body: "x".repeat(BOOTSTRAP_BODY_PREVIEW_MAX - 1),
      }),
    ).toBe(false);
  });

  it("fetches email body only when in-memory body is truncated or empty", () => {
    expect(
      shouldFetchEmailBody({
        kind: "email",
        documentId: "doc-3",
        body: "x".repeat(BOOTSTRAP_BODY_PREVIEW_MAX),
      }),
    ).toBe(true);

    expect(
      shouldFetchEmailBody({
        kind: "email",
        documentId: "doc-4",
        body: "",
      }),
    ).toBe(true);

    expect(
      shouldFetchEmailBody({
        kind: "file",
        documentId: "doc-5",
        body: "",
      }),
    ).toBe(false);
  });

  it("caches fetched document text per session", () => {
    expect(getCachedDocumentText("email:doc-1")).toBeUndefined();
    setCachedDocumentText("email:doc-1", "Full email content");
    expect(getCachedDocumentText("email:doc-1")).toBe("Full email content");
  });

  it("detects iOS WebKit and distinguishes desktop/Android", () => {
    expect(isIosWebKit("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)", "iPhone", 5)).toBe(true);
    expect(isIosWebKit("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", "MacIntel", 5)).toBe(true);
    expect(isIosWebKit("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", "MacIntel", 0)).toBe(false);
    expect(isIosWebKit("Mozilla/5.0 (Linux; Android 15; Pixel 9)", "Linux armv8l", 5)).toBe(false);
  });

  it("maps folder and trip documents to viewable items and badges", () => {
    const viewable = tripDocToViewable({ id: "img 1", name: "ticket.pdf", mime: "application/pdf" });
    expect(viewable.url).toBe("/api/images/img%201");
    expect(isPdfDocument(viewable)).toBe(true);
    expect(documentBadgeInfo(viewable).shortLabel).toBe("PDF");

    const csv = folderDocToViewable({
      id: "d-csv",
      name: "budget.csv",
      mime: "text/csv",
      kind: "file",
      status: "kept",
      category: null,
      imageId: "img-csv",
      body: "",
      createdAt: "2026-05-01T00:00:00Z",
      attachedKind: null,
      attachedId: null,
      attachedLabel: null,
    });
    expect(isCsvDocument(csv)).toBe(true);
    expect(documentBadgeInfo(csv).shortLabel).toBe("CSV");
    expect(formatFileSize(245_760)).toBe("240 KB");
  });
});

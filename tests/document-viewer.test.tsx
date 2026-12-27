import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeAll, describe, expect, it } from "vitest";
import { GET as readImage } from "../src/app/api/images/[id]/route";
import { POST as uploadImage } from "../src/app/api/images/route";
import { readFileSync } from "node:fs";
import path from "node:path";
import { DocumentViewer } from "../src/components/DocumentViewer";
import { downloadUrlFor } from "../src/components/document-viewer-helpers";
import { pdfWithText } from "../src/lib/pdf-text";
import { openTestSession } from "./helpers";

describe("DocumentViewer PDF lightbox", () => {
  it("renders a full-screen dialog with Close viewer / Done button and no raw target=_blank PDF link", () => {
    const html = renderToStaticMarkup(
      React.createElement(DocumentViewer, {
        documents: [
          {
            id: "doc-haruka",
            name: "haruka-ticket.pdf",
            mime: "application/pdf",
            url: "/api/images/img-haruka",
            kind: "file",
          },
        ],
        onClose: () => {},
      }),
    );

    expect(html).toContain("<dialog");
    expect(html).toContain('aria-label="Close viewer"');
    expect(html).toContain("Done");
    expect(html).toContain("haruka-ticket.pdf");
    expect(html).toContain("Save");
    expect(html).not.toContain('target="_blank"');
    expect(html).not.toContain("Open PDF in viewer");
  });

  it("opens ImportSheet originals in the in-app viewer instead of a new tab", () => {
    const source = readFileSync(path.join(process.cwd(), "src/components/ImportSheet.tsx"), "utf8");
    expect(source).toContain("DocumentViewer");
    expect(source).toContain("folderDocToViewable");
    expect(source).toContain("View original");
    expect(source).not.toContain('target="_blank"');
    const viewer = readFileSync(path.join(process.cwd(), "src/components/DocumentViewer.tsx"), "utf8");
    expect(viewer).toContain('aria-label="Close viewer"');
    expect(viewer).toContain("Done");
  });

  it("formats download URLs cleanly with download=1", () => {
    expect(downloadUrlFor("/api/images/abc")).toBe("/api/images/abc?download=1");
    expect(downloadUrlFor("/api/images/abc?t=1")).toBe("/api/images/abc?t=1&download=1");
  });
});

describe("GET /api/images/[id]?download=1", () => {
  beforeAll(() => {
    process.env.VITEST = "true";
    process.env.PGLITE_MEMORY = "1";
  });

  it("returns attachment disposition when download=1 and inline otherwise", async () => {
    const cookie = await openTestSession("Jarrod");
    const pdf = pdfWithText("Haruka Ticket");
    const form = new FormData();
    form.append("file", new File([new Uint8Array(pdf)], "haruka.pdf", { type: "application/pdf" }));
    const uploaded = await uploadImage(
      new Request("http://local/api/images", {
        method: "POST",
        headers: { "sec-fetch-site": "same-origin", cookie, "x-nippon-trip": "trip-nippon-v3" },
        body: form,
      }),
    );
    expect(uploaded.status).toBe(200);
    const { id } = (await uploaded.json()) as { id: string };

    const inlineRes = await readImage(
      new Request(`http://local/api/images/${id}`, { headers: { cookie } }),
      { params: Promise.resolve({ id }) },
    );
    expect(inlineRes.status).toBe(200);
    expect(inlineRes.headers.get("content-disposition")).toContain("inline;");

    const dlRes = await readImage(
      new Request(`http://local/api/images/${id}?download=1`, { headers: { cookie } }),
      { params: Promise.resolve({ id }) },
    );
    expect(dlRes.status).toBe(200);
    expect(dlRes.headers.get("content-disposition")).toContain("attachment;");
  });
});

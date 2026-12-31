import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  ChatMarkdown,
  parseInlineTokens,
  parseMarkdownBlocks,
} from "@/components/ChatMarkdown";

describe("ChatMarkdown parser", () => {
  it("parses bold times and Japanese names cleanly", () => {
    const tokens = parseInlineTokens(
      "Leave around **17:30** for **Kanamoto Hall (札幌市民ホール)**.",
    );
    expect(tokens).toEqual([
      { type: "text", value: "Leave around " },
      { type: "bold", children: [{ type: "text", value: "17:30" }] },
      { type: "text", value: " for " },
      { type: "bold", children: [{ type: "text", value: "Kanamoto Hall (札幌市民ホール)" }] },
      { type: "text", value: "." },
    ]);
  });

  it("parses italic and inline code without clashing with bold", () => {
    const tokens = parseInlineTokens("Use `IC card` for *fast* gates and 2 * 3 = 6.");
    expect(tokens).toEqual([
      { type: "text", value: "Use " },
      { type: "code", value: "IC card" },
      { type: "text", value: " for " },
      { type: "italic", children: [{ type: "text", value: "fast" }] },
      { type: "text", value: " gates and 2 * 3 = 6." },
    ]);
  });

  it("parses markdown links and bare URLs while trimming trailing punctuation", () => {
    const tokens = parseInlineTokens(
      "Book on [Smart EX](https://smart-ex.jp/en/) or visit https://example.com/map).",
    );
    expect(tokens).toEqual([
      { type: "text", value: "Book on " },
      { type: "link", label: "Smart EX", href: "https://smart-ex.jp/en/" },
      { type: "text", value: " or visit " },
      { type: "link", label: "example.com", href: "https://example.com/map" },
      { type: "text", value: ")." },
    ]);
  });

  it("turns citation markers and bare URLs into site-name links", () => {
    const tokens = parseInlineTokens(
      "Try Ramen Yokocho [[2]] (https://japanactivity.com/sapporo-ramen-yokocho-guide) or a food tour [[4]](https://www.magical-trip.com/media/sapporo-food-tour).",
    );
    expect(tokens).toEqual([
      { type: "text", value: "Try Ramen Yokocho " },
      {
        type: "link",
        label: "japanactivity.com",
        href: "https://japanactivity.com/sapporo-ramen-yokocho-guide",
      },
      { type: "text", value: " or a food tour " },
      {
        type: "link",
        label: "magical-trip.com",
        href: "https://www.magical-trip.com/media/sapporo-food-tour",
      },
      { type: "text", value: "." },
    ]);
  });

  it("keeps a human markdown label and hides numeric citation labels", () => {
    expect(parseInlineTokens("[Smart EX](https://smart-ex.jp/en/)")).toEqual([
      { type: "link", label: "Smart EX", href: "https://smart-ex.jp/en/" },
    ]);
    expect(parseInlineTokens("[4](https://www.magical-trip.com/sapporo)")).toEqual([
      {
        type: "link",
        label: "magical-trip.com",
        href: "https://www.magical-trip.com/sapporo",
      },
    ]);
  });

  it("renders citation links without raw URLs or [[n]] markers", () => {
    const html = renderToStaticMarkup(
      React.createElement(ChatMarkdown, {
        text: "See [[2]] (https://japanactivity.com/sapporo-ramen-yokocho-guide) and https://www.magical-trip.com/media/sapporo-food-tour.",
      }),
    );
    expect(html).toContain('href="https://japanactivity.com/sapporo-ramen-yokocho-guide"');
    expect(html).toContain(">japanactivity.com</a>");
    expect(html).toContain('href="https://www.magical-trip.com/media/sapporo-food-tour"');
    expect(html).toContain(">magical-trip.com</a>");
    expect(html).not.toContain("[[2]]");
    expect(html).not.toContain(">https://japanactivity.com");
    expect(html).not.toContain(">https://www.magical-trip.com");
  });

  it("rejects javascript: links as plain text", () => {
    const tokens = parseInlineTokens("[Click](javascript:alert(1))");
    expect(tokens).toEqual([{ type: "text", value: "[Click](javascript:alert(1))" }]);
  });

  it("keeps choice numbers when restaurant descriptions break up the list", () => {
    const text = [
      "1. **Grill** · food · Ueno\nCounter seats.",
      "2. **Cafe** · coffee · Asakusa\nGood for breakfast.",
      "3. **Diner** · food · Ginza\nOpen late.",
    ].join("\n\n");
    const html = renderToStaticMarkup(React.createElement(ChatMarkdown, { text }));
    expect([...html.matchAll(/<ol\b[^>]*start="(\d+)"/g)].map(match => match[1])).toEqual(["1", "2", "3"]);
  });

  it("splits paragraphs, headings, lists, and blockquotes", () => {
    const blocks = parseMarkdownBlocks([
      "## Plan",
      "",
      "Line one",
      "Line two",
      "",
      "- Ramen",
      "* Coffee",
      "• Shrine",
      "",
      "1. First",
      "2. Second",
      "",
      "> Tip: use exit 31",
    ].join("\n"));

    expect(blocks).toEqual([
      { type: "heading", level: 2, text: "Plan" },
      { type: "paragraph", lines: ["Line one", "Line two"] },
      { type: "ul", items: ["Ramen", "Coffee", "Shrine"] },
      { type: "ol", start: 1, items: ["First", "Second"] },
      { type: "blockquote", lines: ["Tip: use exit 31"] },
    ]);
  });
});

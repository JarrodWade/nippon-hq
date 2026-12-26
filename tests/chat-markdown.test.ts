import { describe, expect, it } from "vitest";
import { parseInlineTokens, parseMarkdownBlocks } from "@/components/ChatMarkdown";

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
      { type: "link", label: "https://example.com/map", href: "https://example.com/map" },
      { type: "text", value: ")." },
    ]);
  });

  it("rejects javascript: links as plain text", () => {
    const tokens = parseInlineTokens("[Click](javascript:alert(1))");
    expect(tokens).toEqual([{ type: "text", value: "[Click](javascript:alert(1))" }]);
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
      { type: "ol", items: ["First", "Second"] },
      { type: "blockquote", lines: ["Tip: use exit 31"] },
    ]);
  });
});

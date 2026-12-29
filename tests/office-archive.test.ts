import { expect, it } from "vitest";
import { WORD } from "../src/lib/office";
import { extractOfficeText } from "../src/lib/office-text";
import { packageXml, wordParts } from "./office-fixtures";

function read(body: string) {
  return extractOfficeText(packageXml({
    ...wordParts,
    "word/document.xml": '<w:document xmlns:w="urn:word"><w:body>' + body + "</w:body></w:document>",
  }), WORD);
}

const p = (text: string) => "<w:p><w:r><w:t>" + text + "</w:t></w:r></w:p>";
const cell = (body: string) => "<w:tc>" + body + "</w:tc>";
const row = (...cells: string[]) => "<w:tr>" + cells.map(cell).join("") + "</w:tr>";

it("keeps Word table headings, sparse columns and multi-paragraph text on separate rows across tables", async () => {
  const body = Array.from({ length: 5 }, (_, i) =>
    '<w:p><w:pPr><w:pStyle w:val="Heading2"/></w:pPr><w:r><w:t>Part ' + i + "</w:t></w:r></w:p>" +
    "<w:tbl>" + row(p("Date"), p("Room"), p("Notes")) +
    row(p("June " + (10 + i)), "<w:p/>", p("One") + p("Two</w:t><w:br/><w:t>Three | Four")) +
    row("", p("Twin"), p("Late\narrival")) + "</w:tbl>").join("");
  const lines = (await read(body)).split("\n").map(line => line.split("|").map(s => s.trim().replace(/\s+/g, " ")));
  expect(lines).toHaveLength(20);
  for (let i = 0; i < 5; i++) expect(lines.slice(i * 4, i * 4 + 4)).toEqual([
    ["# Part " + i], ["Date", "Room", "Notes", ""],
    ["June " + (10 + i), "", "One Two Three ¦ Four", ""], ["", "Twin", "Late arrival", ""],
  ]);
});

it("preserves soft lines outside tables, tab spacing and omitted or merged Word grid positions", async () => {
  const text = await read(p("A</w:t><w:tab/><w:t>B</w:t><w:br/><w:t>C</w:t><w:cr/><w:t>D") +
    '<w:tbl><w:tr><w:trPr><w:gridBefore w:val="1"/><w:gridAfter w:val="1"/></w:trPr>' +
    cell('<w:tcPr><w:gridSpan w:val="2"/></w:tcPr>' + p("Merged")) + cell(p("End")) +
    "</w:tr></w:tbl><w:del>" + p("Deleted") + "</w:del>");
  const lines = text.split("\n");
  expect(lines.slice(0, 3)).toEqual(["A B", "C", "D"]);
  expect(lines[3].split("|").map(s => s.trim())).toEqual(["", "Merged", "", "End", "", ""]);
  expect(text).not.toContain("Deleted");
  await expect(read('<w:tbl>' + row('<w:tcPr><w:gridSpan w:val="999999999"/></w:tcPr>' + p("X")) + '</w:tbl>'))
    .rejects.toMatchObject({ status: 400 });
});

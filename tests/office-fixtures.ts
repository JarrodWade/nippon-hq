import { crc32, deflateRawSync } from "node:zlib";
import { EXCEL, WORD } from "../src/lib/office";

// Small deflated OOXML packages with a real central directory and checksums.
export function packageXml(files: Record<string, string>) {
  const chunks: Buffer[] = [];
  const directory: Buffer[] = [];
  let offset = 0;
  for (const [path, xml] of Object.entries(files)) {
    const name = Buffer.from(path);
    const bytes = Buffer.from(xml);
    const packed = deflateRawSync(bytes);
    const header = Buffer.alloc(30);
    header.writeUInt32LE(0x04034b50);
    header.writeUInt16LE(20, 4);
    header.writeUInt16LE(8, 8);
    header.writeUInt32LE(crc32(bytes), 14);
    header.writeUInt32LE(packed.length, 18);
    header.writeUInt32LE(bytes.length, 22);
    header.writeUInt16LE(name.length, 26);
    chunks.push(header, name, packed);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50);
    header.copy(central, 6, 4);
    central.writeUInt32LE(offset, 42);
    directory.push(central, name);
    offset += header.length + name.length + packed.length;
  }
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(directory.length / 2, 8);
  end.writeUInt16LE(directory.length / 2, 10);
  end.writeUInt32LE(Buffer.concat(directory).length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...chunks, ...directory, end]);
}

export const wordParts = {
  "[Content_Types].xml": `<Types><Override PartName="/word/document.xml" ContentType="${WORD}.main+xml"/></Types>`,
  "word/document.xml": `<w:document xmlns:w="urn:word"><w:body>
    <w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Day 1 — 2027-01-07</w:t></w:r></w:p>
    <w:tbl><w:tr><w:tc><w:p><w:r><w:t>Drive with Sean</w:t></w:r></w:p></w:tc>
    <w:tc><w:p><w:r><w:t>Phoenix → Montgomery</w:t></w:r></w:p></w:tc></w:tr></w:tbl>
    <w:p><w:r><w:instrText>unsafe field</w:instrText></w:r></w:p></w:body></w:document>`,
};
export const word = packageXml(wordParts);
export const excel = packageXml({
  "[Content_Types].xml": `<Types><Override PartName="/xl/workbook.xml" ContentType="${EXCEL}.main+xml"/></Types>`,
  "xl/workbook.xml": '<workbook xmlns:r="urn:rels"><sheets><sheet name="Meals" r:id="b"/><sheet name="Ideas" r:id="a"/><sheet name="Secret" r:id="c" state="hidden"/></sheets></workbook>',
  "xl/_rels/workbook.xml.rels": '<Relationships><Relationship Id="a" Target="worksheets/sheet1.xml"/><Relationship Id="b" Target="/xl/worksheets/sheet2.xml"/></Relationships>',
  "xl/styles.xml": '<styleSheet><cellXfs><xf numFmtId="0"/><xf numFmtId="14"/><xf numFmtId="20"/></cellXfs></styleSheet>',
  "xl/sharedStrings.xml": '<sst><si><r><t>Lunch at </t></r><r><t>Soup &amp; Co.</t></r></si></sst>',
  "xl/worksheets/sheet2.xml": '<worksheet><cols><col min="4" max="4" hidden="1"/></cols><sheetData><row><c r="A1" s="1"><v>46394</v></c><c r="B1" s="2"><v>0.5</v></c><c r="C1" t="s"><v>0</v></c><c r="D1"><v>Secret</v></c></row></sheetData></worksheet>',
  "xl/worksheets/sheet1.xml": '<worksheet><sheetData><row><c t="inlineStr"><is><t>Maybe 京都庭園</t></is></c><c><f>WEBSERVICE("unsafe")</f><v>Secret</v></c></row><row hidden="1"><c><v>Secret</v></c></row></sheetData></worksheet>',
});

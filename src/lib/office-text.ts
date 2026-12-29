import { crc32 } from "node:zlib";
import { SaxesParser } from "saxes";
import { fromBufferPromise } from "yauzl";
import { EXCEL, OFFICE_HELP, WORD } from "./office";

function invalid(): never {
  throw Object.assign(new Error(OFFICE_HELP), { status: 400 });
}

// No filesystem, general-purpose Office renderer, external relationships or macro engine.
// Bound both declared sizes and bytes actually inflated, then bound XML and text expansion.
async function parts(bytes: Buffer) {
  if (bytes.length > 8 * 1024 ** 2 || bytes.readUInt32LE() !== 0x04034b50) invalid();
  const zip = await fromBufferPromise(bytes, { strictFileNames: true });
  const xml = new Map<string, string>();
  const seen = new Set<string>();
  let total = 0;
  try {
    if (zip.entryCount > 512) invalid();
    for await (const entry of zip.eachEntry()) {
      const name = entry.fileName;
      const key = name.toLowerCase();
      if (seen.has(key) || entry.isEncrypted() || name.length > 512 || name.includes("\0") ||
          /vbaproject|activex\/|macrosheets\//i.test(name)) invalid();
      seen.add(key);
      if (!/^(?:\[Content_Types\]\.xml|word\/document\.xml|xl\/(?:workbook|styles|sharedStrings|worksheets\/sheet\d+)\.xml|xl\/_rels\/workbook\.xml\.rels)$/.test(name)) continue;
      total += entry.uncompressedSize;
      if (entry.uncompressedSize > 4 * 1024 ** 2 || total > 12 * 1024 ** 2) invalid();
      const stream = await zip.openReadStreamPromise(entry);
      const chunks: Buffer[] = [];
      let size = 0;
      for await (const chunk of stream) {
        size += chunk.length;
        if (size > entry.uncompressedSize) invalid();
        chunks.push(chunk);
      }
      const data = Buffer.concat(chunks);
      if (size !== entry.uncompressedSize || crc32(data) !== entry.crc32) invalid();
      xml.set(name, new TextDecoder("utf-8", { fatal: true }).decode(data));
    }
  } finally {
    zip.close();
  }
  return xml;
}

type Attributes = Record<string, string>;
type Visitor = {
  open?: (name: string, attrs: Attributes, parent?: string) => void;
  text?: (name: string, value: string) => void;
  close?: (name: string) => void;
};

function parse(xml: string | undefined, root: string, visitor: Visitor) {
  if (!xml || /<!DOCTYPE/i.test(xml)) invalid();
  const parser = new SaxesParser();
  const stack: string[] = [];
  let nodes = 0;
  parser.on("opentag", tag => {
    const name = tag.name.split(":").pop()!;
    if ((!stack.length && name !== root) || stack.length >= 64 || ++nodes > 100000) invalid();
    visitor.open?.(name, tag.attributes, stack.at(-1));
    stack.push(name);
  });
  parser.on("text", value => visitor.text?.(stack.at(-1)!, value));
  parser.on("cdata", value => visitor.text?.(stack.at(-1)!, value));
  parser.on("closetag", () => {
    const name = stack.pop()!;
    visitor.close?.(name);
  });
  parser.write(xml).close();
}

type Emit = (value: string) => void;
function word(xml: string, emit: Emit) {
  let cellDepth = 0;
  let span = 1;
  let after = 0;
  let deleted = 0;
  const lineBreak = () => emit(cellDepth ? " " : "\n");
  function columns(attrs: Attributes) {
    const n = Number(attrs["w:val"]);
    if (!Number.isInteger(n) || n < 0 || n > 16384) invalid();
    return n;
  }
  parse(xml, "document", {
    open(name, attrs, parent) {
      if (name === "del") deleted++;
      if (deleted) return;
      if (name === "tc") cellDepth++;
      // Preserve grid positions even where Word omits or merges cells.
      if (!cellDepth && parent === "trPr") {
        if (name === "gridBefore") emit(" | ".repeat(columns(attrs)));
        if (name === "gridAfter") after = columns(attrs);
      }
      if (cellDepth === 1 && parent === "tcPr" && name === "gridSpan") span = Math.max(1, columns(attrs));
      if (name === "pStyle" && /heading|title/i.test(attrs["w:val"] ?? "")) emit("# ");
      if (name === "br" || name === "cr") lineBreak();
      if (name === "tab") emit(" ");
    },
    text(name, value) {
      // Literal pipes and embedded newlines must not create columns or rows.
      if (name === "t" && !deleted) emit(cellDepth ? value.replace(/[|｜]/g, "¦").replace(/[\r\n]/g, " ") : value);
    },
    close(name) {
      if (name === "del") { deleted--; return; }
      if (deleted) return;
      if (name === "tc") {
        cellDepth--;
        if (cellDepth) emit(" ; ");
        else { emit(" | ".repeat(span)); span = 1; }
      }
      if (name === "tr" && !cellDepth) {
        emit(" | ".repeat(after));
        after = 0;
      }
      if (name === "tr" || name === "p") lineBreak();
    },
  });
}

function excelNumber(raw: string, format: number, custom: string, epoch1904: boolean) {
  const value = Number(raw);
  const pattern = custom.replace(/"[^"]*"|\\.|\[[^\]]*\]/g, "");
  const date = (format >= 14 && format <= 17) || format === 22 || /[yd]/i.test(pattern);
  const time = (format >= 18 && format <= 22) || /[hs]/i.test(pattern);
  if (!raw || (!date && !time) || !Number.isFinite(value) || value < 0 || value > 2958465) return raw;
  const epoch = epoch1904 ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, value < 60 ? 31 : 30);
  const iso = new Date(epoch + Math.round(value * 86400) * 1000).toISOString();
  return [date && iso.slice(0, 10), time && iso.slice(11, 16)].filter(Boolean).join(" ");
}

function excel(xml: Map<string, string>, emit: Emit) {
  const strings: string[] = [];
  const styles: number[] = [];
  const formats = new Map<number, string>();
  const targets = new Map<string, string>();
  const sheets: Attributes[] = [];
  let epoch1904 = false;
  if (xml.has("xl/sharedStrings.xml")) {
    let shared = "";
    parse(xml.get("xl/sharedStrings.xml"), "sst", {
      text(name, value) { if (name === "t") shared += value; },
      close(name) { if (name === "si") { strings.push(shared); shared = ""; } },
    });
  }
  if (xml.has("xl/styles.xml")) parse(xml.get("xl/styles.xml"), "styleSheet", {
    open(name, attrs, parent) {
      if (name === "xf" && parent === "cellXfs") styles.push(Number(attrs.numFmtId));
      if (name === "numFmt" && attrs.formatCode && attrs.formatCode.length < 512)
        formats.set(Number(attrs.numFmtId), attrs.formatCode);
    },
  });
  parse(xml.get("xl/_rels/workbook.xml.rels"), "Relationships", {
    open(name, attrs) {
      if (name === "Relationship" && attrs.Id && attrs.Target && attrs.TargetMode !== "External")
        targets.set(attrs.Id, attrs.Target.replace(/^\/?(?:xl\/)?/, "xl/"));
    },
  });
  parse(xml.get("xl/workbook.xml"), "workbook", {
    open(name, attrs) {
      if (name === "workbookPr") epoch1904 = /^(1|true)$/.test(attrs.date1904 ?? "");
      if (name === "sheet" && (!attrs.state || attrs.state === "visible")) sheets.push(attrs);
    },
  });
  if (!sheets.length || sheets.length > 32) invalid();
  const visited = new Set<string>();
  for (const sheet of sheets) {
    const file = targets.get(sheet["r:id"] ?? "");
    if (!file || !/^xl\/worksheets\/sheet\d+\.xml$/.test(file) || visited.has(file)) invalid();
    visited.add(file);
    const hiddenColumns = new Uint8Array(16385);
    let columnIndex = 0;
    let heading = true;
    let cell: Attributes | undefined;
    let raw = "";
    let formula = false;
    let hidden = false;
    parse(xml.get(file), "worksheet", {
      open(name, attrs) {
        if (name === "col" && /^(1|true)$/.test(attrs.hidden ?? "")) {
          const min = Number(attrs.min), max = Number(attrs.max);
          if (!(min >= 1 && max >= min && max <= 16384)) invalid();
          hiddenColumns.fill(1, min, max + 1);
        }
        if (name === "row") {
          hidden = /^(1|true)$/.test(attrs.hidden ?? "");
          columnIndex = 0;
        }
        if (name === "c") { cell = attrs; raw = ""; formula = false; }
        if (name === "f") formula = true;
      },
      text(name, value) { if (cell && (name === "v" || name === "t")) raw += value; },
      close(name) {
        if (name === "row") emit("\n");
        if (name !== "c" || !cell) return;
        const { t, s, r } = cell;
        cell = undefined;
        const column = r?.match(/^[A-Z]{1,3}(?=\d+$)/)?.[0];
        columnIndex = column ? [...column].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) : columnIndex + 1;
        if (columnIndex > 16384 || hiddenColumns[columnIndex]) return;
        // Even cached formula results may be stale or reference external data.
        if (hidden || formula || t === "e" || !raw.trim()) return;
        const format = styles[Number(s ?? 0)] ?? 0;
        const value = t === "s" ? strings[Number(raw)] :
          !t || t === "n" ? excelNumber(raw, format, formats.get(format) ?? "", epoch1904) : raw;
        if (value == null) invalid();
        if (heading) { emit("\nSheet: " + sheet.name + "\n"); heading = false; }
        emit((column ? column + ": " : "") + value + " | ");
      },
    });
  }
}

export async function extractOfficeText(bytes: Buffer, mime: string) {
  try {
    const xml = await parts(bytes);
    const main = mime === WORD ? "word/document.xml" : "xl/workbook.xml";
    if ((mime !== WORD && mime !== EXCEL) || xml.has("word/document.xml") === xml.has("xl/workbook.xml")) invalid();
    let valid = false;
    parse(xml.get("[Content_Types].xml"), "Types", {
      open(name, attrs) {
        if (/macroEnabled|vbaProject/i.test(attrs.ContentType ?? "")) invalid();
        if (name === "Override" && attrs.PartName === "/" + main && attrs.ContentType === mime + ".main+xml") valid = true;
      },
    });
    if (!valid) invalid();
    let text = "";
    const emit = (value: string) => {
      if (text.length + value.length > 250000) invalid();
      text += value;
    };
    if (mime === WORD) word(xml.get(main)!, emit);
    else excel(xml, emit);
    if (!text.replace(/[\s|#]/g, "")) invalid();
    return text.trim();
  } catch {
    return invalid();
  }
}

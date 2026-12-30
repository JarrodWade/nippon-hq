import { parseTripArchive } from "./import-archive";
import { failureCodes, sectionFailures, type FailureCounts } from "./import-diagnostics";
import type { ImportItem, SectionProgress } from "./contract";
import type { ImportDateContext } from "./dates";
import { sql } from "./db";
import { parseHotelSheet, stayYearsFromFilename } from "./import-hotels";
import { outlineIdeas } from "./import-outline";
import { IMPORT_ITEM_MAX } from "./import-itinerary";
import { extractSections, type SectionCheckpoint } from "./import-sections";
import { EXCEL, WORD, officeMime } from "./office";
import { llmConfigured } from "./store";
import { currentTripId, currentUser } from "./trip-context";

export type OfficeProposal = {
  items: ImportItem[];
  warnings: string[];
  issues: string[];
  progress?: SectionProgress;
  parser: boolean;
  failureCounts?: FailureCounts;
};

/** A forwarded message owns the review, but each file owns its own checkpoint. */
export function combineProposals(files: Map<number, OfficeProposal>): OfficeProposal | null {
  if (!files.size) return null;
  const combined: OfficeProposal = { items: [], warnings: [], issues: [], parser: true };
  for (const [sourceIndex, file] of files) {
    combined.parser &&= file.parser;
    combined.items.push(...file.items.map(item => ({ ...item, sourceIndex })));
    combined.warnings.push(...file.warnings);
    combined.issues.push(...file.issues);
    for (const code of failureCodes) {
      const n = file.failureCounts?.[code];
      if (!n) continue;
      combined.failureCounts ??= {};
      combined.failureCounts[code] = (combined.failureCounts[code] ?? 0) + n;
    }
    const p = file.progress;
    if (!p) continue;
    if (!combined.progress) combined.progress = { ...p };
    else {
      const total = combined.progress;
      for (const key of ["total", "completed", "failed", "pending"] as const) total[key] += p[key];
      total.uncertain ||= p.uncertain;
      if (p.start && (!total.start || p.start < total.start)) total.start = p.start;
      if (p.end && (!total.end || p.end > total.end)) total.end = p.end;
    }
  }
  return combined;
}

// A scanned ticket may have a searchable footer or a page number.
export function needsPdfScan(text: string) {
  return text.trim().length < 80;
}

// The Documents route inserts each upload batch and immutable upload audit
// together in one transaction. Match the actual transaction, not nearby files
// or a client list of ids. This also works for re-reading older uploads.
export async function batchNames(id: string): Promise<string[]> {
  const rows = await sql<{ name: string }>(
    `select d.name from document_audit own
       join document_audit other on other.trip_id=own.trip_id and other.actor_id=own.actor_id
         and other.event='uploaded' and other.xmin=own.xmin
       join trip_documents source on source.id=own.document_id
       join trip_documents d on d.id=other.document_id and d.created_at=source.created_at
       where own.event='uploaded' and own.document_id=$1 and own.trip_id=$2 and own.actor_id=$3
         and d.trip_id=$2 and d.created_by=$3 and d.kind='file' and d.deleted_at is null
         and d.source_inbound_id is null and source.source_inbound_id is null
       limit 12`,
    [id, currentTripId(), currentUser().id],
  );
  return rows.map((row) => row.name);
}

// The checkpoint lives only in owner-scoped extraction metadata. A concurrent
// removal, save or replacement attempt must invalidate the writer.
export async function sectionStorage(id: string, attempt: number) {
  const params = [id, currentTripId(), currentUser().id, attempt];
  const filter = `where id=$1 and trip_id=$2 and created_by=$3 and extraction_attempts=$4
    and deleted_at is null and status='waiting' and extraction_status='reading'`;
  const [row] = await sql<{ previous: SectionCheckpoint | null }>(
    `select extraction_meta->'resume' as previous from trip_documents ${filter}`,
    params,
  );
  if (!row) throw new Error("Document review changed. Reopen Documents.");
  return {
    previous: row.previous ?? undefined,
    checkpoint: async (value: SectionCheckpoint) => {
      const encoded = JSON.stringify(value);
      if (Buffer.byteLength(encoded) > 2_000_000)
        throw new Error("Split this long itinerary into smaller files.");
      const saved = await sql(
        `update trip_documents set extraction_meta=coalesce(extraction_meta,'{}'::jsonb)
           || jsonb_build_object('resume',$5::jsonb) ${filter} returning id`,
        [...params, encoded],
      );
      if (!saved.length) throw new Error("Document review changed. Reopen Documents.");
    },
  };
}

export async function officeProposal(input: {
  name: string;
  mime: string;
  text: string;
  pdfSheet?: string;
  pdfTruncated?: boolean;
  dates: ImportDateContext;
  sessionHash: string;
  userId?: string | null;
  feature: "import" | "document";
  batch?: string[];
  deadline?: number;
  stored?: { id: string; attempt: number };
}): Promise<OfficeProposal | null> {
  const type = officeMime(input.name, input.mime);
  const pdfSheet = input.mime === "application/pdf" ? input.pdfSheet : undefined;
  if (type === EXCEL || pdfSheet) {
    const names = input.stored ? await batchNames(input.stored.id) : (input.batch ?? []);
    const years = new Set(
      [...names, input.name]
        .filter((name) => officeMime(name, "") || (pdfSheet && name === input.name))
        .flatMap(stayYearsFromFilename),
    );
    const { windowStart, windowEnd } = input.dates;
    // A month-only trip's guessed year is never evidence for a worksheet.
    if (windowStart) years.add(Number(windowStart.slice(0, 4)));
    if (windowEnd) years.add(Number(windowEnd.slice(0, 4)));
    let conflict = years.size > 1;
    const hint = years.size === 1 ? [...years][0] : undefined;
    const sheet = parseHotelSheet(
      pdfSheet ?? input.text,
      {
        ...input.dates,
        tripYear: conflict || !windowStart ? null : input.dates.tripYear,
      },
      hint,
    );
    if (!sheet) return null;
    // Explicit years on a stay take priority over hints. A contradictory
    // year must not be offered as the default for the other rows.
    if (hint && sheet.items.some((i) => i.checkIn && Number(i.checkIn.slice(0, 4)) !== hint)) conflict = true;
    const warnings = [...sheet.warnings];
    if (conflict) warnings.push("The trip or file names suggest different years. Check the stay dates.");
    if (sheet.items.length > IMPORT_ITEM_MAX)
      warnings.push("Split this sheet to review the remaining stays.");
    const items = sheet.items
      .slice(0, IMPORT_ITEM_MAX)
      .map((item) => (conflict && item.yearRequired ? { ...item, yearHint: undefined } : item));
    // Preserve explicit itinerary lines on separate visible worksheets.
    // Never convert arbitrary spreadsheet data, rates or contact details
    // into shared activity notes. Reviewers opt in to these extra rows.
    const tabs = (pdfSheet ?? input.text).split(/(?=^Sheet: )/m);
    if (tabs.length > 1) {
      for (const tab of tabs) {
        if (parseHotelSheet(tab, input.dates)) continue;
        const safe = tab
          .split("\n")
          .filter(
            (line) =>
              !/@|https?:|www\.|\d{6}|\b(?:price|passport|guest|address|phone|code|confirmation|contact|room)\b/i.test(
                line,
              ),
          )
          .join("\n");
        for (const plan of outlineIdeas(safe)) {
          if (items.length >= IMPORT_ITEM_MAX) break;
          if (items.some((i) => i.kind === "idea" && i.title === plan.title && i.checkIn === plan.checkIn))
            continue;
          items.push({ ...plan, optionalPlan: true });
        }
      }
    }
    return {
      items,
      warnings,
      parser: true,
      issues: items.some((i) => i.kind === "hotel" && (!i.checkIn || !i.checkOut))
        ? ["Hotel dates need review. Confirm the year or enter both dates."]
        : [],
    };
  }
  if (type !== WORD && input.mime !== "application/pdf") return null;
  const archive = parseTripArchive(input.text, input.name);
  if (archive) return archive;
  const offline = !llmConfigured();
  const resume = input.stored ? await sectionStorage(input.stored.id, input.stored.attempt) : {};
  const sections = await extractSections({
    pdf: input.mime === "application/pdf",
    offline,
    autoRetry: true,
    text: input.text,
    name: input.name,
    dates: input.dates,
    feature: input.feature,
    sessionHash: input.sessionHash,
    userId: input.userId,
    deadline: input.deadline,
    ...resume,
  });
  if (!sections) return null;
  const { progress, warnings, items } = sections;
  const issues = progress.failed || progress.pending ? ["Some itinerary sections still need review."] : [];
  if (items.length > IMPORT_ITEM_MAX) issues.push("Split this itinerary to review the remaining plans.");
  if (input.pdfTruncated) {
    sections.coverage.uncertain = true;
    warnings.push("Some PDF pages or text could not be read. Check the original before saving.");
  }
  const failureCounts = sectionFailures(sections.failureCounts);
  return {
    items: items.slice(0, IMPORT_ITEM_MAX),
    progress: { ...progress, ...sections.coverage }, warnings, issues, parser: offline, failureCounts,
  };
}

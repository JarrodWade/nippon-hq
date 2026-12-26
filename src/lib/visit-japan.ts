import { sql } from "./db";
import { assertImage } from "./photos";
import { currentTripId, currentUser } from "./trip-context";
import type { VisitJapanPassSummary, VisitJapanQrKind } from "./visit-japan-prep";

type PassSummaryRow = {
  has_entry: boolean;
  has_tax_free: boolean;
  updated_at: Date | string | null;
};

type PassBytesRow = {
  mime: string | null;
  bytes: Buffer | Uint8Array | null;
};

const EMPTY_SUMMARY: VisitJapanPassSummary = {
  hasEntryQr: false,
  hasTaxFreeQr: false,
  updatedAt: null,
};

function rowToSummary(row: PassSummaryRow | undefined): VisitJapanPassSummary {
  if (!row) return { ...EMPTY_SUMMARY };
  return {
    hasEntryQr: Boolean(row.has_entry),
    hasTaxFreeQr: Boolean(row.has_tax_free),
    updatedAt:
      row.updated_at instanceof Date
        ? row.updated_at.toISOString()
        : row.updated_at
          ? String(row.updated_at)
          : null,
  };
}

export async function getVisitJapanPass(): Promise<VisitJapanPassSummary> {
  const tripId = currentTripId();
  const userId = currentUser().id;
  const rows = await sql<PassSummaryRow>(
    `select (qr_bytes is not null) as has_entry,
            (tax_free_bytes is not null) as has_tax_free,
            updated_at
       from visit_japan_passes
      where trip_id = $1 and user_id = $2`,
    [tripId, userId],
  );
  return rowToSummary(rows[0]);
}

export async function saveVisitJapanQr(
  kind: VisitJapanQrKind,
  bytes: Buffer,
): Promise<VisitJapanPassSummary> {
  const mime = assertImage(bytes);
  const tripId = currentTripId();
  const userId = currentUser().id;
  const rows =
    kind === "entry"
      ? await sql<PassSummaryRow>(
          `insert into visit_japan_passes (trip_id, user_id, qr_mime, qr_bytes, updated_at)
           values ($1, $2, $3, $4, now())
           on conflict (trip_id, user_id) do update
             set qr_mime = excluded.qr_mime,
                 qr_bytes = excluded.qr_bytes,
                 updated_at = now()
           returning (qr_bytes is not null) as has_entry,
                     (tax_free_bytes is not null) as has_tax_free,
                     updated_at`,
          [tripId, userId, mime, bytes],
        )
      : await sql<PassSummaryRow>(
          `insert into visit_japan_passes (trip_id, user_id, tax_free_mime, tax_free_bytes, updated_at)
           values ($1, $2, $3, $4, now())
           on conflict (trip_id, user_id) do update
             set tax_free_mime = excluded.tax_free_mime,
                 tax_free_bytes = excluded.tax_free_bytes,
                 updated_at = now()
           returning (qr_bytes is not null) as has_entry,
                     (tax_free_bytes is not null) as has_tax_free,
                     updated_at`,
          [tripId, userId, mime, bytes],
        );
  return rowToSummary(rows[0]);
}

export async function deleteVisitJapanQr(
  kind: VisitJapanQrKind,
): Promise<VisitJapanPassSummary> {
  const tripId = currentTripId();
  const userId = currentUser().id;
  const rows =
    kind === "entry"
      ? await sql<PassSummaryRow>(
          `update visit_japan_passes
              set qr_mime = null,
                  qr_bytes = null,
                  updated_at = now()
            where trip_id = $1 and user_id = $2
            returning (qr_bytes is not null) as has_entry,
                      (tax_free_bytes is not null) as has_tax_free,
                      updated_at`,
          [tripId, userId],
        )
      : await sql<PassSummaryRow>(
          `update visit_japan_passes
              set tax_free_mime = null,
                  tax_free_bytes = null,
                  updated_at = now()
            where trip_id = $1 and user_id = $2
            returning (qr_bytes is not null) as has_entry,
                      (tax_free_bytes is not null) as has_tax_free,
                      updated_at`,
          [tripId, userId],
        );
  const row = rows[0];
  if (!row) return { ...EMPTY_SUMMARY };
  if (!row.has_entry && !row.has_tax_free) {
    await sql(
      `delete from visit_japan_passes
        where trip_id = $1 and user_id = $2
          and qr_bytes is null and tax_free_bytes is null`,
      [tripId, userId],
    );
    return { ...EMPTY_SUMMARY };
  }
  return rowToSummary(row);
}

export async function getVisitJapanQrBytes(
  kind: VisitJapanQrKind,
): Promise<{ mime: string; bytes: Buffer } | null> {
  const tripId = currentTripId();
  const userId = currentUser().id;
  const rows =
    kind === "entry"
      ? await sql<PassBytesRow>(
          `select qr_mime as mime, qr_bytes as bytes
             from visit_japan_passes
            where trip_id = $1 and user_id = $2`,
          [tripId, userId],
        )
      : await sql<PassBytesRow>(
          `select tax_free_mime as mime, tax_free_bytes as bytes
             from visit_japan_passes
            where trip_id = $1 and user_id = $2`,
          [tripId, userId],
        );
  const row = rows[0];
  if (!row || !row.mime || !row.bytes) return null;
  return { mime: row.mime, bytes: Buffer.from(row.bytes) };
}

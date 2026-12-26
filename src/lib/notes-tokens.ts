import { createCipheriv, createDecipheriv, createHmac, randomBytes } from "node:crypto";
import { sql, transaction } from "./db";
import { newId } from "./ids";
import { currentTripId, currentUser } from "./trip-context";

export function normalizeNotesToken(value: string): string | null {
  const token = value.trim();
  return /^vpt_[!-~]{8,196}$/.test(token) ? token : null;
}

function encryptionKey() {
  const key = Buffer.from(process.env.TRACKER_TOKEN_ENCRYPTION_KEY ?? "", "base64");
  if (key.length !== 32) {
    throw Object.assign(new Error("Tracker connections are unavailable. Contact the trip organizer."), { status: 503 });
  }
  return key;
}

function scope(memberId: string) {
  if (currentUser().id !== memberId) throw Object.assign(new Error("Wrong tracker member"), { status: 403 });
  return [currentTripId(), memberId];
}

export async function hasLegacyToken(): Promise<boolean> {
  const rows = await sql("select 1 from member_notes_tokens where member_id = $1", [currentUser().id]);
  return rows.length > 0;
}

// Only move a member-wide token after its owner selects the matching trip.
export async function claimLegacyToken() {
  const memberId = currentUser().id;
  await transaction(async q => {
    const [row] = await q<{ token: string }>(
      "delete from member_notes_tokens where member_id = $1 returning token", [memberId],
    );
    const token = row && normalizeNotesToken(row.token);
    if (!token || await memberHasNotesToken(memberId)) {
      throw Object.assign(new Error("Connection changed. Refresh and check your tracker settings."), { status: 409 });
    }
    await saveMemberNotesToken(memberId, token);
  });
}

export async function memberHasNotesToken(memberId: string): Promise<boolean> {
  const rows = await sql("select 1 from trip_notes_connections where trip_id = $1 and member_id = $2", scope(memberId));
  return rows.length > 0;
}

export async function saveMemberNotesToken(memberId: string, token: string): Promise<void> {
  const ids = scope(memberId);
  const key = encryptionKey();
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(Buffer.from(JSON.stringify(ids)));
  const ciphertext = Buffer.concat([cipher.update(token, "utf8"), cipher.final()]);
  const sealed = Buffer.concat([iv, cipher.getAuthTag(), ciphertext]).toString("base64");
  const fingerprint = createHmac("sha256", key).update("notes-token:").update(token).digest("hex");
  try {
    await sql(
      `insert into trip_notes_connections (trip_id, member_id, connection_id, sealed_token, token_fingerprint)
       values ($1, $2, $3, $4, $5)
       on conflict (trip_id, member_id) do update set
         connection_id = excluded.connection_id, sealed_token = excluded.sealed_token,
         token_fingerprint = excluded.token_fingerprint,
         retry_at = case when trip_notes_connections.token_fingerprint = excluded.token_fingerprint
           then trip_notes_connections.retry_at else null end`,
      [...ids, newId(), sealed, fingerprint],
    );
  } catch (err) {
    if ((err as { code?: string }).code === "23505") {
      throw Object.assign(new Error("Use a separate tracker token for this member and trip."), { status: 409 });
    }
    throw new Error("Could not store the tracker connection");
  }
}

export async function getNotesConnection(memberId: string) {
  const ids = scope(memberId);
  const [row] = await sql<{ connection_id: string; sealed_token: string; retry_at: Date | string | null }>(
    "select connection_id, sealed_token, retry_at from trip_notes_connections where trip_id = $1 and member_id = $2", ids,
  );
  if (!row) return null;
  try {
    const data = Buffer.from(row.sealed_token, "base64");
    const decipher = createDecipheriv("aes-256-gcm", encryptionKey(), data.subarray(0, 12));
    decipher.setAAD(Buffer.from(JSON.stringify(ids)));
    decipher.setAuthTag(data.subarray(12, 28));
    const token = Buffer.concat([decipher.update(data.subarray(28)), decipher.final()]).toString("utf8");
    return { token, id: row.connection_id, retryAt: row.retry_at && new Date(row.retry_at) };
  } catch {
    // Missing key or unreadable ciphertext must not undo a local expense.
    return { token: null, id: row.connection_id, retryAt: null };
  }
}

export async function clearMemberNotesToken(memberId: string, connectionId?: string): Promise<void> {
  await sql(
    `delete from trip_notes_connections where trip_id = $1 and member_id = $2
     and ($3::text is null or connection_id = $3)`, [...scope(memberId), connectionId ?? null],
  );
}

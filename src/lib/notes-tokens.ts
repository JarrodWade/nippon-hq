import { sql } from "./db";

const TOKEN_PREFIX = "vpt_";
const TOKEN_MAX = 200;

export function normalizeNotesToken(value: string): string | null {
  const token = value.trim();
  if (!token.startsWith(TOKEN_PREFIX)) return null;
  if (token.length < TOKEN_PREFIX.length + 8 || token.length > TOKEN_MAX) return null;
  if (/\s/.test(token)) return null;
  return token;
}

export async function memberHasNotesToken(memberId: string): Promise<boolean> {
  const rows = await sql<{ member_id: string }>(
    "select member_id from member_notes_tokens where member_id = $1",
    [memberId],
  );
  return Boolean(rows[0]);
}

export async function getMemberNotesToken(memberId: string): Promise<string | null> {
  const rows = await sql<{ token: string }>("select token from member_notes_tokens where member_id = $1", [memberId]);
  const token = rows[0]?.token?.trim() ?? "";
  return token === "" ? null : token;
}

export async function saveMemberNotesToken(memberId: string, token: string): Promise<void> {
  await sql(
    `insert into member_notes_tokens (member_id, token, updated_at)
     values ($1, $2, now())
     on conflict (member_id) do update set token = excluded.token, updated_at = now()`,
    [memberId, token],
  );
}

export async function clearMemberNotesToken(memberId: string): Promise<void> {
  await sql("delete from member_notes_tokens where member_id = $1", [memberId]);
}

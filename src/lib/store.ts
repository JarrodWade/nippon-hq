import { logOnly } from "./changes";
import type { ChatAction, ChatMessage, Member } from "./contract";
import { sql } from "./db";
import { newId } from "./ids";
import { memberHasNotesToken } from "./notes-tokens";
import { currentTripId } from "./trip-context";
import { listTripMembers } from "./trips";

export async function ensureWelcome(): Promise<void> {
  const tripId = currentTripId();
  const rows = await sql<{ n: string }>("select count(*)::text as n from chat_messages where trip_id = $1", [tripId]);
  if (Number(rows[0]?.n ?? 0) > 0) return;
  await sql(
    `insert into chat_messages (id, trip_id, role, text, actions, is_demo)
     values ($1, $2, 'assistant', $3, '[]'::jsonb, false)`,
    [
      newId(),
      tripId,
      "Welcome to Nippon HQ. Ask about a city, add an idea, or send a receipt when you have one.",
    ],
  );
}

export async function listMembers(): Promise<Member[]> {
  const members = await listTripMembers(currentTripId());
  return members.map(({ id, name }) => ({ id, name }));
}

export async function addMember(name: string): Promise<Member> {
  throw Object.assign(new Error("Invite people to this trip instead"), { status: 400 });
}

const IMAGE_CAP = 1000;

export async function saveImage(mime: string, bytes: Buffer, filename?: string | null): Promise<string> {
  const tripId = currentTripId();
  const rows = await sql<{ n: string }>("select count(*)::text as n from images where trip_id = $1", [tripId]);
  if (Number(rows[0]?.n ?? 0) >= IMAGE_CAP) {
    throw Object.assign(new Error("Photo storage is full"), { status: 429 });
  }
  const id = newId();
  const name = filename?.trim() ? filename.trim().slice(0, 160) : null;
  await sql("insert into images (id, trip_id, mime, bytes, filename) values ($1, $2, $3, $4, $5)", [
    id,
    tripId,
    mime,
    bytes,
    name,
  ]);
  return id;
}

export async function getImage(
  id: string,
): Promise<{ mime: string; bytes: Buffer; tripId: string; filename: string | null } | null> {
  const rows = await sql<{ mime: string; bytes: Buffer | Uint8Array; trip_id: string; filename: string | null }>(
    "select mime, bytes, trip_id, filename from images where id = $1",
    [id],
  );
  const row = rows[0];
  if (!row) return null;
  return { mime: row.mime, bytes: Buffer.from(row.bytes), tripId: row.trip_id, filename: row.filename };
}

type MessageRow = {
  id: string;
  author_id: string | null;
  author_name: string | null;
  role: "user" | "assistant";
  text: string;
  image_id: string | null;
  expense_id: string | null;
  actions: ChatAction[] | string;
  is_demo: boolean;
  created_at: string;
};

function mapMessage(row: MessageRow): ChatMessage {
  const actions = typeof row.actions === "string" ? (JSON.parse(row.actions) as ChatAction[]) : row.actions;
  return {
    id: row.id,
    author: row.author_id && row.author_name ? { id: row.author_id, name: row.author_name } : null,
    role: row.role,
    text: row.text,
    imageUrl: row.image_id ? `/api/images/${row.image_id}` : null,
    expenseId: row.expense_id,
    actions: actions ?? [],
    isDemo: row.is_demo,
    createdAt: new Date(row.created_at).toISOString(),
  };
}

export async function listMessages(after?: string | null): Promise<ChatMessage[]> {
  await ensureWelcome();
  const tripId = currentTripId();
  const rows = after
    ? await sql<MessageRow>(
        `select m.id, m.author_id, mem.name as author_name, m.role, m.text, m.image_id, m.expense_id, m.actions, m.is_demo, m.created_at::text
         from chat_messages m
         left join users mem on mem.id = m.author_id
         where m.trip_id = $2 and m.created_at > (select created_at from chat_messages where id = $1)
         order by m.created_at, m.id`,
        [after, tripId],
      )
    : await sql<MessageRow>(
        `select m.id, m.author_id, mem.name as author_name, m.role, m.text, m.image_id, m.expense_id, m.actions, m.is_demo, m.created_at::text
         from chat_messages m
         left join users mem on mem.id = m.author_id
         where m.trip_id = $1
         order by m.created_at, m.id`,
        [tripId],
      );
  return rows.map(mapMessage);
}

export async function latestMessage(): Promise<ChatMessage | null> {
  await ensureWelcome();
  const tripId = currentTripId();
  const rows = await sql<MessageRow>(
    `select m.id, m.author_id, mem.name as author_name, m.role, m.text, m.image_id, m.expense_id, m.actions, m.is_demo, m.created_at::text
     from chat_messages m
     left join users mem on mem.id = m.author_id
     where m.trip_id = $1
     order by m.created_at desc, m.id desc
     limit 1`,
    [tripId],
  );
  return rows[0] ? mapMessage(rows[0]) : null;
}

export function chatReplyPending(latest: ChatMessage | null): boolean {
  return latest?.role === "user";
}

export async function insertMessage(input: {
  authorId: string | null;
  role: "user" | "assistant";
  text: string;
  imageId?: string | null;
  expenseId?: string | null;
  actions?: ChatAction[];
  isDemo?: boolean;
}): Promise<ChatMessage> {
  const id = newId();
  await sql(
    `insert into chat_messages (id, trip_id, author_id, role, text, image_id, expense_id, actions, is_demo)
     values ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9)`,
    [
      id,
      currentTripId(),
      input.authorId,
      input.role,
      input.text,
      input.imageId ?? null,
      input.expenseId ?? null,
      JSON.stringify(input.actions ?? []),
      input.isDemo ?? false,
    ],
  );
  const rows = await sql<MessageRow>(
    `select m.id, m.author_id, mem.name as author_name, m.role, m.text, m.image_id, m.expense_id, m.actions, m.is_demo, m.created_at::text
     from chat_messages m
     left join users mem on mem.id = m.author_id
     where m.id = $1`,
    [id],
  );
  return mapMessage(rows[0]);
}

export function llmConfigured(): boolean {
  return (process.env.XAI_API_KEY ?? "").trim() !== "";
}

export async function trackerConfigured(memberId: string | null): Promise<boolean> {
  if (!memberId) return false;
  return memberHasNotesToken(memberId);
}

export function googleConfigured(): boolean {
  return (process.env.GOOGLE_PLACES_API_KEY ?? "").trim() !== "";
}

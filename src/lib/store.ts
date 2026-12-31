import { readRecommendation, visiblePlaces, type PrivateOffer } from "./chat-recommendations";
import { logOnly } from "./changes";
import type { ChatAction, ChatMessage, ChatTicket, Member, PhotoReview } from "./contract";
import { sql, transaction } from "./db";
import { newId } from "./ids";
import { memberHasNotesToken } from "./notes-tokens";
import { currentTripId, currentUser } from "./trip-context";
import { listTripMembers } from "./trips";

const WELCOME = "Welcome to Nippon HQ. Ask about a city, translate a photo, or update the trip plan.";

const MESSAGE_SELECT = `select m.id, m.request_id, m.turn_status,
         case when m.image_id is not null and m.role='user' then exists (
           select 1 from wallet_tickets t where t.trip_id=m.trip_id and t.owner_id=m.thread_user_id
             and t.chat_message_id=m.id
         ) end as ticket_saved,
         (m.turn_status = 'pending' and m.reply_deadline <= clock_timestamp()) as expired,
         case when m.progress_stage is not null and m.reply_deadline > clock_timestamp()
           then m.progress_stage end as progress_stage,
         m.tool_results, m.author_id, mem.name as author_name, mem.photo_mime as author_photo_mime, m.role, m.text, m.image_id, m.expense_id, m.actions, m.is_demo, m.created_at::text
         from chat_messages m
         left join users mem on mem.id = m.author_id`;

export async function ensureWelcome(): Promise<void> {
  const tripId = currentTripId();
  const userId = currentUser().id;
  const rows = await sql<{ n: string }>(
    "select count(*)::text as n from chat_messages where trip_id = $1 and thread_user_id = $2",
    [tripId, userId],
  );
  if (Number(rows[0]?.n ?? 0) > 0) return;
  await sql(
    `insert into chat_messages (id, trip_id, thread_user_id, role, text, actions, is_demo)
     values ($1, $2, $3, 'assistant', $4, '[]'::jsonb, false)`,
    [newId(), tripId, userId, WELCOME],
  );
}

export async function listMembers(): Promise<Member[]> {
  const members = await listTripMembers(currentTripId());
  return members.map(({ id, name, photoUrl }) => ({ id, name, photoUrl: photoUrl ?? null }));
}

export async function addMember(name: string): Promise<Member> {
  throw Object.assign(new Error("Invite people to this trip instead"), { status: 400 });
}

const IMAGE_CAP = 1000;
const APP_IMAGE_CAP = 4000;

export async function saveImage(mime: string, bytes: Buffer, filename?: string | null, scope: "trip" | "original" | "private-chat" = "trip"): Promise<string> {
  const tripId = currentTripId();
  const rows = await sql<{ n: string }>("select count(*)::text as n from images where trip_id = $1", [tripId]);
  if (Number(rows[0]?.n ?? 0) >= IMAGE_CAP) {
    throw Object.assign(new Error("Photo storage is full"), { status: 429 });
  }
  const total = await sql<{ n: string }>("select count(*)::text as n from images");
  if (Number(total[0]?.n ?? 0) >= APP_IMAGE_CAP) {
    throw Object.assign(new Error("Photo storage is full"), { status: 429 });
  }
  const id = newId();
  const name = filename?.trim() ? filename.trim().slice(0, 160) : null;
  await sql("insert into images (id, trip_id, mime, bytes, filename, private_chat, private_owner_id, uploaded_by, file_scope) values ($1, $2, $3, $4, $5, $6, $7, $8, $9)", [
    id,
    tripId,
    mime,
    bytes,
    name,
    scope === "private-chat",
    scope === "private-chat" ? currentUser().id : null,
    currentUser().id,
    scope === "original" ? "original" : "pending",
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
  request_id: string | null;
  progress_stage: string | null;
  turn_status: ChatMessage["turnStatus"] | null;
  tool_results: { offer?: PrivateOffer; actions: ChatAction[]; expenseId?: string | null; ticketDraft?: ChatTicket; photoReview?: PhotoReview }[];
  ticket_saved: boolean | null;
  id: string;
  author_id: string | null;
  author_name: string | null;
  author_photo_mime: string | null;
  role: "user" | "assistant";
  text: string;
  image_id: string | null;
  expense_id: string | null;
  actions: ChatAction[] | string;
  is_demo: boolean;
  created_at: string;
};

function mapMessage(row: MessageRow): ChatMessage {
  const recommendation = row.role === "assistant" ? readRecommendation(row.text) : undefined;
  const failed = row.turn_status === "failed";
  const actions = typeof row.actions === "string" ? (JSON.parse(row.actions) as ChatAction[]) : row.actions;
  return {
    id: row.id,
    requestId: row.request_id ?? undefined,
    turnStatus: row.turn_status ?? undefined,
    replyFailure: failed
      ? row.tool_results.length
        ? "Reply interrupted. Changes were saved. Check the trip and Expenses before asking for anything else."
        : row.request_id
          ? "Reply interrupted before any changes were saved. You can send again."
          : "Reply interrupted. Check the trip and Expenses before sending again."
      : undefined,
    author:
      row.author_id && row.author_name
        ? {
            id: row.author_id,
            name: row.author_name,
            photoUrl: row.author_photo_mime ? `/api/profile-photos/${row.author_id}` : null,
          }
        : null,
    role: row.role,
    text: recommendation?.text ?? row.text,
    imageUrl: row.image_id ? `/api/images/${row.image_id}` : null,
    ...(row.role === "assistant" && !row.is_demo && !actions.length && { placeReview: visiblePlaces(row.tool_results[0]?.offer ?? recommendation?.offer) }),
    ...(row.ticket_saved && { ticketSaved: true }),
    ...(row.role === "assistant" && row.tool_results[0]?.photoReview && { photoReview: row.tool_results[0].photoReview }),
    ...(row.role === "assistant" && row.tool_results[0]?.ticketDraft && { ticketDraft: row.tool_results[0].ticketDraft }),
    expenseId: failed ? row.tool_results.find((r) => r.expenseId)?.expenseId ?? null : row.expense_id,
    actions: failed ? row.tool_results.flatMap((r) => r.actions) : (actions ?? []).map(({ kind, label, itemId }) => ({ kind, label, itemId })),
    isDemo: row.is_demo,
    createdAt: new Date(row.created_at).toISOString(),
  };
}

/** Only the text preceding this turn belongs in its prompt. Use the same
 * total ordering as the chat UI, even when timestamps collide. */
export async function promptHistory(requestId: string, limit: number) {
  const rows = await sql<{ id: string; role: "user" | "assistant"; text: string }>(
    `select id, role, text from chat_messages
     where trip_id = $1 and thread_user_id = $2
       and (created_at, id) < (
         select created_at, id from chat_messages
         where trip_id = $1 and thread_user_id = $2 and request_id = $3 and role = 'user'
       )
     order by created_at desc, id desc limit $4`,
    [currentTripId(), currentUser().id, requestId, limit],
  );
  return rows.reverse().map(row => row.role === "assistant" ? { ...row, text: readRecommendation(row.text).text } : row);
}

export async function listMessages(after?: string | null): Promise<ChatMessage[]> {
  if (!after) await ensureWelcome();
  const tripId = currentTripId();
  const userId = currentUser().id;
  const rows = after
    ? await sql<MessageRow>(
        `${MESSAGE_SELECT}
         where m.trip_id = $2 and m.thread_user_id = $3
           and greatest(m.created_at, m.failed_at) > (select created_at from chat_messages where id = $1 and trip_id = $2 and thread_user_id = $3)
         order by m.created_at, m.id`,
        [after, tripId, userId],
      )
    : await sql<MessageRow>(
        `${MESSAGE_SELECT}
         where m.trip_id = $1 and m.thread_user_id = $2
         order by m.created_at, m.id`,
        [tripId, userId],
      );
  return rows.map(mapMessage);
}

export async function listArchiveMessages(): Promise<ChatMessage[]> {
  const rows = await sql<MessageRow>(
    `${MESSAGE_SELECT}
     where m.trip_id = $1 and m.thread_user_id is null
     order by m.created_at, m.id`,
    [currentTripId()],
  );
  return rows.map(mapMessage);
}

export async function hasArchiveMessages(): Promise<boolean> {
  const rows = await sql<{ n: string }>(
    "select count(*)::text as n from chat_messages where trip_id = $1 and thread_user_id is null",
    [currentTripId()],
  );
  return Number(rows[0]?.n ?? 0) > 0;
}

/** Delete only the current user's private messages for the active trip. */
export async function clearPrivateChat(): Promise<number> {
  return transaction(async (q) => {
    const scope = [currentTripId(), currentUser().id];
    const rows = await q<{ image_id: string | null }>(
      "delete from chat_messages where trip_id = $1 and thread_user_id = $2 returning image_id", scope,
    );
    await q("delete from chat_summaries where trip_id = $1 and user_id = $2", scope);
    const images = rows.flatMap(row => row.image_id ? [row.image_id] : []);
    if (images.length) {
      await q(
        `delete from images i where trip_id = $1 and private_owner_id = $2 and private_chat
         and id = any($3::text[]) and not exists (select 1 from chat_messages where image_id = i.id)`,
        [...scope, images],
      );
    }
    return rows.length;
  });
}

export async function latestMessage(): Promise<ChatMessage | null> {
  await ensureWelcome();
  const rows = await sql<MessageRow>(
    `${MESSAGE_SELECT}
     where m.trip_id = $1 and m.thread_user_id = $2
     order by m.created_at desc, m.id desc
     limit 1`,
    [currentTripId(), currentUser().id],
  );
  return rows[0] ? mapMessage(rows[0]) : null;
}

/** Evaluate direct file links against live reservations, including revocations. */
export async function imageVisibleTo(imageId: string, tripId: string, userId: string): Promise<boolean> {
  const allowed = await sql(
    `select 1 from images i where i.id=$1 and i.trip_id=$2
      and exists (select 1 from trip_members where trip_id=$2 and user_id=$3)
      and case when i.private_chat then i.private_owner_id=$3
        when i.file_scope='original' then exists (
          select 1 from trip_documents d where d.trip_id=$2 and d.image_id=i.id and d.created_by=$3 and d.deleted_at is null)
        when i.file_scope='shared' or i.uploaded_by=$3 then true
        when i.file_scope='booking' then exists (
          select 1 from (
            select booking_data from flights where trip_id=$2 and deleted_at is null union all
            select booking_data from trains where trip_id=$2 and deleted_at is null union all
            select booking_data from stays where trip_id=$2 and deleted_at is null union all
            select booking_data from ideas where trip_id=$2 and deleted_at is null and category='travel'
          ) a cross join lateral jsonb_array_elements(a.booking_data->'reservations') r
          where r->'documents' @> jsonb_build_array(jsonb_build_object('id',i.id))
            and (r->>'bookerId'=$3 or r->'holderIds' ? $3 or r->'grantIds' ? $3)
        ) else false end`,
    [imageId, tripId, userId],
  );
  return allowed.length > 0;
}

export async function failChatTurn(requestId?: string) {
  await sql(
    `update chat_messages set turn_status = 'failed', progress_stage = null, failed_at = clock_timestamp()
     where trip_id = $1 and thread_user_id = $2 and turn_status = 'pending'
       and (request_id = $3 or reply_deadline <= clock_timestamp())`,
    [currentTripId(), currentUser().id, requestId ?? null],
  );
}

function pendingState(row?: Pick<MessageRow, "request_id" | "progress_stage">) {
  // Never pass database text or tool results through as progress.
  const label = row?.progress_stage === "weather" ? "Checking weather"
    : row?.progress_stage === "updated" ? "Trip updated" : null;
  return {
    pending: !!row,
    progress: row?.request_id && label ? { requestId: row.request_id, label } : null,
  };
}

// Incremental polls can have an empty message list while a tool runs.
export async function chatPendingState() {
  const [row] = await sql<Pick<MessageRow, "request_id" | "progress_stage">>(
    `select request_id, progress_stage from chat_messages
     where trip_id = $1 and thread_user_id = $2 and turn_status = 'pending'
       and reply_deadline > clock_timestamp()
     order by created_at desc, id desc limit 1`,
    [currentTripId(), currentUser().id],
  );
  return pendingState(row);
}

async function readTurnRows(requestId: string) {
  return sql<MessageRow & { expired: boolean | null }>(
    `${MESSAGE_SELECT} where m.trip_id = $1 and m.thread_user_id = $2 and m.request_id = $3
     order by m.created_at, m.id`,
    [currentTripId(), currentUser().id, requestId],
  );
}

export async function turnMessages(requestId: string) {
  let rows = await readTurnRows(requestId);
  // Avoid issuing an UPDATE for every foreground poll. The deadline is
  // evaluated by PostgreSQL. Re-read the winner if completion raced expiry.
  if (rows.some(row => row.expired)) {
    await failChatTurn();
    rows = await readTurnRows(requestId);
  }
  return {
    messages: rows.map(mapMessage),
    ...pendingState(rows.find((row) => row.turn_status === "pending")),
  };
}

export async function insertMessage(input: {
  requestId?: string;
  authorId: string | null;
  role: "user" | "assistant";
  text: string;
  imageId?: string | null;
  expenseId?: string | null;
  actions?: ChatAction[];
  offer?: PrivateOffer;
  ticketDraft?: ChatTicket;
  photoReview?: PhotoReview;
  isDemo?: boolean;
}): Promise<ChatMessage> {
  const id = newId();
  // A local answer can arrive in the same millisecond as its question.
  // Keep persisted order through JS Date serialization, UI merges and polling.
  // A private offer needs the plan revision, independent of timestamp ties.
  // Assistant metadata is never returned as a button or a user write receipt.
  const offer = input.role === "assistant" && (input.offer || /\b(?:backlog|add|save)\b/i.test(input.text) ||
    input.actions?.some(action => action.kind === "undo-change"));
  await sql(
    `insert into chat_messages (id, trip_id, thread_user_id, author_id, role, text, image_id, expense_id, actions, is_demo,
      request_id, turn_status, reply_deadline, created_at, tool_results)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10,$11,
       case when $11::text is not null and $5 = 'user' then 'pending' end,
       case when $11::text is not null and $5 = 'user' then clock_timestamp() + interval '180 seconds' end,
       greatest(clock_timestamp(), (select max(created_at) + interval '1 millisecond'
         from chat_messages where trip_id = $2 and thread_user_id = $3)),
       case when $14::jsonb is not null then jsonb_build_array(jsonb_build_object('actions', '[]'::jsonb) || $14::jsonb)
         when $12::boolean then jsonb_build_array(jsonb_build_object('actions', '[]'::jsonb,
         'offer', $13::jsonb, 'planRevision', (select coalesce(max(id), 0)::text from change_sets where trip_id = $2 and kind = 'plan')))
         else '[]'::jsonb end)`,
    [
      id,
      currentTripId(),
      currentUser().id,
      input.authorId,
      input.role,
      input.text,
      input.imageId ?? null,
      input.expenseId ?? null,
      JSON.stringify(input.actions ?? []),
      input.isDemo ?? false,
      input.requestId ?? null,
      Boolean(offer),
      JSON.stringify(input.offer ?? null),
      input.role === "assistant" && (input.ticketDraft || input.photoReview)
        ? JSON.stringify({ ticketDraft: input.ticketDraft, photoReview: input.photoReview }) : null,
    ],
  );
  const rows = await sql<MessageRow>(
    `${MESSAGE_SELECT}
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

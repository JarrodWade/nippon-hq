import type {
  ChatAction,
  ChatMessage,
  ItineraryItem,
  Member,
  Recommendation,
  Trip,
} from "./contract";
import { sql } from "./db";
import { newId } from "./ids";

type ItemRow = {
  id: string;
  day_number: number;
  city: string;
  start_time: string | null;
  title: string;
  notes: string;
  category: ItineraryItem["category"];
  map_url: string | null;
  reservation_url: string | null;
  ticket_url: string | null;
  sort_order: number;
  is_sample: boolean;
  updated_by: string | null;
};

type RecRow = {
  id: string;
  title: string;
  kind: Recommendation["kind"];
  city: string;
  note: string;
  url: string | null;
  created_by: string | null;
  is_sample: boolean;
  score: string | number | null;
  my_vote: number | null;
};

function mapItem(row: ItemRow): ItineraryItem {
  return {
    id: row.id,
    dayNumber: row.day_number,
    city: row.city,
    startTime: row.start_time,
    title: row.title,
    notes: row.notes,
    category: row.category,
    mapUrl: row.map_url,
    reservationUrl: row.reservation_url,
    ticketUrl: row.ticket_url,
    sortOrder: row.sort_order,
    isSample: row.is_sample,
    updatedBy: row.updated_by,
  };
}

function mapRec(row: RecRow): Recommendation {
  const vote = Number(row.my_vote ?? 0);
  return {
    id: row.id,
    title: row.title,
    kind: row.kind,
    city: row.city,
    note: row.note,
    url: row.url,
    createdBy: row.created_by,
    score: Number(row.score ?? 0),
    myVote: vote === 1 || vote === -1 ? vote : 0,
    isSample: row.is_sample,
  };
}

export async function ensureWelcome(): Promise<void> {
  const rows = await sql<{ n: string }>("select count(*)::text as n from chat_messages");
  if (Number(rows[0]?.n ?? 0) > 0) return;
  await sql(
    `insert into chat_messages (id, role, text, actions, is_demo)
     values ($1, 'assistant', $2, '[]'::jsonb, false)`,
    [
      newId(),
      "Welcome to Nippon HQ. Ask about a day, add a plan, or send a receipt when you have one.",
    ],
  );
}

export async function listMembers(): Promise<Member[]> {
  return sql<Member>("select id, name from members order by name");
}

export async function addMember(name: string): Promise<Member> {
  const trimmed = name.trim();
  const existing = await sql<Member>("select id, name from members where lower(name) = lower($1)", [trimmed]);
  if (existing[0]) return existing[0];
  const member = { id: newId(), name: trimmed };
  await sql("insert into members (id, name) values ($1, $2)", [member.id, member.name]);
  return member;
}

export async function getTrip(): Promise<Trip> {
  const rows = await sql<{ name: string; start_date: string | null; window_note: string }>(
    "select name, start_date::text, window_note from trip where id = 1",
  );
  const row = rows[0];
  return {
    name: row?.name ?? "Nippon V3",
    startDate: row?.start_date ?? null,
    windowNote: row?.window_note ?? "",
  };
}

export async function patchTrip(patch: { name?: string; startDate?: string | null; windowNote?: string }): Promise<Trip> {
  const current = await getTrip();
  const next = {
    name: patch.name ?? current.name,
    startDate: patch.startDate === undefined ? current.startDate : patch.startDate,
    windowNote: patch.windowNote ?? current.windowNote,
  };
  await sql("update trip set name = $1, start_date = $2, window_note = $3 where id = 1", [
    next.name,
    next.startDate,
    next.windowNote,
  ]);
  return next;
}

export async function listItems(): Promise<ItineraryItem[]> {
  const rows = await sql<ItemRow>(
    `select id, day_number, city, start_time, title, notes, category, map_url, reservation_url, ticket_url,
            sort_order, is_sample, updated_by
     from itinerary_items
     where deleted_at is null
     order by day_number, sort_order, title`,
  );
  return rows.map(mapItem);
}

export async function getItem(id: string, includeDeleted = false): Promise<ItineraryItem | null> {
  const rows = await sql<ItemRow>(
    `select id, day_number, city, start_time, title, notes, category, map_url, reservation_url, ticket_url,
            sort_order, is_sample, updated_by
     from itinerary_items
     where id = $1 ${includeDeleted ? "" : "and deleted_at is null"}`,
    [id],
  );
  return rows[0] ? mapItem(rows[0]) : null;
}

export async function createItem(
  input: {
    dayNumber: number;
    city: string;
    startTime?: string | null;
    title: string;
    notes?: string;
    category: ItineraryItem["category"];
    mapUrl?: string | null;
    reservationUrl?: string | null;
    ticketUrl?: string | null;
    sortOrder?: number;
  },
  updatedBy: string | null,
): Promise<ItineraryItem> {
  const id = newId();
  await sql(
    `insert into itinerary_items
      (id, day_number, city, start_time, title, notes, category, map_url, reservation_url, ticket_url, sort_order, is_sample, updated_by)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,false,$12)`,
    [
      id,
      input.dayNumber,
      input.city,
      input.startTime ?? null,
      input.title,
      input.notes ?? "",
      input.category,
      input.mapUrl ?? null,
      input.reservationUrl ?? null,
      input.ticketUrl ?? null,
      input.sortOrder ?? 0,
      updatedBy,
    ],
  );
  return (await getItem(id))!;
}

export async function updateItem(
  id: string,
  patch: Partial<{
    dayNumber: number;
    city: string;
    startTime: string | null;
    title: string;
    notes: string;
    category: ItineraryItem["category"];
    mapUrl: string | null;
    reservationUrl: string | null;
    ticketUrl: string | null;
    sortOrder: number;
  }>,
  updatedBy: string | null,
): Promise<ItineraryItem | null> {
  const current = await getItem(id);
  if (!current) return null;
  const next = { ...current, ...patch, isSample: false, updatedBy };
  await sql(
    `update itinerary_items set
      day_number=$2, city=$3, start_time=$4, title=$5, notes=$6, category=$7,
      map_url=$8, reservation_url=$9, ticket_url=$10, sort_order=$11,
      is_sample=false, updated_by=$12, updated_at=now()
     where id=$1 and deleted_at is null`,
    [
      id,
      next.dayNumber,
      next.city,
      next.startTime,
      next.title,
      next.notes,
      next.category,
      next.mapUrl,
      next.reservationUrl,
      next.ticketUrl,
      next.sortOrder,
      updatedBy,
    ],
  );
  return getItem(id);
}

export async function softDeleteItem(id: string): Promise<ItineraryItem | null> {
  const current = await getItem(id);
  if (!current) return null;
  await sql("update itinerary_items set deleted_at = now(), updated_at = now() where id = $1", [id]);
  return current;
}

export async function restoreItem(id: string): Promise<ItineraryItem | null> {
  await sql("update itinerary_items set deleted_at = null, updated_at = now() where id = $1", [id]);
  return getItem(id);
}

export async function listRecommendations(memberId: string | null): Promise<Recommendation[]> {
  const rows = await sql<RecRow>(
    `select r.id, r.title, r.kind, r.city, r.note, r.url, r.created_by, r.is_sample,
            coalesce(sum(v.vote), 0) as score,
            max(case when v.member_id = $1 then v.vote else 0 end) as my_vote
     from recommendations r
     left join recommendation_votes v on v.recommendation_id = r.id
     where r.deleted_at is null
     group by r.id
     order by score desc, r.title`,
    [memberId],
  );
  return rows.map(mapRec);
}

export async function createRecommendation(
  input: { title: string; kind: Recommendation["kind"]; city: string; note?: string; url?: string | null },
  createdBy: string | null,
): Promise<Recommendation> {
  const id = newId();
  await sql(
    `insert into recommendations (id, title, kind, city, note, url, created_by, is_sample)
     values ($1,$2,$3,$4,$5,$6,$7,false)`,
    [id, input.title, input.kind, input.city, input.note ?? "", input.url ?? null, createdBy],
  );
  const list = await listRecommendations(null);
  return list.find((r) => r.id === id)!;
}

export async function updateRecommendation(
  id: string,
  patch: Partial<{ title: string; kind: Recommendation["kind"]; city: string; note: string; url: string | null }>,
  memberId: string | null,
): Promise<Recommendation | null> {
  const rows = await sql<{ id: string }>("select id from recommendations where id = $1 and deleted_at is null", [id]);
  if (!rows[0]) return null;
  const current = (await listRecommendations(memberId)).find((r) => r.id === id);
  if (!current) return null;
  await sql(
    `update recommendations set title=$2, kind=$3, city=$4, note=$5, url=$6, is_sample=false, updated_at=now()
     where id=$1`,
    [
      id,
      patch.title ?? current.title,
      patch.kind ?? current.kind,
      patch.city ?? current.city,
      patch.note ?? current.note,
      patch.url === undefined ? current.url : patch.url,
    ],
  );
  return (await listRecommendations(memberId)).find((r) => r.id === id) ?? null;
}

export async function deleteRecommendation(id: string): Promise<boolean> {
  const rows = await sql<{ id: string }>(
    "update recommendations set deleted_at = now() where id = $1 and deleted_at is null returning id",
    [id],
  );
  return Boolean(rows[0]);
}

export async function voteRecommendation(
  id: string,
  memberId: string,
  vote: -1 | 0 | 1,
): Promise<Recommendation | null> {
  const exists = await sql<{ id: string }>("select id from recommendations where id = $1 and deleted_at is null", [id]);
  if (!exists[0]) return null;
  if (vote === 0) {
    await sql("delete from recommendation_votes where recommendation_id = $1 and member_id = $2", [id, memberId]);
  } else {
    await sql(
      `insert into recommendation_votes (recommendation_id, member_id, vote)
       values ($1,$2,$3)
       on conflict (recommendation_id, member_id) do update set vote = excluded.vote`,
      [id, memberId, vote],
    );
  }
  return (await listRecommendations(memberId)).find((r) => r.id === id) ?? null;
}

export async function saveImage(mime: string, bytes: Buffer): Promise<string> {
  const id = newId();
  await sql("insert into images (id, mime, bytes) values ($1, $2, $3)", [id, mime, bytes]);
  return id;
}

export async function getImage(id: string): Promise<{ mime: string; bytes: Buffer } | null> {
  const rows = await sql<{ mime: string; bytes: Buffer | Uint8Array }>(
    "select mime, bytes from images where id = $1",
    [id],
  );
  const row = rows[0];
  if (!row) return null;
  return { mime: row.mime, bytes: Buffer.from(row.bytes) };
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
  const rows = after
    ? await sql<MessageRow>(
        `select m.id, m.author_id, mem.name as author_name, m.role, m.text, m.image_id, m.expense_id, m.actions, m.is_demo, m.created_at::text
         from chat_messages m
         left join members mem on mem.id = m.author_id
         where m.created_at > (select created_at from chat_messages where id = $1)
         order by m.created_at, m.id`,
        [after],
      )
    : await sql<MessageRow>(
        `select m.id, m.author_id, mem.name as author_name, m.role, m.text, m.image_id, m.expense_id, m.actions, m.is_demo, m.created_at::text
         from chat_messages m
         left join members mem on mem.id = m.author_id
         order by m.created_at, m.id`,
      );
  return rows.map(mapMessage);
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
    `insert into chat_messages (id, author_id, role, text, image_id, expense_id, actions, is_demo)
     values ($1,$2,$3,$4,$5,$6,$7::jsonb,$8)`,
    [
      id,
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
     left join members mem on mem.id = m.author_id
     where m.id = $1`,
    [id],
  );
  return mapMessage(rows[0]);
}

export async function loadWeather() {
  const { getWeather } = await import("./weather/get-weather");
  return getWeather();
}

export function formatWeatherSummary(data: Awaited<ReturnType<typeof loadWeather>>): string {
  const live = data.cities.filter((city) => city.current || city.days.length > 0);
  if (live.length === 0) return "Weather unavailable";
  return data.cities
    .map((city) => {
      if (!city.current && city.days.length === 0) {
        return `${city.city}: Weather unavailable`;
      }
      const now = city.current ? `${city.current.tempC}°C` : "no current reading";
      const stale = city.isStale
        ? ` Stale, last fetched ${city.fetchedAt ?? "unknown time"}.`
        : city.fetchedAt
          ? ` Fetched ${city.fetchedAt}.`
          : "";
      const today = city.days[0]
        ? ` Today ${city.days[0].lowC}–${city.days[0].highC}°C.`
        : "";
      return `${city.city}: ${now}.${today}${stale}`;
    })
    .join("\n");
}

export async function knownWeather(): Promise<string | null> {
  try {
    return formatWeatherSummary(await loadWeather());
  } catch {
    return "Weather unavailable";
  }
}

export function llmConfigured(): boolean {
  return (process.env.XAI_API_KEY ?? "").trim() !== "";
}

export function trackerConfigured(): boolean {
  return (process.env.TRACKER_URL ?? "").trim() !== "";
}

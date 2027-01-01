import { sql, transaction } from "./db";
import { JudgeAccessError, judgeConfigured, judgeTurn, type JudgeTurn } from "./quality-judge";
import { profileIdForAllowlistedEmail } from "./allowlist";

const batchSize = 8;

async function reserveBatch() {
  return transaction(async (q) => {
    const [run] = await q<{ day: string }>(
      "insert into quality_runs default values on conflict do nothing returning day::text",
    );
    if (!run) return null;
    for (const statement of [
      "delete from quality_runs where started_at < now()-interval '14 days'",
      "delete from quality_reviews where status='pending' and queued_at < now()-interval '7 days'",
      "delete from quality_reviews where queued_at < now()-interval '14 days'",
      "delete from quality_activity where seen_at < now()-interval '14 days'",
      "delete from quality_metrics where recorded_at < now()-interval '14 days'",
      "delete from ai_health_events where recorded_at < now()-interval '14 days'",
      "update quality_reviews set status='failed', reviewed_at=now() where status='running' and queued_at < now()-interval '1 hour'",
    ])
      await q(statement);
    // Give each traveler a first pick before taking a second case.
    const rows = await q<{ message_id: string }>(
      `
      with eligible as (
        select r.message_id,r.queued_at,
          row_number() over(partition by r.user_id order by r.queued_at desc) as priority
        from quality_reviews r where r.status='pending' and r.queued_at < now()-interval '30 minutes'
        and r.queued_at >= now()-interval '7 days'
      )
      update quality_reviews set status='running' where message_id in
        (select message_id from eligible order by priority,queued_at desc limit $1)
        and status='pending' returning message_id`,
      [batchSize],
    );
    return { day: run.day, rows };
  });
}

type InputRow = {
  user_id: string;
  auth_email: string;
  request: string;
  reply: string;
  context: JudgeTurn["context"];
  offered: number;
  confirmed: boolean;
  writes: number;
  private_names: string[];
  private_phrases: string[];
  previous: string | null;
};

// Recheck consent, current membership and the original thread right before
// each request. No uploads, ticket data, wallet content or document data.
// The preceding answer is eligible only if it was already screened and scored under consent.
async function loadTurn(id: string): Promise<JudgeTurn | null> {
  const [row] = await sql<InputRow>(
    `
    select r.user_id, p.auth_email, u.text as request, a.text as reply, r.context,
      jsonb_array_length(coalesce(a.tool_results->0->'offer'->'items','[]')) as offered,
      coalesce(a.tool_results->0->'offer'->>'consumed'='true',false) as confirmed,
      (select count(*)::int from change_rows cr join change_sets cs on cs.id=cr.set_id
        where cs.trip_id=a.trip_id and cs.via='assistant'
        and exists(select 1 from jsonb_array_elements(a.actions) as act
          where act->>'kind'='undo-change' and cs.id::text=act->>'itemId')) as writes,
      array(select name from users where profile_ready_at is not null) as private_names,
      array(select name from stays where trip_id=a.trip_id and name is not null) as private_phrases,
      (select case when m.role='assistant' and length(m.text)<=600 and exists(
        select 1 from quality_reviews older where older.message_id=m.id and older.user_id=p.id and older.status='scored'
      ) then m.text end from chat_messages m where m.trip_id=a.trip_id and m.thread_user_id=p.id
        and m.created_at<u.created_at and m.created_at>=c.since
        and m.created_at>u.created_at-interval '30 minutes' order by m.created_at desc limit 1) as previous
    from quality_reviews r join quality_consent c on c.user_id=r.user_id
    join users p on p.id=c.user_id and p.profile_ready_at is not null
    join chat_messages a on r.message_id=a.id and a.thread_user_id=p.id
    join chat_messages u on u.request_id=a.request_id and u.thread_user_id=p.id and u.trip_id=a.trip_id
    join trip_members tm on tm.user_id=p.id and tm.trip_id=a.trip_id
    join trips t on t.id=a.trip_id and t.deleted_at is null
    where r.message_id=$1 and r.status='running' and a.role='assistant' and u.role='user'
      and u.author_id=p.id and u.created_at>=c.since and u.turn_status='completed'
      and a.image_id is null and u.image_id is null and a.expense_id is null
      and not a.is_demo and not u.is_demo`,
    [id],
  );
  if (!row || !row.auth_email || profileIdForAllowlistedEmail(row.auth_email) !== row.user_id) return null;
  return {
    request: row.request,
    reply: row.reply,
    previous: row.previous ?? undefined,
    privateNames: row.private_names,
    privatePhrases: row.private_phrases,
    context: {
      ...row.context,
      offered: row.offered,
      confirmed: row.confirmed || (row.writes > 0 && row.reply === "Trip updated."),
      saved: Math.max(row.context.saved, row.writes),
    },
  };
}

type Health = "ready" | "access" | "unavailable";

export async function gatewayHealth() {
  const [last] = await sql<{ gateway_status: Health }>(
    "select gateway_status from quality_runs where gateway_status is not null order by finished_at desc limit 1",
  );
  return last?.gateway_status;
}

async function checkGateway(): Promise<Health> {
  try {
    const sample = await judgeTurn({
      request: "Can you suggest a relaxing walk?",
      reply: "Take the riverside path for an easy walk. Allow about half an hour.",
      context: {
        offered: 0,
        saved: 0,
        duplicate: false,
        hasSources: false,
        toolErrors: 0,
        confirmed: false,
        clarification: false,
        plannedDays: 2,
        scheduledItems: 0,
        stays: 1,
      },
    });
    return sample?.score == null ? "unavailable" : "ready";
  } catch (error) {
    return error instanceof JudgeAccessError ? "access" : "unavailable";
  }
}

async function finish(day: string, probe: boolean, health?: Health) {
  await sql("update quality_runs set finished_at=now(),gateway_status=$3 where day=$1 and probe=$2", [
    day,
    probe,
    health ?? null,
  ]);
}

export async function runQualityBatch(probe = false) {
  // A manual probe has a single extra attempt for rechecking after a fix.
  if (probe) {
    const [lock] = await sql<{ day: string }>(`insert into quality_runs(probe) values(true)
       on conflict (day,probe) do update set attempts=quality_runs.attempts+1,
       started_at=now(),finished_at=null,gateway_status=null
       where quality_runs.gateway_status in ('access','unavailable') and quality_runs.attempts < 2
       returning day::text`);
    if (!lock) return { alreadyRan: true };
    const health = await checkGateway();
    await finish(lock.day, true, health);
    return health === "ready" ? { verified: true } : { verified: false, failed: 1, health };
  }
  const batch = await reserveBatch();
  if (!batch) return { alreadyRan: true };
  const defer = async (health: Health) => {
    await sql(
      "update quality_reviews set status='pending' where message_id=any($1::text[]) and status='running'",
      [batch.rows.map((row) => row.message_id)],
    );
    await finish(batch.day, false, health);
    return { failed: 1, health };
  };
  // Do not try a real conversation until a fictional turn has worked.
  let health: Health | undefined;
  if (batch.rows.length && (await gatewayHealth()) !== "ready") {
    health = await checkGateway();
    if (health !== "ready") return defer(health);
  }
  let scored = 0,
    skipped = 0,
    failed = 0;
  for (const { message_id: id } of batch.rows) {
    try {
      const input = await loadTurn(id);
      const result = input && (await judgeTurn(input));
      const saved = await sql(
        `update quality_reviews set status=$2, reviewed_at=now(),result=$3::jsonb
        where message_id=$1 and status='running' returning 1`,
        [id, result ? "scored" : "skipped", result ? JSON.stringify(result) : null],
      );
      if (result && saved.length) scored++;
      else skipped++;
    } catch (error) {
      if (error instanceof JudgeAccessError) return defer("access");
      failed++;
      await sql(
        "update quality_reviews set status='failed',reviewed_at=now() where message_id=$1 and status='running'",
        [id],
      );
    }
  }
  await finish(batch.day, false, scored ? "ready" : failed ? "unavailable" : health);
  return { configured: judgeConfigured(), scored, skipped, failed };
}

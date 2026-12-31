import { sql } from "@/server/infra/db";
import { relayUsage, type RelayUsage } from "@/server/llm/gemini";

// Admin dashboard: plain SQL against the core tables, read live on every request.

export type Range = "24h" | "7d" | "30d" | "all";
export const RANGES: Range[] = ["24h", "7d", "30d", "all"];

export type DashboardData = {
  range: Range;
  /** Bucket size of byDay: hourly for 24h, and also when the data spans 2 days or less, so the chart is never one dot. */
  bucket: "hour" | "day";
  generatedAt: string;
  kpis: {
    conversations: number; messages: number; totalCostUsd: number; avgCostPerAnswerUsd: number;
    answers: number; p50TtfwMs: number | null; p95TtfwMs: number | null; groundingFailures: number;
  };
  categories: { category: string; count: number }[];
  human: { happy: number; neutral: number; unhappy: number; total: number };
  ai: { positive: number; neutral: number; negative: number; total: number; avgConfidence: number | null };
  agreement: { pairs: number; agree: number; rate: number | null };
  byDay: { bucket: string; tokens: number; costUsd: number }[];
  byStage: { stage: string; calls: number; inputTokens: number; outputTokens: number; thinkingTokens: number; costUsd: number; avgLatencyMs: number }[];
  byModel: { model: string; calls: number; tokens: number; costUsd: number }[];
  /** Agent ops: which tools the agent called, which guardrails fired, and reports from users. */
  routes: { route: string; count: number; avgMs: number }[];
  guardrails: { name: string; count: number }[];
  reports: { messageId: string; conversationId: string; reason: string; createdAt: string }[];
  conversations: {
    id: string; title: string; username: string; messages: number; tokens: number; costUsd: number; updatedAt: string;
    ratings: Record<string, number>; sentiment: Record<string, number>;
  }[];
  /** Questions the KB could not answer well: declined as off-topic, facts failed the check, or the user was unhappy. */
  gaps: { question: string; reason: "off_topic" | "facts_failed" | "unhappy"; conversationId: string; createdAt: string }[];
  /** User messages by hour of day (IST), for the activity strip. */
  byHour: { hour: number; count: number }[];
  /** How candidates use the assistant. */
  behaviour: {
    depth: { one: number; twoThree: number; fourSeven: number; eightPlus: number; avgTurns: number | null };
    users: { total: number; returning: number };
    firstIntent: { category: string; count: number }[];
    transitions: { from: string; to: string; count: number }[];
    funnel: { uploads: number; jobAnswers: number; ratedJobAnswers: number; happyJobAnswers: number };
    ratingRate: number | null;
    sentimentTrend: { bucket: string; positive: number; neutral: number; negative: number }[];
  };
  /** Live operations, independent of the range. */
  ops: {
    quota: { model: string; today: number; lastMinute: number; rpd: number | null; rpm: number | null }[];
    quotaResetsAt: string;
    /** Alumnx key relay: monthly budget as the relay counts it. Null on a direct Google key. */
    relay: RelayUsage | null;
    budget: { spentTodayUsd: number; topUserTodayUsd: number; capPerUserUsd: number };
    activeUsersToday: number;
    refusedRate: number | null;
    worker: { pending: number; failed: number };
  };
};

export type ConversationDetail = {
  id: string; title: string; username: string; createdAt: string; totalCostUsd: number;
  messages: {
    id: string; role: "user" | "assistant"; content: string; category: string | null; createdAt: string;
    ttfwMs: number | null; grounded: boolean | null; attachment: string | null;
    stages: { stage: string; model: string; inputTokens: number; outputTokens: number; thinkingTokens: number; costUsd: number; latencyMs: number }[];
    feedback: { rating: string; comment: string | null } | null;
    sentiment: { label: string; confidence: number; model: string } | null;
  }[];
};

const n = (v: unknown) => (v === null || v === undefined ? 0 : Number(v));
const nn = (v: unknown) => (v === null || v === undefined ? null : Number(v));
type Row = Record<string, unknown>;

function since(range: Range): string {
  const hours = { "24h": 24, "7d": 24 * 7, "30d": 24 * 30, all: 0 }[range];
  return hours ? new Date(Date.now() - hours * 3600_000).toISOString() : "1970-01-01T00:00:00Z";
}

export async function getDashboard(range: Range): Promise<DashboardData> {
  const s = since(range);
  // Hourly buckets for 24h, and for longer ranges whose data spans 2 days or less.
  const [span] = (await sql`select coalesce(extract(epoch from max(created_at) - min(created_at)), 0)::float as secs
    from core.usage where created_at >= ${s}::timestamptz`) as { secs: number }[];
  const bucket: "hour" | "day" = range === "24h" || span.secs <= 2 * 86400 ? "hour" : "day";

  const relayP = relayUsage();
  const [kpi, cats, human, ai, agree, byDay, byStage, byModel, convs, routes, guards, reports, gaps, byHour, quota, budget, worker, fallback,
    depth, users, firstIntent, transitions, funnel, sentTrend] = await Promise.all([
    sql`select
      (select count(distinct conversation_id) from core.messages where created_at >= ${s}::timestamptz) as conversations,
      (select count(*) from core.messages where created_at >= ${s}::timestamptz) as messages,
      (select count(*) from core.messages where role = 'assistant' and not (meta ? 'error') and created_at >= ${s}::timestamptz) as answers,
      (select coalesce(sum(cost_usd), 0) from core.usage where created_at >= ${s}::timestamptz) as cost,
      (select percentile_cont(0.5) within group (order by (meta->>'ttfwMs')::float) from core.messages
        where role = 'assistant' and not (meta ? 'error') and meta->>'ttfwMs' is not null and created_at >= ${s}::timestamptz) as p50,
      (select percentile_cont(0.95) within group (order by (meta->>'ttfwMs')::float) from core.messages
        where role = 'assistant' and not (meta ? 'error') and meta->>'ttfwMs' is not null and created_at >= ${s}::timestamptz) as p95,
      (select count(*) from core.messages where role = 'assistant' and not (meta ? 'error') and meta->>'grounded' = 'false'
        and created_at >= ${s}::timestamptz) as grounding_failures`,
    sql`select coalesce(category, 'uncategorised') as category, count(*) as count from core.messages
      where role = 'assistant' and not (meta ? 'error') and created_at >= ${s}::timestamptz group by 1 order by 2 desc`,
    sql`select rating, count(*) as count from core.feedback where created_at >= ${s}::timestamptz group by rating`,
    sql`select label, count(*) as count, avg(confidence) as conf from core.sentiment
      where created_at >= ${s}::timestamptz group by label`,
    sql`select count(*) as pairs, count(*) filter (where
        (f.rating = 'happy' and s.label = 'positive') or (f.rating = 'neutral' and s.label = 'neutral')
        or (f.rating = 'unhappy' and s.label = 'negative')) as agree
      from core.feedback f
      join core.messages a on a.id = f.message_id
      join lateral (select u.id from core.messages u where u.conversation_id = a.conversation_id
        and u.role = 'user' and u.created_at <= a.created_at order by u.created_at desc limit 1) u on true
      join core.sentiment s on s.message_id = u.id
      where f.created_at >= ${s}::timestamptz`,
    sql`select to_char(date_trunc(${bucket}, created_at), 'YYYY-MM-DD"T"HH24:00') as bucket,
        sum(input_tokens + output_tokens + thinking_tokens) as tokens, sum(cost_usd) as cost
      from core.usage where created_at >= ${s}::timestamptz group by 1 order by 1`,
    sql`select stage, count(*) as calls, sum(input_tokens) as i, sum(output_tokens) as o, sum(thinking_tokens) as t,
        sum(cost_usd) as cost, avg(latency_ms) as lat
      from core.usage where created_at >= ${s}::timestamptz group by stage order by sum(cost_usd) desc`,
    sql`select model, count(*) as calls, sum(input_tokens + output_tokens + thinking_tokens) as tokens, sum(cost_usd) as cost
      from core.usage where created_at >= ${s}::timestamptz group by model order by sum(cost_usd) desc`,
    sql`select c.id, c.title, u.username, c.updated_at,
        (select count(*) from core.messages m where m.conversation_id = c.id) as messages,
        (select coalesce(sum(input_tokens + output_tokens + thinking_tokens), 0) from core.usage x where x.conversation_id = c.id) as tokens,
        (select coalesce(sum(cost_usd), 0) from core.usage x where x.conversation_id = c.id) as cost,
        (select json_object_agg(rating, cnt) from (select f.rating, count(*) as cnt from core.feedback f
          join core.messages m on m.id = f.message_id where m.conversation_id = c.id group by f.rating) r) as ratings,
        (select json_object_agg(label, cnt) from (select s.label, count(*) as cnt from core.sentiment s
          join core.messages m on m.id = s.message_id where m.conversation_id = c.id group by s.label) l) as sentiment
      from core.conversations c join core.users u on u.id = c.user_id
      where c.updated_at >= ${s}::timestamptz order by c.updated_at desc limit 300`,
    sql`select coalesce(nullif(array_to_string(array(select jsonb_array_elements_text(meta->'tools')), ' → '), ''), 'direct reply') as route,
        count(*) as count, avg((meta->>'totalMs')::float) as ms
      from core.messages where role = 'assistant' and not (meta ? 'error') and (meta ? 'tools' or meta ? 'plan') and created_at >= ${s}::timestamptz
      group by 1 order by 2 desc limit 12`,
    sql`select g as name, count(*) as count from core.messages, jsonb_array_elements_text(coalesce(meta->'guardrails', '[]'::jsonb)) g
      where role = 'assistant' and not (meta ? 'error') and created_at >= ${s}::timestamptz group by 1 order by 2 desc`,
    sql`select f.message_id, m.conversation_id, substr(f.comment, 10) as reason, f.created_at from core.feedback f
      join core.messages m on m.id = f.message_id
      where f.comment like '[report]%' and f.created_at >= ${s}::timestamptz order by f.created_at desc limit 20`,
    sql`select q.content as question, a.conversation_id, a.created_at,
        case when a.category = 'out_of_scope' then 'off_topic' when a.meta->>'grounded' = 'false' then 'facts_failed' else 'unhappy' end as reason
      from core.messages a
      left join core.feedback f on f.message_id = a.id
      join lateral (select u.content from core.messages u where u.conversation_id = a.conversation_id and u.role = 'user'
        and u.created_at <= a.created_at order by u.created_at desc limit 1) q on true
      where a.role = 'assistant' and a.created_at >= ${s}::timestamptz
        and (a.category = 'out_of_scope' or a.meta->>'grounded' = 'false' or f.rating = 'unhappy')
      order by a.created_at desc limit 12`,
    sql`select extract(hour from created_at at time zone 'Asia/Kolkata')::int as hour, count(*) as count
      from core.messages where role = 'user' and created_at >= ${s}::timestamptz group by 1 order by 1`,
    // Gemini free-tier quotas reset at midnight Pacific time; count the calls this app logged since then.
    sql`select model,
        count(*) filter (where created_at >= date_trunc('day', now() at time zone 'America/Los_Angeles') at time zone 'America/Los_Angeles') as today,
        count(*) filter (where created_at > now() - interval '1 minute') as last_minute
      from core.usage where created_at > now() - interval '2 days' and model <> 'cache' group by model order by 2 desc`,
    sql`select coalesce(sum(cost_usd), 0) as spent, coalesce(max(per_user), 0) as top_user,
        (select count(distinct user_id) from core.usage where created_at > date_trunc('day', now() at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata') as users
      from (select user_id, sum(cost_usd) as per_user, sum(cost_usd) as cost_usd from core.usage
        where created_at > date_trunc('day', now() at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata' group by user_id) t`,
    sql`select count(*) filter (where processed_at is null and attempts < 5) as pending,
        count(*) filter (where processed_at is null and attempts >= 5) as failed from raw.events`,
    sql`select count(*) filter (where meta->'guardrails' ? 'unverified_answer_refused') as fb, count(*) as total
      from core.messages where role = 'assistant' and not (meta ? 'error') and created_at >= ${s}::timestamptz`,
    // ---- behaviour ----
    sql`with t as (select (select count(*) from core.messages m where m.conversation_id = c.id and m.role = 'user') as turns
        from core.conversations c where c.created_at >= ${s}::timestamptz)
      select count(*) filter (where turns = 1) as one, count(*) filter (where turns between 2 and 3) as two3,
        count(*) filter (where turns between 4 and 7) as four7, count(*) filter (where turns >= 8) as eight,
        avg(turns) filter (where turns > 0) as avg from t`,
    sql`select count(*) as total, count(*) filter (where days > 1) as returning from (
        select c.user_id, count(distinct date_trunc('day', m.created_at at time zone 'Asia/Kolkata')) as days
        from core.messages m join core.conversations c on c.id = m.conversation_id
        where m.role = 'user' and m.created_at >= ${s}::timestamptz group by c.user_id) t`,
    sql`select category, count(*) as count from (
        select distinct on (conversation_id) conversation_id, coalesce(category, 'uncategorised') as category
        from core.messages where role = 'assistant' and not (meta ? 'error') and created_at >= ${s}::timestamptz order by conversation_id, created_at) t
      group by 1 order by 2 desc limit 6`,
    sql`with a as (select conversation_id, coalesce(category, 'uncategorised') as cat,
          row_number() over (partition by conversation_id order by created_at) as rn
        from core.messages where role = 'assistant' and not (meta ? 'error') and created_at >= ${s}::timestamptz)
      select x.cat as "from", y.cat as "to", count(*) as count from a x
        join a y on y.conversation_id = x.conversation_id and y.rn = x.rn + 1
      where x.cat <> y.cat group by 1, 2 order by 3 desc limit 6`,
    sql`select
        (select count(*) from core.messages where role = 'user' and meta ? 'attachment' and created_at >= ${s}::timestamptz) as uploads,
        (select count(*) from core.messages where role = 'assistant' and not (meta ? 'error') and jsonb_typeof(jobs) = 'array' and jsonb_array_length(jobs) > 0
          and created_at >= ${s}::timestamptz) as job_answers,
        (select count(*) from core.feedback f join core.messages m on m.id = f.message_id
          where jsonb_typeof(m.jobs) = 'array' and jsonb_array_length(m.jobs) > 0 and m.created_at >= ${s}::timestamptz) as rated_jobs,
        (select count(*) from core.feedback f join core.messages m on m.id = f.message_id
          where jsonb_typeof(m.jobs) = 'array' and jsonb_array_length(m.jobs) > 0 and f.rating = 'happy' and m.created_at >= ${s}::timestamptz) as happy_jobs`,
    sql`select to_char(date_trunc(${bucket}, created_at), 'YYYY-MM-DD"T"HH24:00') as bucket,
        count(*) filter (where label = 'positive') as pos, count(*) filter (where label = 'neutral') as neu,
        count(*) filter (where label = 'negative') as neg
      from core.sentiment where created_at >= ${s}::timestamptz group by 1 order by 1`,
  ]);

  const k = (kpi[0] ?? {}) as Row;
  const answers = n(k.answers);
  const cost = n(k.cost);
  const hm = Object.fromEntries((human as Row[]).map((r) => [String(r.rating), n(r.count)]));
  const am = Object.fromEntries((ai as Row[]).map((r) => [String(r.label), n(r.count)]));
  const aiTotal = (ai as Row[]).reduce((a, r) => a + n(r.count), 0);
  const confSum = (ai as Row[]).reduce((a, r) => a + n(r.conf) * n(r.count), 0);
  const ag = (agree[0] ?? {}) as Row;
  const pairs = n(ag.pairs);

  const limitsFor = (model: string) => model.includes("embedding")
    ? { rpd: null, rpm: null }
    : { rpd: Number(process.env.GEMINI_RPD ?? 500), rpm: Number(process.env.GEMINI_RPM ?? (process.env.GEMINI_BASE_URL ? 30 : 15)) };
  const pt = new Date(new Date().toLocaleString("en-US", { timeZone: "America/Los_Angeles" }));
  const msToMidnightPt = (24 * 3600 - (pt.getHours() * 3600 + pt.getMinutes() * 60 + pt.getSeconds())) * 1000;
  const b = (budget[0] ?? {}) as Row;
  const w = (worker[0] ?? {}) as Row;
  const fb = (fallback[0] ?? {}) as Row;

  return {
    range,
    bucket,
    generatedAt: new Date().toISOString(),
    kpis: {
      conversations: n(k.conversations), messages: n(k.messages), answers, totalCostUsd: cost,
      avgCostPerAnswerUsd: answers ? cost / answers : 0,
      p50TtfwMs: nn(k.p50), p95TtfwMs: nn(k.p95), groundingFailures: n(k.grounding_failures),
    },
    categories: (cats as Row[]).map((r) => ({ category: String(r.category), count: n(r.count) })),
    human: { happy: hm.happy ?? 0, neutral: hm.neutral ?? 0, unhappy: hm.unhappy ?? 0,
      total: (hm.happy ?? 0) + (hm.neutral ?? 0) + (hm.unhappy ?? 0) },
    ai: { positive: am.positive ?? 0, neutral: am.neutral ?? 0, negative: am.negative ?? 0, total: aiTotal,
      avgConfidence: aiTotal ? confSum / aiTotal : null },
    agreement: { pairs, agree: n(ag.agree), rate: pairs ? n(ag.agree) / pairs : null },
    byDay: (byDay as Row[]).map((r) => ({ bucket: String(r.bucket), tokens: n(r.tokens), costUsd: n(r.cost) })),
    byStage: (byStage as Row[]).map((r) => ({
      stage: String(r.stage), calls: n(r.calls), inputTokens: n(r.i), outputTokens: n(r.o), thinkingTokens: n(r.t),
      costUsd: n(r.cost), avgLatencyMs: n(r.lat),
    })),
    byModel: (byModel as Row[]).map((r) => ({ model: String(r.model), calls: n(r.calls), tokens: n(r.tokens), costUsd: n(r.cost) })),
    routes: (routes as Row[]).map((r) => ({ route: String(r.route), count: n(r.count), avgMs: n(r.ms) })),
    guardrails: (guards as Row[]).map((r) => ({ name: String(r.name), count: n(r.count) })),
    reports: (reports as Row[]).map((r) => ({ messageId: String(r.message_id), conversationId: String(r.conversation_id),
      reason: String(r.reason ?? ""), createdAt: new Date(String(r.created_at)).toISOString() })),
    conversations: (convs as Row[]).map((r) => ({
      id: String(r.id), title: String(r.title), username: String(r.username), messages: n(r.messages),
      tokens: n(r.tokens), costUsd: n(r.cost), updatedAt: new Date(String(r.updated_at)).toISOString(),
      ratings: (r.ratings as Record<string, number>) ?? {}, sentiment: (r.sentiment as Record<string, number>) ?? {},
    })),
    gaps: (gaps as Row[]).map((r) => ({ question: String(r.question).slice(0, 200), reason: r.reason as DashboardData["gaps"][number]["reason"],
      conversationId: String(r.conversation_id), createdAt: new Date(String(r.created_at)).toISOString() })),
    byHour: (byHour as Row[]).map((r) => ({ hour: n(r.hour), count: n(r.count) })),
    behaviour: (() => {
      const dp = (depth[0] ?? {}) as Row, us = (users[0] ?? {}) as Row, fn = (funnel[0] ?? {}) as Row;
      return {
        depth: { one: n(dp.one), twoThree: n(dp.two3), fourSeven: n(dp.four7), eightPlus: n(dp.eight), avgTurns: nn(dp.avg) },
        users: { total: n(us.total), returning: n(us.returning) },
        firstIntent: (firstIntent as Row[]).map((r) => ({ category: String(r.category), count: n(r.count) })),
        transitions: (transitions as Row[]).map((r) => ({ from: String(r.from), to: String(r.to), count: n(r.count) })),
        funnel: { uploads: n(fn.uploads), jobAnswers: n(fn.job_answers), ratedJobAnswers: n(fn.rated_jobs), happyJobAnswers: n(fn.happy_jobs) },
        ratingRate: answers ? (((human as Row[]).reduce((a, r) => a + n(r.count), 0)) / answers) : null,
        sentimentTrend: (sentTrend as Row[]).map((r) => ({ bucket: String(r.bucket), positive: n(r.pos), neutral: n(r.neu), negative: n(r.neg) })),
      };
    })(),
    ops: {
      quota: (quota as Row[]).map((r) => ({ model: String(r.model), today: n(r.today), lastMinute: n(r.last_minute), ...limitsFor(String(r.model)) })),
      quotaResetsAt: new Date(Date.now() + msToMidnightPt).toISOString(),
      relay: await relayP,
      budget: { spentTodayUsd: n(b.spent), topUserTodayUsd: n(b.top_user), capPerUserUsd: Number(process.env.DAILY_BUDGET_USD ?? 0.25) },
      activeUsersToday: n(b.users),
      refusedRate: n(fb.total) ? n(fb.fb) / n(fb.total) : null,
      worker: { pending: n(w.pending), failed: n(w.failed) },
    },
  };
}

export async function getConversationDetail(id: string): Promise<ConversationDetail | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const [conv, msgs, usage] = await Promise.all([
    sql`select c.id, c.title, c.created_at, u.username from core.conversations c
      join core.users u on u.id = c.user_id where c.id = ${id}`,
    sql`select m.id, m.role, m.content, m.category, m.meta, m.created_at,
        f.rating, f.comment, s.label, s.confidence, s.model as s_model
      from core.messages m
      left join core.feedback f on f.message_id = m.id
      left join core.sentiment s on s.message_id = m.id
      where m.conversation_id = ${id} order by m.created_at, m.role desc`,
    sql`select message_id, stage, model, input_tokens, output_tokens, thinking_tokens, cost_usd, latency_ms
      from core.usage where conversation_id = ${id} order by id`,
  ]);
  const c = conv[0] as Row | undefined;
  if (!c) return null;

  const byMsg = new Map<string, ConversationDetail["messages"][number]["stages"]>();
  for (const u of usage as Row[]) {
    const key = String(u.message_id ?? "");
    const list = byMsg.get(key) ?? [];
    list.push({ stage: String(u.stage), model: String(u.model), inputTokens: n(u.input_tokens),
      outputTokens: n(u.output_tokens), thinkingTokens: n(u.thinking_tokens), costUsd: n(u.cost_usd), latencyMs: n(u.latency_ms) });
    byMsg.set(key, list);
  }

  const messages = (msgs as Row[]).map((m) => {
    const meta = (m.meta ?? {}) as { ttfwMs?: number; grounded?: boolean; attachment?: string;
      usage?: { stages?: ConversationDetail["messages"][number]["stages"] } };
    return {
      id: String(m.id), role: m.role as "user" | "assistant", content: String(m.content),
      category: (m.category as string | null) ?? null, createdAt: new Date(String(m.created_at)).toISOString(),
      ttfwMs: meta.ttfwMs ?? null, grounded: meta.grounded ?? null, attachment: meta.attachment ?? null,
      stages: byMsg.get(String(m.id)) ?? meta.usage?.stages ?? [],
      feedback: m.rating ? { rating: String(m.rating), comment: (m.comment as string | null) ?? null } : null,
      sentiment: m.label ? { label: String(m.label), confidence: n(m.confidence), model: String(m.s_model) } : null,
    };
  });
  const totalCostUsd = (usage as Row[]).reduce((a, u) => a + n(u.cost_usd), 0);
  return { id: String(c.id), title: String(c.title), username: String(c.username),
    createdAt: new Date(String(c.created_at)).toISOString(), totalCostUsd, messages };
}

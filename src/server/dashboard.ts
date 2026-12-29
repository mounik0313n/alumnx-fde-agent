import { sql } from "./db";

// Admin dashboard: plain SQL against the core tables, read live on every request (ADR-010).

export type Range = "24h" | "7d" | "30d" | "all";
export const RANGES: Range[] = ["24h", "7d", "30d", "all"];

export type DashboardData = {
  range: Range;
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
  /** Agent ops: which tool routes the planner chose, which guardrails fired, and reports from users. */
  routes: { route: string; count: number; avgMs: number }[];
  guardrails: { name: string; count: number }[];
  reports: { messageId: string; conversationId: string; reason: string; createdAt: string }[];
  conversations: {
    id: string; title: string; username: string; messages: number; tokens: number; costUsd: number; updatedAt: string;
    ratings: Record<string, number>; sentiment: Record<string, number>;
  }[];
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
  const bucket = range === "24h" ? "hour" : "day";

  const [kpi, cats, human, ai, agree, byDay, byStage, byModel, convs, routes, guards, reports] = await Promise.all([
    sql`select
      (select count(distinct conversation_id) from core.messages where created_at >= ${s}::timestamptz) as conversations,
      (select count(*) from core.messages where created_at >= ${s}::timestamptz) as messages,
      (select count(*) from core.messages where role = 'assistant' and created_at >= ${s}::timestamptz) as answers,
      (select coalesce(sum(cost_usd), 0) from core.usage where created_at >= ${s}::timestamptz) as cost,
      (select percentile_cont(0.5) within group (order by (meta->>'ttfwMs')::float) from core.messages
        where role = 'assistant' and meta->>'ttfwMs' is not null and created_at >= ${s}::timestamptz) as p50,
      (select percentile_cont(0.95) within group (order by (meta->>'ttfwMs')::float) from core.messages
        where role = 'assistant' and meta->>'ttfwMs' is not null and created_at >= ${s}::timestamptz) as p95,
      (select count(*) from core.messages where role = 'assistant' and meta->>'grounded' = 'false'
        and created_at >= ${s}::timestamptz) as grounding_failures`,
    sql`select coalesce(category, 'uncategorised') as category, count(*) as count from core.messages
      where role = 'assistant' and created_at >= ${s}::timestamptz group by 1 order by 2 desc`,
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
      where c.updated_at >= ${s}::timestamptz order by c.updated_at desc limit 100`,
    sql`select coalesce(nullif(array_to_string(array(select jsonb_array_elements_text(meta->'plan'->'steps')), ' → '), ''), 'direct reply') as route,
        count(*) as count, avg((meta->>'totalMs')::float) as ms
      from core.messages where role = 'assistant' and meta ? 'plan' and created_at >= ${s}::timestamptz
      group by 1 order by 2 desc limit 12`,
    sql`select g as name, count(*) as count from core.messages, jsonb_array_elements_text(coalesce(meta->'guardrails', '[]'::jsonb)) g
      where role = 'assistant' and created_at >= ${s}::timestamptz group by 1 order by 2 desc`,
    sql`select f.message_id, m.conversation_id, substr(f.comment, 10) as reason, f.created_at from core.feedback f
      join core.messages m on m.id = f.message_id
      where f.comment like '[report]%' and f.created_at >= ${s}::timestamptz order by f.created_at desc limit 20`,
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

  return {
    range,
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

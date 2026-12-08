// Readouts, feedback, rules and learning stats from Supabase (schema cro). Server-side only.
// Connects as the restricted panel_app role (DATABASE_URL). Always the live database: example data only with CRO_MOCK=1
// (for development). A missing DATABASE_URL is an error on screen, never silent example data.
import { Pool } from "pg";
import type { Learning, Readout, ReadoutSummary, Rule, RuleScope, RuleTarget } from "./cro-types";

export class CroError extends Error {
  constructor(
    public kind: "not_found" | "bad_request" | "limit" | "unavailable",
    message: string,
  ) {
    super(message);
  }
}

export const FEEDBACK_AUTHORS = ["Pat", "Jovi", "Hussain"] as const;
export const MAX_ACTIVE = 15;

let pool: Pool | null = null;
const db = () => {
  if (!process.env.DATABASE_URL) return null;
  if (!pool) {
    pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 3, ssl: { rejectUnauthorized: false } });
    // Days, weeks and "last N days" are counted in New York time, not the server's.
    pool.on("connect", (c) => void c.query("set timezone to 'America/New_York'").catch(() => {}));
  }
  return pool;
};
export const croMock = () => process.env.CRO_MOCK === "1";

export async function q<T>(sql: string, params: unknown[] = []): Promise<T[]> {
  const conn = db();
  if (!conn) throw new CroError("unavailable", "The panel is not connected to the database: DATABASE_URL is missing in .env.");
  try {
    return (await conn.query(sql, params)).rows as T[];
  } catch (err) {
    console.error("[panel cro]", err instanceof Error ? err.message : err);
    throw new CroError("unavailable", "The database is not reachable.");
  }
}

/* ------------------------------------------------------------------ agents */

type AgentRow = { key: string; name: string; reports_to: string | null };

async function agents(): Promise<AgentRow[]> {
  if (croMock()) return MOCK.agents;
  return q<AgentRow>(`select key, name, reports_to from cro.agents where active order by reports_to nulls first, key`);
}

/** Who a rule can be for: each agent, each team (agent with reports), the whole company. */
export async function ruleTargets(): Promise<RuleTarget[]> {
  const list = await agents();
  const leads = new Set(list.map((a) => a.reports_to).filter(Boolean));
  return [
    ...list.map((a) => ({ scope: "agent" as const, key: a.key, label: a.name })),
    ...list.filter((a) => leads.has(a.key)).map((a) => ({ scope: "team" as const, key: a.key, label: `${a.name} team` })),
    { scope: "company" as const, key: null, label: "Whole company" },
  ];
}

/* ------------------------------------------------------------------ readouts + feedback */

export async function listReadouts(): Promise<ReadoutSummary[]> {
  if (croMock()) {
    return MOCK.readouts.map((r) => ({
      week_end: r.week_end,
      week_start: r.week_start,
      subject: r.subject,
      sent_at: r.sent_at,
      feedback_count: MOCK.feedback.filter((f) => f.week_end === r.week_end).length,
    }));
  }
  return q<ReadoutSummary>(
    `select r.week_end::text, r.week_start::text, r.subject, r.sent_at::text,
            (select count(*)::int from cro.readout_feedback f where f.week_end = r.week_end) as feedback_count
       from cro.readouts r order by r.week_end desc limit 104`,
  );
}

export async function getReadout(weekEnd: string): Promise<Readout> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(weekEnd)) throw new CroError("bad_request", "Not a valid week.");
  if (croMock()) {
    const r = MOCK.readouts.find((x) => x.week_end === weekEnd);
    if (!r) throw new CroError("not_found", "No readout for that week.");
    const feedback = MOCK.feedback.filter((f) => f.week_end === weekEnd);
    return { ...r, feedback };
  }
  const rows = await q<Omit<Readout, "feedback">>(
    `select week_end::text, week_start::text, subject, sent_at::text, content from cro.readouts where week_end = $1`,
    [weekEnd],
  );
  if (!rows[0]) throw new CroError("not_found", "No readout for that week.");
  const feedback = await q<Readout["feedback"][number]>(
    `select id, author, raw_text, submitted_at::text from cro.readout_feedback where week_end = $1 order by submitted_at`,
    [weekEnd],
  );
  return { ...rows[0], feedback };
}

export async function addFeedback(weekEnd: string, author: string, text: string): Promise<{ id: number }> {
  if (!(FEEDBACK_AUTHORS as readonly string[]).includes(author)) throw new CroError("bad_request", "Choose who is giving the feedback.");
  const body = text.trim();
  if (!body) throw new CroError("bad_request", "Write your feedback first.");
  if (body.length > 10000) throw new CroError("bad_request", "That feedback is too long.");
  await getReadout(weekEnd); // the week must exist
  if (croMock()) {
    const id = MOCK.feedback.length + 1;
    MOCK.feedback.push({ id, week_end: weekEnd, author, raw_text: body, submitted_at: new Date().toISOString() });
    return { id };
  }
  const rows = await q<{ id: number }>(
    `insert into cro.readout_feedback (week_end, author, raw_text) values ($1, $2, $3) returning id`,
    [weekEnd, author, body],
  );
  return rows[0];
}

/** Deletes one feedback. Rules made from it stay (they only lose the link). */
export async function deleteFeedback(id: number): Promise<void> {
  if (croMock()) {
    const i = MOCK.feedback.findIndex((f) => f.id === id);
    if (i < 0) throw new CroError("not_found", "That feedback no longer exists.");
    MOCK.feedback.splice(i, 1);
    return;
  }
  const rows = await q(`delete from cro.readout_feedback where id = $1 returning id`, [id]);
  if (!rows.length) throw new CroError("not_found", "That feedback no longer exists.");
}

/** Paperclip agent id of the CRO (cro.agents), used to wake it for new feedback. */
export async function croPaperclipId(): Promise<string | null> {
  if (croMock()) return process.env.PANEL_CRO_AGENT_ID || null;
  const rows = await q<{ id: string | null }>(`select paperclip_agent_id as id from cro.agents where key = 'cro'`);
  return rows[0]?.id ?? process.env.PANEL_CRO_AGENT_ID ?? null;
}

/* ------------------------------------------------------------------ rules */

const RULE_COLS = `id, scope, coalesce(for_agent, for_team) as target, rule_text, source, status, created_at::text, created_by`;

export async function listRules(): Promise<Rule[]> {
  if (croMock()) return [...MOCK.rules].sort((a, b) => b.created_at.localeCompare(a.created_at));
  return q<Rule>(`select ${RULE_COLS} from cro.agent_rules where status <> 'rejected' order by created_at desc`);
}

async function activeCount(scope: RuleScope, target: string | null, exceptId?: number): Promise<number> {
  if (croMock()) return MOCK.rules.filter((r) => r.status === "active" && r.scope === scope && r.target === target && r.id !== exceptId).length;
  const rows = await q<{ n: number }>(
    `select count(*)::int as n from cro.agent_rules
      where status = 'active' and scope = $1 and coalesce(for_agent, for_team) is not distinct from $2 and id <> coalesce($3, -1)`,
    [scope, target, exceptId ?? null],
  );
  return rows[0].n;
}

async function checkTarget(scope: RuleScope, target: string | null) {
  const ok = (await ruleTargets()).some((t) => t.scope === scope && t.key === target);
  if (!ok) throw new CroError("bad_request", "Choose who the rule is for.");
}

async function checkLimit(scope: RuleScope, target: string | null, exceptId?: number) {
  if ((await activeCount(scope, target, exceptId)) >= MAX_ACTIVE) {
    throw new CroError("limit", `There are already ${MAX_ACTIVE} active rules here. Switch one off first.`);
  }
}

const cols = (scope: RuleScope, target: string | null) => [scope === "agent" ? target : null, scope === "team" ? target : null];

export async function addRule(text: string, scope: RuleScope, target: string | null): Promise<Rule> {
  const body = text.trim();
  if (body.length < 5 || body.length > 400) throw new CroError("bad_request", "Write the rule in 5 to 400 characters.");
  await checkTarget(scope, target);
  await checkLimit(scope, target);
  if (croMock()) {
    const rule: Rule = { id: Math.max(0, ...MOCK.rules.map((r) => r.id)) + 1, scope, target, rule_text: body, source: "manual", status: "active", created_at: new Date().toISOString(), created_by: "panel" };
    MOCK.rules.push(rule);
    return rule;
  }
  const [forAgent, forTeam] = cols(scope, target);
  const rows = await q<Rule>(
    `insert into cro.agent_rules (scope, for_agent, for_team, rule_text, source, status, created_by)
     values ($1, $2, $3, $4, 'manual', 'active', 'panel') returning ${RULE_COLS}`,
    [scope, forAgent, forTeam, body],
  );
  return rows[0];
}

export type RuleAction =
  | { action: "approve"; scope: RuleScope; target: string | null }
  | { action: "reject" }
  | { action: "on" }
  | { action: "off" };

export async function changeRule(id: number, change: RuleAction): Promise<Rule> {
  const current = (await listRules()).find((r) => r.id === id);
  if (!current) throw new CroError("not_found", "That rule no longer exists.");
  let next: Partial<Rule>;
  if (change.action === "approve") {
    if (current.status !== "suggested") throw new CroError("bad_request", "Only suggested rules can be approved.");
    await checkTarget(change.scope, change.target);
    await checkLimit(change.scope, change.target);
    next = { status: "active", scope: change.scope, target: change.target };
  } else if (change.action === "reject") {
    if (current.status !== "suggested") throw new CroError("bad_request", "Only suggested rules can be rejected.");
    next = { status: "rejected" };
  } else if (change.action === "on") {
    if (current.status !== "off") throw new CroError("bad_request", "That rule is not switched off.");
    await checkLimit(current.scope, current.target, id);
    next = { status: "active" };
  } else {
    if (current.status !== "active") throw new CroError("bad_request", "That rule is not active.");
    next = { status: "off" };
  }
  if (croMock()) {
    Object.assign(MOCK.rules.find((r) => r.id === id)!, next);
    return { ...current, ...next };
  }
  const scope = next.scope ?? current.scope;
  const target = next.target === undefined ? current.target : next.target;
  const [forAgent, forTeam] = cols(scope, target);
  const rows = await q<Rule>(
    `update cro.agent_rules set status = $2, scope = $3, for_agent = $4, for_team = $5, status_changed_at = now(), status_changed_by = 'panel'
      where id = $1 returning ${RULE_COLS}`,
    [id, next.status, scope, forAgent, forTeam],
  );
  return rows[0];
}

export async function deleteRule(id: number): Promise<void> {
  if (croMock()) {
    const i = MOCK.rules.findIndex((r) => r.id === id);
    if (i < 0) throw new CroError("not_found", "That rule no longer exists.");
    MOCK.rules.splice(i, 1);
    return;
  }
  const rows = await q(`delete from cro.agent_rules where id = $1 returning id`, [id]);
  if (!rows.length) throw new CroError("not_found", "That rule no longer exists.");
}

/* ------------------------------------------------------------------ learning */

/** Share of checked findings the CRO disputed, per manager, per week (last 8 weeks). */
export async function learning(): Promise<Learning> {
  if (croMock()) return MOCK.learning;
  const list = await agents();
  const managers = list.filter((a) => a.reports_to);
  const rows = await q<{ agent: string; week: string; checked: number; disputed: number }>(
    `select agent, date_trunc('week', verified_at)::date::text as week,
            count(*)::int as checked, count(*) filter (where verification = 'disputed')::int as disputed
       from cro.findings
      where verification in ('confirmed', 'disputed') and verified_at >= now() - interval '8 weeks'
      group by 1, 2 order by 2`,
  );
  const weeks = [...new Set(rows.map((r) => r.week))].sort();
  return {
    weeks,
    managers: managers.map((m) => ({
      key: m.key,
      name: m.name,
      points: weeks.map((w) => {
        const r = rows.find((x) => x.agent === m.key && x.week === w);
        return r ? { checked: r.checked, disputed: r.disputed } : null;
      }),
    })),
  };
}

/* ------------------------------------------------------------------ mock store (CRO_MOCK=1 only) */

const MOCK_CONTENT = {
  headline: "Catawba let too many calls ring out, and lost leads on the same days. Mount Holly had its strongest web week this month.",
  findings_count: 14,
  sites: [
    { name: "Catawba", status: "needs_attention", note: "2 issues" },
    { name: "Mount Holly", status: "strong", note: "2 wins" },
    { name: "Hamshire", status: "not_measured" },
    { name: "Rock Hill", status: "not_measured", note: "Pre-opening" },
  ],
  outliers: [
    { site: "Catawba", manager: "communications", metric: "Missed calls a day", value: "11", normal: "4", direction: "worse", detail: "4 of 7 days, mostly 9–11 AM" },
    { site: "Mount Holly", manager: "analytics", metric: "Website visits on Saturday", value: "96", normal: "45", direction: "better", detail: "Mostly Google search" },
  ],
  actions: [{ text: "Check who covers the Catawba phones on weekday mornings.", owner: "Jovi" }],
  data_health: [
    { text: "Hamshire: no data this week.", ok: false },
    { text: "All three agents reported every day.", ok: true },
  ],
};

const MOCK = {
  agents: [
    { key: "cro", name: "CRO", reports_to: null },
    { key: "communications", name: "Communication", reports_to: "cro" },
    { key: "marketing", name: "Analytics", reports_to: "cro" },
    { key: "revops", name: "RevOps", reports_to: "cro" },
  ] as AgentRow[],
  readouts: [
    { week_end: "2026-12-05", week_start: "2026-11-29", subject: "Weekly readout · Nov 29 – Dec 5 · Catawba missed calls", sent_at: "2026-12-06T14:00:00Z", content: MOCK_CONTENT },
    { week_end: "2026-11-28", week_start: "2026-11-22", subject: "Weekly readout · Nov 22–28", sent_at: "2026-11-29T14:00:00Z", content: { ...MOCK_CONTENT, outliers: [] } },
  ] as Omit<Readout, "feedback">[],
  feedback: [
    { id: 1, week_end: "2026-11-28", author: "Pat", raw_text: "Hamshire section was empty. Say data missing, not nothing unusual.", submitted_at: "2026-11-30T15:00:00Z" },
  ] as (Readout["feedback"][number] & { week_end: string })[],
  rules: [
    { id: 1, scope: "agent", target: "communications", rule_text: "Never count spam or blocked calls as missed calls.", source: "feedback", status: "active", created_at: "2026-12-01T10:00:00Z", created_by: "cro" },
    { id: 2, scope: "company", target: null, rule_text: "If a site has no data, write 'Data missing', never 'nothing unusual'.", source: "manual", status: "active", created_at: "2026-12-01T10:05:00Z", created_by: "panel" },
    { id: 3, scope: "agent", target: "revops", rule_text: "Compare with the same weekday over the last 4 weeks; say 'no baseline' when fewer than 3 exist.", source: "suggested", status: "suggested", created_at: "2026-12-06T09:00:00Z", created_by: "cro" },
    { id: 4, scope: "agent", target: "cro", rule_text: "Only link two numbers when the data proves it.", source: "feedback", status: "off", created_at: "2026-11-30T16:00:00Z", created_by: "cro" },
  ] as Rule[],
  learning: {
    weeks: ["2026-10-19", "2026-10-26", "2026-11-02", "2026-11-09", "2026-11-16", "2026-11-23", "2026-11-30"],
    managers: [
      { key: "communications", name: "Communication", points: [[9, 4], [10, 4], [8, 3], [9, 2], [10, 2], [9, 1], [10, 1]].map(([c, d]) => ({ checked: c, disputed: d })) },
      { key: "marketing", name: "Analytics", points: [[6, 2], [7, 2], [6, 2], [7, 1], [6, 1], [7, 1], [6, 0]].map(([c, d]) => ({ checked: c, disputed: d })) },
      { key: "revops", name: "RevOps", points: [null, null, [5, 2], [6, 2], [6, 1], [5, 1], [6, 1]].map((p) => (p ? { checked: p[0], disputed: p[1] } : null)) },
    ],
  } as Learning,
};

// Analytics tab data: findings, outliers, call quality and per-agent results from Supabase (schema cro).
// Server-side only, as panel_app. Example data only with CRO_MOCK=1.
import { CroError, croMock, q } from "./cro";
import {
  RANGE_DAYS,
  type EvaluationRow,
  type FindingDetail,
  type FindingRow,
  type Overview,
  type Page,
  type Range,
} from "./analytics-types";

export const isRange = (v: unknown): v is Range => v === "7d" || v === "28d" || v === "84d";
const SITE_RE = /^[A-Za-z0-9_-]{1,64}$/;
const cleanSite = (s: string | null) => (s && SITE_RE.test(s) ? s : null);
const round1 = (n: number) => Math.round(n * 10) / 10;
const avg = (xs: number[]) => (xs.length ? round1(xs.reduce((a, b) => a + b, 0) / xs.length) : null);

/* ------------------------------------------------------------------ SQL pieces */

const EVAL_COLS = `e.id, e.occurred_at::text, s.name as site, e.subject_type as type, e.score::float8 as score, e.reason, e.tags`;

const FINDING_COLS = `
  f.id, coalesce(f.period_end, f.created_at::date)::text as date, s.name as site, f.location_id, f.agent,
  coalesce(a.name, f.agent) as agent_name, f.metric, f.value::float8 as value, f.baseline::float8 as baseline,
  f.status, f.summary, f.verification`;
const FINDING_FROM = `from cro.findings f left join cro.sites s on s.location_id = f.location_id left join cro.agents a on a.key = f.agent`;
const IN_RANGE = `coalesce(f.period_end, f.created_at::date) > current_date - $1::int`;

type AgentRow = { key: string; name: string; reports_to: string | null };

async function historyFor(pairs: { location_id: string | null; metric: string | null }[]) {
  const keys = [...new Set(pairs.filter((p) => p.location_id && p.metric).map((p) => `${p.location_id}|${p.metric}`))];
  if (!keys.length) return new Map<string, { date: string; value: number }[]>();
  const rows = await q<{ k: string; date: string; value: number }>(
    `select f.location_id || '|' || f.metric as k, coalesce(f.period_end, f.created_at::date)::text as date, f.value::float8 as value
       from cro.findings f
      where f.value is not null and f.location_id || '|' || f.metric = any($1::text[])
        and coalesce(f.period_end, f.created_at::date) > current_date - 60
      order by 2`,
    [keys],
  );
  const out = new Map<string, { date: string; value: number }[]>();
  for (const r of rows) out.set(r.k, [...(out.get(r.k) ?? []), { date: r.date, value: r.value }]);
  return out;
}

/* ------------------------------------------------------------------ overview */

export async function overview(range: Range, siteParam: string | null): Promise<Overview> {
  if (croMock()) return mockOverview(range, cleanSite(siteParam));
  const days = RANGE_DAYS[range];
  const site = cleanSite(siteParam);
  const sites = await q<{ location_id: string; name: string }>(`select location_id, name from cro.sites order by name`);
  const agents = await q<AgentRow>(`select key, name, reports_to from cro.agents where active`);
  const managers = agents.filter((a) => a.reports_to);

  const findings = await q<FindingRow & { manager_ack: string | null }>(
    `select ${FINDING_COLS}, f.manager_ack ${FINDING_FROM}
      where ${IN_RANGE} and ($2::text is null or f.location_id = $2)
      order by date desc, f.id desc`,
    [days, site],
  );
  const evals = await q<{ location_id: string | null; score: number; tags: string[]; prev: boolean }>(
    `select location_id, score::float8 as score, tags, occurred_at <= now() - make_interval(days => $1::int) as prev
       from cro.evaluations
      where occurred_at > now() - make_interval(days => $1::int * 2) and ($2::text is null or location_id = $2)`,
    [days, site],
  );
  const weekly = await q<{ week: string; site: string; score: number }>(
    `select date_trunc('week', e.occurred_at)::date::text as week, coalesce(s.name, 'All sites') as site, round(avg(e.score), 1)::float8 as score
       from cro.evaluations e left join cro.sites s on s.location_id = e.location_id
      where e.occurred_at > now() - make_interval(days => $1::int) and ($2::text is null or e.location_id = $2)
      group by 1, 2 order by 1`,
    [Math.max(days, 28), site],
  );
  const lowest = await q<EvaluationRow>(
    `select ${EVAL_COLS}
       from cro.evaluations e left join cro.sites s on s.location_id = e.location_id
      where e.occurred_at > now() - make_interval(days => $1::int) and ($2::text is null or e.location_id = $2)
      order by e.score, e.occurred_at desc limit 5`,
    [days, site],
  );
  const weeklyDisputes = await q<{ agent: string; week: string; checked: number; disputed: number }>(
    `select agent, date_trunc('week', verified_at)::date::text as week, count(*)::int as checked,
            count(*) filter (where verification = 'disputed')::int as disputed
       from cro.findings
      where verification in ('confirmed', 'disputed') and verified_at > now() - make_interval(days => greatest($1::int, 56))
      group by 1, 2 order by 2`,
    [days],
  );

  // A "check" is one manager's daily review of one site. Each daily review is logged as a daily_summary finding.
  const rate = await q<{ cur: boolean; reviews: number; outliers: number }>(
    `select coalesce(f.period_end, f.created_at::date) > current_date - $1::int as cur,
            count(*) filter (where f.metric = 'daily_summary')::int as reviews,
            count(*) filter (where f.status in ('behind', 'ahead') and f.verification = 'confirmed'
                               and ($2::text is null or f.location_id = $2))::int as outliers
       from cro.findings f
      where coalesce(f.period_end, f.created_at::date) > current_date - $1::int * 2
      group by 1`,
    [days, site],
  );

  const outlierRows = findings.filter((f) => (f.status === "behind" || f.status === "ahead") && f.verification !== "disputed");
  const hist = await historyFor(outlierRows);
  return build(range, sites, managers, findings, evals, weekly, lowest, weeklyDisputes, outlierRows, hist, site, toRate(rate));
}

type RateIn = { reviews: number; outliers: number; reviewsPrev: number; outliersPrev: number };
const toRate = (rows: { cur: boolean; reviews: number; outliers: number }[]): RateIn => {
  const c = rows.find((r) => r.cur);
  const p = rows.find((r) => !r.cur);
  return { reviews: c?.reviews ?? 0, outliers: c?.outliers ?? 0, reviewsPrev: p?.reviews ?? 0, outliersPrev: p?.outliers ?? 0 };
};

function build(
  range: Range,
  sites: { location_id: string; name: string }[],
  managers: AgentRow[],
  findings: (FindingRow & { manager_ack: string | null })[],
  evals: { location_id: string | null; score: number; tags: string[]; prev: boolean }[],
  weekly: { week: string; site: string; score: number }[],
  lowest: EvaluationRow[],
  weeklyDisputes: { agent: string; week: string; checked: number; disputed: number }[],
  outlierRows: FindingRow[],
  hist: Map<string, { date: string; value: number }[]>,
  site: string | null,
  rate: RateIn,
): Overview {
  const confirmedOut = findings.filter((f) => f.verification === "confirmed");
  const now = evals.filter((e) => !e.prev);
  const shownSites = site ? sites.filter((s) => s.location_id === site) : sites;
  const managerKeys = new Set(managers.map((m) => m.key));
  const checked = findings.filter((f) => managerKeys.has(f.agent) && f.verification !== "unverified");
  const tagCount = new Map<string, number>();
  for (const e of now) for (const t of e.tags ?? []) tagCount.set(t, (tagCount.get(t) ?? 0) + 1);
  const weeks = [...new Set(weeklyDisputes.map((w) => w.week))].sort();
  const order = { behind: 0, ahead: 1 } as Record<string, number>;
  const checks = rate.reviews * shownSites.length;
  const checksPrev = rate.reviewsPrev * shownSites.length;
  const pct = (n: number, d: number) => (d ? round1((n / d) * 100) : null);
  const gaps = confirmedOut
    .filter((f) => (f.status === "behind" || f.status === "ahead") && f.value != null && f.baseline)
    .map((f) => (Math.abs(f.value! - f.baseline!) / Math.abs(f.baseline!)) * 100);

  return {
    range,
    sites,
    summary: {
      worse: confirmedOut.filter((f) => f.status === "behind").length,
      better: confirmedOut.filter((f) => f.status === "ahead").length,
      checks,
      outlierRate: pct(rate.outliers, checks),
      outlierRatePrev: pct(rate.outliersPrev, checksPrev),
      gapPct: gaps.length ? Math.round(gaps.reduce((a, b) => a + b, 0) / gaps.length) : null,
      score: avg(now.map((e) => e.score)),
      scorePrev: avg(evals.filter((e) => e.prev).map((e) => e.score)),
      scored: now.length,
      confirmed: checked.filter((f) => f.verification === "confirmed").length,
      checked: checked.length,
      measured: shownSites.filter((s) => !findings.some((f) => f.location_id === s.location_id && f.status === "not_measured")).length,
      totalSites: shownSites.length,
    },
    siteCards: shownSites.map((s) => {
      const mine = findings.filter((f) => f.location_id === s.location_id);
      return {
        location_id: s.location_id,
        name: s.name,
        worse: mine.filter((f) => f.status === "behind" && f.verification === "confirmed").length,
        better: mine.filter((f) => f.status === "ahead" && f.verification === "confirmed").length,
        score: avg(now.filter((e) => e.location_id === s.location_id).map((e) => e.score)),
        gaps: mine.filter((f) => f.status === "not_measured").length,
      };
    }),
    outliers: outlierRows
      .map((f) => ({ ...f, history: hist.get(`${f.location_id}|${f.metric}`) ?? [] }))
      .sort((a, b) => (order[a.status!] ?? 2) - (order[b.status!] ?? 2) || b.date.localeCompare(a.date)),
    calls: {
      weekly,
      bands: {
        good: now.filter((e) => e.score >= 8).length,
        ok: now.filter((e) => e.score >= 5 && e.score < 8).length,
        poor: now.filter((e) => e.score < 5).length,
      },
      tags: [...tagCount].map(([tag, count]) => ({ tag, count })).sort((a, b) => b.count - a.count).slice(0, 5),
      lowest,
    },
    agents: managers.map((m) => {
      const mine = findings.filter((f) => f.agent === m.key);
      const disputed = mine.filter((f) => f.verification === "disputed");
      return {
        key: m.key,
        name: m.name,
        logged: mine.length,
        confirmed: mine.filter((f) => f.verification === "confirmed").length,
        disputed: disputed.length,
        answered: disputed.filter((f) => f.manager_ack).length,
        weekly: weeks.map((w) => {
          const r = weeklyDisputes.find((x) => x.agent === m.key && x.week === w);
          return r && r.checked ? Math.round((r.disputed / r.checked) * 100) : null;
        }),
      };
    }),
  };
}

/* ------------------------------------------------------------------ lists + detail */

export type FindingFilter = { range: Range; site: string | null; agent?: string; status?: string; verification?: string; search?: string; page: number };

export async function listFindings(f: FindingFilter): Promise<Page<FindingRow>> {
  const pageSize = 50;
  if (croMock()) {
    let rows = MOCK().findings.filter((x) => (!f.site || x.location_id === f.site) && (!f.agent || x.agent === f.agent));
    if (f.status) rows = rows.filter((x) => x.status === f.status);
    if (f.verification) rows = rows.filter((x) => x.verification === f.verification);
    if (f.search) rows = rows.filter((x) => x.summary.toLowerCase().includes(f.search!.toLowerCase()));
    return { rows: rows.slice((f.page - 1) * pageSize, f.page * pageSize), total: rows.length, page: f.page, pageSize };
  }
  const where = [IN_RANGE, `($2::text is null or f.location_id = $2)`, `($3::text is null or f.agent = $3)`, `($4::text is null or f.status = $4)`, `($5::text is null or f.verification = $5)`, `($6::text is null or f.summary ilike '%' || $6 || '%')`].join(" and ");
  const params = [RANGE_DAYS[f.range], cleanSite(f.site), f.agent || null, f.status || null, f.verification || null, f.search?.slice(0, 100) || null];
  const total = (await q<{ n: number }>(`select count(*)::int as n ${FINDING_FROM} where ${where}`, params))[0].n;
  const rows = await q<FindingRow>(
    `select ${FINDING_COLS} ${FINDING_FROM} where ${where} order by date desc, f.id desc limit ${pageSize} offset $7`,
    [...params, (f.page - 1) * pageSize],
  );
  return { rows, total, page: f.page, pageSize };
}

export async function findingDetail(id: number): Promise<FindingDetail> {
  if (croMock()) {
    const r = MOCK().findings.find((x) => x.id === id);
    if (!r) throw new CroError("not_found", "That finding no longer exists.");
    return { ...r, type: "finding", details: { source: "example data" }, verification_note: null, dispute_reason: null, manager_ack: null, history: mockHistory(r.value ?? 5) };
  }
  const rows = await q<Omit<FindingDetail, "history">>(
    `select ${FINDING_COLS}, f.type, f.details, f.verification_note, f.dispute_reason, f.manager_ack ${FINDING_FROM} where f.id = $1`,
    [id],
  );
  const r = rows[0];
  if (!r) throw new CroError("not_found", "That finding no longer exists.");
  const hist = await historyFor([r]);
  return { ...r, history: hist.get(`${r.location_id}|${r.metric}`) ?? [] };
}

export type EvalFilter = { range: Range; site: string | null; band?: string; tag?: string; type?: string; sort: "low" | "new"; page: number };

export async function listEvaluations(f: EvalFilter): Promise<Page<EvaluationRow>> {
  const pageSize = 50;
  const band = f.band === "good" ? [8, 11] : f.band === "ok" ? [5, 8] : f.band === "poor" ? [0, 5] : null;
  if (croMock()) {
    let rows = MOCK().evals.filter((e) => !f.site || e.location_id === f.site);
    if (band) rows = rows.filter((e) => e.score >= band[0] && e.score < band[1]);
    if (f.tag) rows = rows.filter((e) => e.tags.includes(f.tag!));
    if (f.type) rows = rows.filter((e) => e.type === f.type);
    rows = [...rows].sort((a, b) => (f.sort === "low" ? a.score - b.score : b.occurred_at.localeCompare(a.occurred_at)));
    return { rows: rows.slice((f.page - 1) * pageSize, f.page * pageSize), total: rows.length, page: f.page, pageSize };
  }
  const where = [
    `e.occurred_at > now() - make_interval(days => $1::int)`,
    `($2::text is null or e.location_id = $2)`,
    `($3::numeric is null or (e.score >= $3 and e.score < $4))`,
    `($5::text is null or $5 = any(e.tags))`,
    `($6::text is null or e.subject_type = $6)`,
  ].join(" and ");
  const params = [RANGE_DAYS[f.range], cleanSite(f.site), band?.[0] ?? null, band?.[1] ?? null, f.tag || null, f.type || null];
  const from = `from cro.evaluations e left join cro.sites s on s.location_id = e.location_id where ${where}`;
  const total = (await q<{ n: number }>(`select count(*)::int as n ${from}`, params))[0].n;
  const rows = await q<EvaluationRow>(
    `select ${EVAL_COLS} ${from}
      order by ${f.sort === "low" ? "e.score, e.occurred_at desc" : "e.occurred_at desc"} limit ${pageSize} offset $7`,
    [...params, (f.page - 1) * pageSize],
  );
  return { rows, total, page: f.page, pageSize };
}

/* ------------------------------------------------------------------ example data (CRO_MOCK=1 only) */

const SITES = [
  { location_id: "mh", name: "Mount Holly" },
  { location_id: "ca", name: "Catawba" },
  { location_id: "ha", name: "Hamshire" },
];
const MANAGERS: AgentRow[] = [
  { key: "communications", name: "Communication", reports_to: "cro" },
  { key: "marketing", name: "Analytics", reports_to: "cro" },
  { key: "revops", name: "RevOps", reports_to: "cro" },
];
const dayAgo = (n: number) => new Date(Date.now() - n * 86400000).toISOString().slice(0, 10);
const mockHistory = (last: number) =>
  Array.from({ length: 14 }, (_, i) => ({ date: dayAgo(14 - i), value: i === 13 ? last : Math.max(0, Math.round(last * 0.45 + ((i * 7) % 3))) }));

let mockCache: { findings: FindingRow[]; evals: (EvaluationRow & { location_id: string })[] } | null = null;
function MOCK() {
  if (mockCache) return mockCache;
  const name = (k: string) => MANAGERS.find((m) => m.key === k)!.name;
  const f = (id: number, d: number, loc: string, agent: string, metric: string, value: number | null, baseline: number | null, status: FindingRow["status"], verification: FindingRow["verification"], summary: string): FindingRow => ({
    id, date: dayAgo(d), site: SITES.find((s) => s.location_id === loc)?.name ?? null, location_id: loc, agent, agent_name: name(agent), metric, value, baseline, status, summary, verification,
  });
  const findings = [
    f(1, 1, "ca", "communications", "missed_calls", 11, 4, "behind", "confirmed", "Catawba missed 11 inbound calls vs a normal 4 (same weekday, last 4 weeks)."),
    f(2, 2, "ca", "revops", "leads", 1, 3.5, "behind", "confirmed", "Catawba had 1 new lead vs a normal 3.5 on Thursdays."),
    f(3, 1, "mh", "marketing", "website_visits", 96, 45, "ahead", "confirmed", "Mount Holly had 96 website visits vs a normal 45, mostly Google search."),
    f(4, 3, "mh", "revops", "move_ins", 5, 2, "ahead", "unverified", "Mount Holly had 5 move-ins vs a normal 2."),
    f(5, 1, "ha", "revops", "daily_summary", null, null, "not_measured", "confirmed", "Hamshire: no StorEdge data for yesterday. Not measured."),
    f(6, 4, "ca", "communications", "callback_minutes", 95, 30, "behind", "disputed", "Catawba callbacks took 95 minutes vs a normal 30."),
    f(7, 1, "mh", "communications", "daily_summary", null, null, "on_track", "confirmed", "Mount Holly calls normal: 18 inbound, 2 missed, average score 7.9."),
    f(8, 2, "ca", "marketing", "daily_summary", null, null, "on_track", "confirmed", "Catawba web traffic normal: 41 visits, 3 rent clicks."),
  ];
  const reasons = [
    "Answered fast and booked a tour, but did not confirm the unit size.",
    "Caller asked about a 10x10; no availability offered and no follow-up.",
    "Gave the gate code without checking ID.",
    "Friendly, clear price, sent a reservation link.",
    "Text left unanswered for 3 hours; lead went to a competitor.",
  ];
  const tagSets = [["sales", "resolved"], ["sales", "lost_availability", "follow_up"], ["auto_fail", "af_no_id_check"], ["sales", "resolved"], ["unresolved", "lost_timing"]];
  const scores = [7.5, 4, 1, 9, 3];
  const evals = Array.from({ length: 60 }, (_, i) => {
    const k = i % 5;
    const loc = SITES[i % 3].location_id;
    return {
      id: i + 1,
      occurred_at: new Date(Date.now() - (i % 20) * 86400000 - i * 3600000).toISOString(),
      site: SITES[i % 3].name,
      location_id: loc,
      type: i % 4 === 0 ? "message_day" : "call",
      score: Math.min(10, scores[k] + ((i * 3) % 4) * 0.5),
      reason: reasons[k],
      tags: tagSets[k],
    };
  });
  mockCache = { findings, evals };
  return mockCache;
}

function mockOverview(range: Range, site: string | null): Overview {
  const m = MOCK();
  const days = RANGE_DAYS[range];
  const findings = m.findings.filter((x) => x.date > dayAgo(days) && (!site || x.location_id === site)).map((x) => ({ ...x, manager_ack: x.id === 6 ? "Understood: use the 4 same weekdays." : null }));
  const evalsIn = m.evals.filter((e) => !site || e.location_id === site);
  const cut = Date.now() - days * 86400000;
  const evals = evalsIn.map((e) => ({ location_id: e.location_id, score: e.score, tags: e.tags, prev: new Date(e.occurred_at).getTime() <= cut }));
  const weeks = Array.from({ length: 6 }, (_, i) => dayAgo(7 * (5 - i)));
  const weekly = weeks.flatMap((w, i) => (site ? SITES.filter((s) => s.location_id === site) : SITES).map((s, j) => ({ week: w, site: s.name, score: round1(5.5 + j * 0.8 + i * 0.25) })));
  const lowest = [...evalsIn].sort((a, b) => a.score - b.score).slice(0, 5);
  const weeklyDisputes = weeks.flatMap((w, i) => MANAGERS.map((mg, j) => ({ agent: mg.key, week: w, checked: 8, disputed: Math.max(0, 4 - i + (j % 2)) })));
  const outlierRows = findings.filter((f) => (f.status === "behind" || f.status === "ahead") && f.verification !== "disputed");
  const hist = new Map(outlierRows.map((f) => [`${f.location_id}|${f.metric}`, mockHistory(f.value ?? 5)]));
  const reviews = Math.round(days * 1.5);
  const outl = findings.filter((f) => (f.status === "behind" || f.status === "ahead") && f.verification === "confirmed").length;
  const rate = { reviews, outliers: outl, reviewsPrev: reviews, outliersPrev: outl + 1 };
  return build(range, SITES, MANAGERS, findings, evals, weekly, lowest, weeklyDisputes, outlierRows, hist, site, rate);
}

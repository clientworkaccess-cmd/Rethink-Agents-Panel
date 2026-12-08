// Shapes for the Analytics tab (findings, outliers, call quality, agents). Shared by the API and the screen.

export type Range = "7d" | "28d" | "84d";
export const RANGE_DAYS: Record<Range, number> = { "7d": 7, "28d": 28, "84d": 84 };
export const RANGE_LABEL: Record<Range, string> = { "7d": "Last 7 days", "28d": "Last 4 weeks", "84d": "Last 12 weeks" };

export type FindingRow = {
  id: number;
  date: string; // period_end or created date
  site: string | null;
  location_id: string | null;
  agent: string;
  agent_name: string;
  metric: string | null;
  value: number | null;
  baseline: number | null;
  status: "on_track" | "behind" | "ahead" | "not_measured" | null;
  summary: string;
  verification: "unverified" | "confirmed" | "disputed";
};

export type FindingDetail = FindingRow & {
  type: string;
  details: Record<string, unknown>;
  verification_note: string | null;
  dispute_reason: string | null;
  manager_ack: string | null;
  history: { date: string; value: number }[]; // same site + metric, for the small line
};

export type Overview = {
  range: Range;
  sites: { location_id: string; name: string }[];
  summary: {
    worse: number;
    better: number;
    checks: number; // site checks made: each manager's daily review × the sites it covers
    outlierRate: number | null; // confirmed outliers ÷ checks, in %
    outlierRatePrev: number | null; // same, for the same-length period before
    gapPct: number | null; // average distance of those outliers from normal, in %
    score: number | null; // average call score in the range
    scorePrev: number | null; // same-length period before
    scored: number;
    confirmed: number;
    checked: number;
    measured: number; // sites with no "not measured" finding in the range
    totalSites: number;
  };
  siteCards: { location_id: string; name: string; worse: number; better: number; score: number | null; gaps: number }[];
  outliers: (FindingRow & { history: { date: string; value: number }[] })[];
  calls: {
    weekly: { week: string; site: string; score: number }[];
    bands: { good: number; ok: number; poor: number };
    tags: { tag: string; count: number }[];
    lowest: EvaluationRow[];
  };
  agents: { key: string; name: string; logged: number; confirmed: number; disputed: number; answered: number; weekly: (number | null)[] }[];
};

export type EvaluationRow = {
  id: number;
  occurred_at: string;
  site: string | null;
  type: string; // call, message_day, email_day
  score: number;
  reason: string;
  tags: string[];
};

export type Page<T> = { rows: T[]; total: number; page: number; pageSize: number };

/** Plain words for the agents' issue tags. */
const TAG_LABEL: Record<string, string> = {
  auto_fail: "Auto-fail",
  af_no_id_check: "Auto-fail: no ID check",
  af_no_next_step: "Auto-fail: no next step",
  af_wrong_price: "Auto-fail: wrong price",
  af_rude: "Auto-fail: rude",
  lost_availability: "Lost: no unit available",
  lost_timing: "Lost: timing",
  lost_price: "Lost: price",
  follow_up: "Needs follow-up",
  unresolved: "Unresolved",
  resolved: "Resolved",
  low_confidence: "Low confidence score",
  sales: "Sales",
  support: "Support",
};
export const tagLabel = (t: string) => TAG_LABEL[t] ?? t.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase());

const TYPE_LABEL: Record<string, string> = { call: "Call", message_day: "Texts", email_day: "Emails", sms_thread: "Texts" };
export const typeLabel = (t: string) => TYPE_LABEL[t] ?? tagLabel(t);

export const metricLabel = (m: string | null) =>
  !m ? "General" : m === "daily_summary" ? "Daily summary" : m.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase());

// Shapes shared by the cro API routes and the Feedback / Rules / learning screens.

export type SiteStatus = "needs_attention" | "strong" | "on_track" | "not_measured";

/** The readout as the CRO sent it (same fields as the email tool). */
export type ReadoutContent = {
  headline: string;
  findings_count: number;
  sites: { name: string; status: SiteStatus; note?: string }[];
  outliers: {
    site: string;
    manager: string;
    metric: string;
    value: string;
    normal: string;
    direction: "worse" | "better";
    detail?: string;
    linked?: string;
  }[];
  actions: { text: string; owner: string }[];
  data_health: { text: string; ok: boolean }[];
};

export type ReadoutSummary = { week_end: string; week_start: string; subject: string; sent_at: string; feedback_count: number };

export type Readout = {
  week_end: string;
  week_start: string;
  subject: string;
  sent_at: string;
  content: ReadoutContent;
  feedback: { id: number; author: string; raw_text: string; submitted_at: string }[];
};

export type RuleScope = "agent" | "team" | "company";
export type Rule = {
  id: number;
  scope: RuleScope;
  target: string | null;
  rule_text: string;
  source: "feedback" | "suggested" | "manual";
  status: "suggested" | "active" | "off" | "rejected";
  created_at: string;
  created_by: string;
};
export type RuleTarget = { scope: RuleScope; key: string | null; label: string };

export type Learning = {
  weeks: string[];
  managers: { key: string; name: string; points: ({ checked: number; disputed: number } | null)[] }[];
};

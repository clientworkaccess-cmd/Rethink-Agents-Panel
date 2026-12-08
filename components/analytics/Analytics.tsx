"use client";
// Analytics tab: what the agents found and how customers are handled. Summary first, then one section at a time.
// Only agent output is shown (findings, outliers, call scores, agent results), never raw source data.
import { useCallback, useEffect, useState } from "react";
import { ApiFailure, api } from "@/lib/client";
import {
  RANGE_LABEL,
  metricLabel,
  tagLabel,
  typeLabel,
  type EvaluationRow,
  type FindingDetail,
  type FindingRow,
  type Overview,
  type Page,
  type Range,
} from "@/lib/analytics-types";
import { Badge, Button, Card, EmptyState, Icon, IconButton, Loading, PageHeader, SectionLabel, Segmented, Select, cx, type Tone } from "../ui";
import { BandBar, MiniLine, WeeklyLines } from "./charts";
import { fmtDay } from "@/lib/time";

type View = "sites" | "outliers" | "calls" | "agents" | "findings" | "allcalls";
const VIEWS: { value: View; label: string }[] = [
  { value: "sites", label: "Sites" },
  { value: "outliers", label: "Outliers" },
  { value: "calls", label: "Call quality" },
  { value: "agents", label: "Agents" },
];
const errText = (e: unknown) => (e instanceof ApiFailure ? e.message : "Something went wrong.");
const fmt = (n: number | null) => (n == null ? "–" : Number.isInteger(n) ? String(n) : n.toFixed(1));
const day = fmtDay;
// Call reasons start with "KIND | rubric codes | outcome | text"; show only the text.
const plainReason = (r: string) => {
  const parts = r.split(" | ");
  return parts.length >= 4 ? parts.slice(3).join(" | ") : r;
};

const STATUS: Record<string, { label: string; tone: Tone }> = {
  behind: { label: "Worse", tone: "error" },
  ahead: { label: "Better", tone: "done" },
  on_track: { label: "Normal", tone: "idle" },
  not_measured: { label: "No data", tone: "paused" },
};
const CHECK: Record<string, { label: string; tone: Tone }> = {
  confirmed: { label: "Confirmed", tone: "working" },
  disputed: { label: "Disputed", tone: "error" },
  unverified: { label: "Not checked yet", tone: "waiting" },
};
const tone = (s: string | null) => (s === "behind" ? "var(--status-error)" : s === "ahead" ? "var(--status-done)" : "var(--chart-1)");
const qs = (o: Record<string, string | number | null | undefined>) =>
  new URLSearchParams(Object.entries(o).filter(([, v]) => v !== null && v !== undefined && v !== "") as [string, string][]).toString();

/* ------------------------------------------------------------------ summary strip */

function Stat({ label, value, sub, hint, onClick }: { label: string; value: React.ReactNode; sub?: React.ReactNode; hint: string; onClick: () => void }) {
  return (
    <button type="button" title={hint} onClick={onClick} className="text-left">
      <Card interactive className="flex h-full flex-col gap-1 p-4">
        <SectionLabel>{label}</SectionLabel>
        <span className="text-2xl text-foreground">{value}</span>
        {sub && <span className="text-xs">{sub}</span>}
      </Card>
    </button>
  );
}

function Summary({ o, go }: { o: Overview; go: (v: View) => void }) {
  const s = o.summary;
  const diff = s.score != null && s.scorePrev != null ? Math.round((s.score - s.scorePrev) * 10) / 10 : null;
  const rateDiff = s.outlierRate != null && s.outlierRatePrev != null ? Math.round((s.outlierRate - s.outlierRatePrev) * 10) / 10 : null;
  return (
    <section aria-label="Summary" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      <Stat
        label="Outliers"
        value={s.outlierRate == null ? "No checks yet" : `${fmt(s.outlierRate)}%`}
        sub={
          s.outlierRate == null ? undefined : (
            <>
              {s.worse + s.better} of {s.checks} site checks · {s.worse} worse, {s.better} better
              {rateDiff != null && <> · {rateDiff >= 0 ? "+" : ""}{rateDiff} pts vs the period before</>}
            </>
          )
        }
        hint="Share of site checks where a number was clearly outside its normal range, confirmed by the CRO. A site check is one manager's daily review of one site."
        onClick={() => go("outliers")}
      />
      <Stat
        label="Call score"
        value={s.score == null ? "No calls scored" : <>{fmt(s.score)} <span className="text-sm text-muted-foreground">/ 10</span></>}
        sub={s.score == null ? undefined : diff == null ? `${s.scored} conversations` : `${diff >= 0 ? "+" : ""}${diff} vs the period before · ${s.scored} conversations`}
        hint="Average score (0–10) the Communication agent gave each call and text conversation."
        onClick={() => go("calls")}
      />
      <Stat
        label="Agent accuracy"
        value={s.checked ? `${Math.round((s.confirmed / s.checked) * 100)}%` : "Nothing checked"}
        sub={s.checked ? `${s.confirmed} of ${s.checked} findings confirmed` : undefined}
        hint="Share of the managers' findings the CRO checked and confirmed as correct."
        onClick={() => go("agents")}
      />
      <Stat
        label="Data coverage"
        value={`${s.measured} of ${s.totalSites} sites`}
        sub={s.measured < s.totalSites ? "Some data missing" : "All data in"}
        hint="Sites with no 'not measured' report in this period."
        onClick={() => go("sites")}
      />
    </section>
  );
}

/* ------------------------------------------------------------------ sections */

function Sites({ o, pick }: { o: Overview; pick: (site: string) => void }) {
  if (!o.siteCards.length) return <p className="text-sm">No sites.</p>;
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {o.siteCards.map((s) => {
        const st = s.worse ? { label: "Needs attention", tone: "error" as Tone } : s.gaps ? { label: "Data missing", tone: "paused" as Tone } : s.better ? { label: "Strong", tone: "done" as Tone } : { label: "Normal", tone: "idle" as Tone };
        return (
          <button key={s.location_id} type="button" className="text-left" onClick={() => pick(s.location_id)} title={`Show only ${s.name}`}>
            <Card interactive className="flex flex-col gap-3 p-4">
              <div className="flex items-center justify-between gap-2">
                <span className="text-base font-semibold text-foreground">{s.name}</span>
                <Badge tone={st.tone}>{st.label}</Badge>
              </div>
              <dl className="grid grid-cols-3 gap-2 text-xs">
                <div>
                  <dt>Worse</dt>
                  <dd className="font-mono text-lg tabular-nums text-foreground">{s.worse}</dd>
                </div>
                <div>
                  <dt>Better</dt>
                  <dd className="font-mono text-lg tabular-nums text-foreground">{s.better}</dd>
                </div>
                <div>
                  <dt>Call score</dt>
                  <dd className="font-mono text-lg tabular-nums text-foreground">{fmt(s.score)}</dd>
                </div>
              </dl>
              {s.gaps > 0 && <span className="text-xs">{s.gaps} day{s.gaps > 1 ? "s" : ""} with no data</span>}
            </Card>
          </button>
        );
      })}
    </div>
  );
}

function FindingLine({ f, onOpen, history }: { f: FindingRow; onOpen: (id: number) => void; history?: { value: number }[] }) {
  const st = f.status ? STATUS[f.status] : null;
  return (
    <li>
      <button type="button" onClick={() => onOpen(f.id)} className="flex w-full items-center gap-4 px-3 py-3 text-left transition-colors duration-(--motion-duration-fast) hover:bg-muted-highlight">
        <div className="w-20 shrink-0">
          {f.value != null ? (
            <>
              <p className="font-mono text-lg tabular-nums text-foreground">{fmt(f.value)}</p>
              {f.baseline != null && <p className="text-xs">normally {fmt(f.baseline)}</p>}
            </>
          ) : (
            st && <Badge tone={st.tone}>{st.label}</Badge>
          )}
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-xs">
            {day(f.date)} · {f.site ?? "All sites"} · {f.agent_name}
          </p>
          <p className="truncate text-sm text-foreground">{f.value != null ? metricLabel(f.metric) : f.summary}</p>
        </div>
        {history && history.length > 1 && (
          <span className="hidden sm:block">
            <MiniLine values={history.map((h) => h.value)} baseline={f.baseline} tone={tone(f.status)} />
          </span>
        )}
        <div className="flex shrink-0 flex-col items-end gap-1">
          {f.value != null && st && <Badge tone={st.tone}>{st.label}</Badge>}
          {f.verification !== "confirmed" && <Badge tone={CHECK[f.verification].tone}>{CHECK[f.verification].label}</Badge>}
        </div>
      </button>
    </li>
  );
}

function Outliers({ o, open, more }: { o: Overview; open: (id: number) => void; more: () => void }) {
  const s = o.summary;
  return (
    <div className="flex flex-col gap-3">
      <p className="max-w-prose text-xs">
        Each day the manager agents compare every number for every site with its normal level: the average of the same weekday over the
        last 4 weeks. <span className="text-foreground">Worse</span> means a number moved the bad way (fewer leads, more missed calls),{" "}
        <span className="text-foreground">better</span> means it moved the good way. A change only counts when it is clearly beyond the
        usual ups and downs, and the CRO checks each one.
        {s.gapPct != null && <> In this period, confirmed outliers were {s.gapPct}% away from normal on average.</>}
      </p>
      {o.outliers.length === 0 ? (
        <Card className="p-4 text-sm text-foreground">No outliers in this period: every measured number stayed in its normal range.</Card>
      ) : (
        <Card className="overflow-hidden">
          <ul className="divide-y divide-border">
            {o.outliers.map((f) => (
              <FindingLine key={f.id} f={f} history={f.history} onOpen={open} />
            ))}
          </ul>
        </Card>
      )}
      <MoreLink onClick={more}>See all findings</MoreLink>
    </div>
  );
}

function MoreLink({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  return (
    <div>
      <Button variant="ghost" size="sm" onClick={onClick}>
        {children}
        <Icon name="chevronRight" />
      </Button>
    </div>
  );
}

function Calls({ o, more }: { o: Overview; more: (tag?: string) => void }) {
  const c = o.calls;
  const weeks = [...new Set(c.weekly.map((w) => w.week))].sort();
  const names = [...new Set(c.weekly.map((w) => w.site))];
  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-4 lg:grid-cols-5">
        <Card className="flex flex-col gap-3 p-4 lg:col-span-3">
          <SectionLabel>Average score by week</SectionLabel>
          {weeks.length ? (
            <WeeklyLines weeks={weeks} series={names.map((n) => ({ name: n, values: weeks.map((w) => c.weekly.find((x) => x.week === w && x.site === n)?.score ?? null) }))} />
          ) : (
            <p className="text-sm">No scores yet.</p>
          )}
        </Card>
        <Card className="flex flex-col gap-4 p-4 lg:col-span-2">
          <div className="flex flex-col gap-2">
            <SectionLabel>How calls scored</SectionLabel>
            <BandBar {...c.bands} />
          </div>
          <div className="flex flex-col gap-2">
            <SectionLabel>Most common issues</SectionLabel>
            {c.tags.length === 0 ? (
              <p className="text-sm">None in this period.</p>
            ) : (
              <ul className="flex flex-col gap-1">
                {c.tags.map((t) => (
                  <li key={t.tag}>
                    <button type="button" onClick={() => more(t.tag)} className="flex w-full items-center justify-between rounded-md px-1 py-0.5 text-sm text-foreground hover:bg-muted-highlight">
                      {tagLabel(t.tag)}
                      <span className="font-mono text-xs tabular-nums">{t.count}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </Card>
      </div>
      <div className="flex flex-col gap-2">
        <SectionLabel>Lowest scores</SectionLabel>
        {c.lowest.length === 0 ? <p className="text-sm">No scored conversations in this period.</p> : <EvalList rows={c.lowest} />}
      </div>
      <MoreLink onClick={() => more()}>See all scored calls</MoreLink>
    </div>
  );
}

function EvalList({ rows }: { rows: EvaluationRow[] }) {
  return (
    <Card className="overflow-hidden">
      <ul className="divide-y divide-border">
        {rows.map((e) => (
          <li key={e.id} className="flex items-start gap-4 px-3 py-3">
            <span className={cx("w-12 shrink-0 font-mono text-lg tabular-nums", e.score < 5 ? "text-status-error" : "text-foreground")}>{fmt(e.score)}</span>
            <div className="min-w-0 flex-1">
              <p className="text-xs">
                {day(e.occurred_at)} · {e.site ?? "Unknown site"} · {typeLabel(e.type)}
              </p>
              <p className="text-sm text-foreground">{plainReason(e.reason)}</p>
              {e.tags.length > 0 && (
                <div className="mt-1 flex flex-wrap gap-1">
                  {e.tags.map((t) => (
                    <Badge key={t}>{tagLabel(t)}</Badge>
                  ))}
                </div>
              )}
            </div>
          </li>
        ))}
      </ul>
    </Card>
  );
}

function Agents({ o, more }: { o: Overview; more: (agent: string) => void }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {o.agents.map((a) => {
        const checked = a.confirmed + a.disputed;
        const trend = a.weekly.filter((v): v is number => v != null);
        return (
          <button key={a.key} type="button" className="text-left" onClick={() => more(a.key)} title={`See ${a.name}'s findings`}>
            <Card interactive className="flex flex-col gap-3 p-4">
              <span className="text-base font-semibold text-foreground">{a.name}</span>
              <dl className="grid grid-cols-3 gap-2 text-xs">
                <div>
                  <dt>Findings</dt>
                  <dd className="font-mono text-lg tabular-nums text-foreground">{a.logged}</dd>
                </div>
                <div>
                  <dt>Confirmed</dt>
                  <dd className="font-mono text-lg tabular-nums text-foreground">{checked ? `${Math.round((a.confirmed / checked) * 100)}%` : "–"}</dd>
                </div>
                <div>
                  <dt>Disputes answered</dt>
                  <dd className="font-mono text-lg tabular-nums text-foreground">{a.disputed ? `${a.answered}/${a.disputed}` : "–"}</dd>
                </div>
              </dl>
              <div className="flex items-center justify-between gap-2 text-xs">
                <span>Mistakes by week (lower is better)</span>
                {trend.length > 1 ? <MiniLine values={trend} width={90} height={24} tone="var(--status-error)" /> : <span>–</span>}
              </div>
            </Card>
          </button>
        );
      })}
    </div>
  );
}

/* ------------------------------------------------------------------ full lists */

function Pager({ page, pageSize, total, onPage }: { page: number; pageSize: number; total: number; onPage: (p: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (pages < 2) return null;
  return (
    <div className="flex items-center justify-end gap-2 text-xs">
      <Button size="sm" disabled={page <= 1} onClick={() => onPage(page - 1)}>
        Previous
      </Button>
      <span className="font-mono tabular-nums">
        {page} / {pages}
      </span>
      <Button size="sm" disabled={page >= pages} onClick={() => onPage(page + 1)}>
        Next
      </Button>
    </div>
  );
}

function AllFindings({ base, agents, initialAgent, open }: { base: Record<string, string | null>; agents: { key: string; name: string }[]; initialAgent: string; open: (id: number) => void }) {
  const [agent, setAgent] = useState(initialAgent);
  const [status, setStatus] = useState("");
  const [check, setCheck] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [data, setData] = useState<Page<FindingRow> | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const key = qs({ ...base, agent, status, verification: check, q: search, page });
  useEffect(() => {
    let off = false;
    api<Page<FindingRow>>(`/api/analytics/findings?${key}`).then(
      (d) => !off && (setData(d), setErr(null)),
      (e) => !off && setErr(errText(e)),
    );
    return () => {
      off = true;
    };
  }, [key]);
  const reset = <T,>(set: (v: T) => void) => (v: T) => {
    set(v);
    setPage(1);
  };
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap gap-2">
        <Select label="Agent" value={agent} onChange={reset(setAgent)}>
          <option value="">All agents</option>
          {agents.map((a) => (
            <option key={a.key} value={a.key}>
              {a.name}
            </option>
          ))}
        </Select>
        <Select label="Result" value={status} onChange={reset(setStatus)}>
          <option value="">Any result</option>
          <option value="behind">Worse</option>
          <option value="ahead">Better</option>
          <option value="on_track">Normal</option>
          <option value="not_measured">No data</option>
        </Select>
        <Select label="CRO check" value={check} onChange={reset(setCheck)}>
          <option value="">Any check</option>
          <option value="confirmed">Confirmed</option>
          <option value="disputed">Disputed</option>
          <option value="unverified">Not checked yet</option>
        </Select>
        <input
          aria-label="Search findings"
          value={search}
          onChange={(e) => reset(setSearch)(e.target.value)}
          placeholder="Search"
          className="h-control min-w-0 flex-1 rounded-lg border border-control-border bg-background-alt px-3 text-sm text-foreground"
        />
      </div>
      {err ? (
        <EmptyState mood="error" title="Findings could not be loaded" text={err} compact />
      ) : !data ? (
        <Loading compact />
      ) : data.rows.length === 0 ? (
        <p className="text-sm">No findings match.</p>
      ) : (
        <>
          <p className="text-xs">{data.total} findings</p>
          <Card className="overflow-hidden">
            <ul className="divide-y divide-border">
              {data.rows.map((f) => (
                <FindingLine key={f.id} f={f} onOpen={open} />
              ))}
            </ul>
          </Card>
          <Pager {...data} onPage={setPage} />
        </>
      )}
    </div>
  );
}

function AllCalls({ base, initialTag, tags }: { base: Record<string, string | null>; initialTag: string; tags: string[] }) {
  const [band, setBand] = useState("");
  const [tag, setTag] = useState(initialTag);
  const [type, setType] = useState("");
  const [sort, setSort] = useState<"low" | "new">("low");
  const [page, setPage] = useState(1);
  const [data, setData] = useState<Page<EvaluationRow> | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const key = qs({ ...base, band, tag, type, sort, page });
  useEffect(() => {
    let off = false;
    api<Page<EvaluationRow>>(`/api/analytics/calls?${key}`).then(
      (d) => !off && (setData(d), setErr(null)),
      (e) => !off && setErr(errText(e)),
    );
    return () => {
      off = true;
    };
  }, [key]);
  const reset = <T,>(set: (v: T) => void) => (v: T) => {
    set(v);
    setPage(1);
  };
  const tagOptions = [...new Set([...tags, ...(initialTag ? [initialTag] : [])])];
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <Select label="Score" value={band} onChange={reset(setBand)}>
          <option value="">Any score</option>
          <option value="poor">Poor (0–4)</option>
          <option value="ok">OK (5–7)</option>
          <option value="good">Good (8–10)</option>
        </Select>
        <Select label="Issue" value={tag} onChange={reset(setTag)}>
          <option value="">Any issue</option>
          {tagOptions.map((t) => (
            <option key={t} value={t}>
              {tagLabel(t)}
            </option>
          ))}
        </Select>
        <Select label="Type" value={type} onChange={reset(setType)}>
          <option value="">Calls and texts</option>
          <option value="call">Calls</option>
          <option value="message_day">Texts</option>
          <option value="email_day">Emails</option>
        </Select>
        <Segmented
          label="Sort"
          compact
          value={sort}
          onChange={reset(setSort)}
          options={[
            { value: "low", label: "Lowest first" },
            { value: "new", label: "Newest first" },
          ]}
        />
      </div>
      {err ? (
        <EmptyState mood="error" title="Scores could not be loaded" text={err} compact />
      ) : !data ? (
        <Loading compact />
      ) : data.rows.length === 0 ? (
        <p className="text-sm">No scored conversations match.</p>
      ) : (
        <>
          <p className="text-xs">{data.total} scored conversations</p>
          <EvalList rows={data.rows} />
          <Pager {...data} onPage={setPage} />
        </>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ finding detail (side panel) */

const REASON: Record<string, string> = {
  wrong_number: "Wrong number",
  wrong_site_or_day: "Wrong site or day",
  wrong_baseline: "Wrong comparison",
  data_glitch: "Data glitch",
  holiday: "Holiday",
  not_unusual: "Not really unusual",
};

function Detail({ id, onClose }: { id: number; onClose: () => void }) {
  const [d, setD] = useState<FindingDetail | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    let off = false;
    api<FindingDetail>(`/api/analytics/findings/${id}`).then(
      (x) => !off && setD(x),
      (e) => !off && setErr(errText(e)),
    );
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", esc);
    return () => {
      off = true;
      window.removeEventListener("keydown", esc);
    };
  }, [id, onClose]);
  const source = d && typeof d.details?.source === "string" ? d.details.source : null;
  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-foreground/20" onClick={onClose}>
      <aside
        aria-label="Finding"
        onClick={(e) => e.stopPropagation()}
        className="scroll-quiet flex h-full w-full flex-col gap-5 overflow-y-auto border-l border-border bg-background p-5 sm:w-aside-wide"
      >
        <div className="flex items-center justify-between">
          <SectionLabel as="h2">Finding</SectionLabel>
          <IconButton label="Close" onClick={onClose}>
            <Icon name="close" />
          </IconButton>
        </div>
        {err ? (
          <p className="text-sm">{err}</p>
        ) : !d ? (
          <Loading compact />
        ) : (
          <>
            <div className="flex flex-col gap-2">
              <p className="text-xs">
                {day(d.date)} · {d.site ?? "All sites"} · {d.agent_name}
              </p>
              <p className="text-base text-foreground">{d.summary}</p>
              <div className="flex flex-wrap gap-1">
                {d.status && <Badge tone={STATUS[d.status].tone}>{STATUS[d.status].label}</Badge>}
                <Badge tone={CHECK[d.verification].tone}>{CHECK[d.verification].label}</Badge>
              </div>
            </div>
            {d.value != null && (
              <Card className="flex items-center justify-between gap-4 p-4">
                <div>
                  <p className="text-xs">{metricLabel(d.metric)}</p>
                  <p className="font-mono text-2xl tabular-nums text-foreground">{fmt(d.value)}</p>
                  {d.baseline != null && <p className="text-xs">normally {fmt(d.baseline)} (dashed line)</p>}
                </div>
                <MiniLine values={d.history.map((h) => h.value)} baseline={d.baseline} tone={tone(d.status)} width={160} height={48} />
              </Card>
            )}
            {(d.verification_note || d.dispute_reason || d.manager_ack) && (
              <div className="flex flex-col gap-2">
                <SectionLabel>CRO check</SectionLabel>
                {d.dispute_reason && <p className="text-sm text-foreground">{REASON[d.dispute_reason] ?? d.dispute_reason}</p>}
                {d.verification_note && <p className="text-sm text-foreground">{d.verification_note}</p>}
                {d.manager_ack && <p className="text-sm">Agent&apos;s answer: {d.manager_ack}</p>}
              </div>
            )}
            {source && <p className="text-xs">Source: {source}</p>}
          </>
        )}
      </aside>
    </div>
  );
}

/* ------------------------------------------------------------------ page */

export default function Analytics({ initial }: { initial: { range: Range; site: string | null; view: View } }) {
  const [range, setRange] = useState<Range>(initial.range);
  const [site, setSite] = useState<string | null>(initial.site);
  const [view, setView] = useState<View>(initial.view);
  const [o, setO] = useState<Overview | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [detail, setDetail] = useState<number | null>(null);
  const [listAgent, setListAgent] = useState("");
  const [listTag, setListTag] = useState("");

  const load = useCallback(async () => {
    setErr(null);
    try {
      setO(await api<Overview>(`/api/analytics?${qs({ range, site })}`));
    } catch (e) {
      setErr(errText(e));
    }
  }, [range, site]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch for the chosen filters
    load();
  }, [load]);
  useEffect(() => {
    window.history.replaceState(null, "", `?${qs({ range, site, view: view === "sites" ? null : view })}`);
  }, [range, site, view]);

  const base = { range, site };
  const closeDetail = useCallback(() => setDetail(null), []);
  const mainView: View = view === "findings" ? "outliers" : view === "allcalls" ? "calls" : view;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <PageHeader
        title="Analytics"
        meta="What the agents found, and how customers were handled."
        actions={
          <>
            <Select label="Site" value={site ?? ""} onChange={(v) => setSite(v || null)} className="hidden sm:block">
              <option value="">All sites</option>
              {o?.sites.map((s) => (
                <option key={s.location_id} value={s.location_id}>
                  {s.name}
                </option>
              ))}
            </Select>
            <Select label="Period" value={range} onChange={(v) => setRange(v as Range)}>
              {(Object.keys(RANGE_LABEL) as Range[]).map((r) => (
                <option key={r} value={r}>
                  {RANGE_LABEL[r]}
                </option>
              ))}
            </Select>
          </>
        }
      />
      <main className="scroll-quiet min-h-0 flex-1 overflow-y-auto px-4 py-6 sm:px-6">
        <div className="mx-auto flex max-w-page flex-col gap-6">
          {err && !o ? (
            <EmptyState mood="error" title="Analytics could not be loaded" text={err} onRetry={load} />
          ) : !o ? (
            <Loading />
          ) : (
            <>
              <Summary o={o} go={setView} />
              <div className="flex flex-wrap items-center gap-3">
                <Segmented label="Section" value={mainView} onChange={setView} options={VIEWS} />
                {site && (
                  <Button variant="ghost" size="sm" onClick={() => setSite(null)}>
                    {o.sites.find((s) => s.location_id === site)?.name ?? "Site"}
                    <Icon name="close" />
                  </Button>
                )}
              </div>
              {view === "sites" && <Sites o={o} pick={(s) => (setSite(s), setView("outliers"))} />}
              {view === "outliers" && <Outliers o={o} open={setDetail} more={() => (setListAgent(""), setView("findings"))} />}
              {view === "calls" && <Calls o={o} more={(t) => (setListTag(t ?? ""), setView("allcalls"))} />}
              {view === "agents" && <Agents o={o} more={(a) => (setListAgent(a), setView("findings"))} />}
              {view === "findings" && (
                <section className="flex flex-col gap-3" aria-label="All findings">
                  <SectionLabel as="h2">All findings</SectionLabel>
                  <AllFindings key={`${range}${site}${listAgent}`} base={base} agents={o.agents} initialAgent={listAgent} open={setDetail} />
                </section>
              )}
              {view === "allcalls" && (
                <section className="flex flex-col gap-3" aria-label="All scored calls">
                  <SectionLabel as="h2">All scored calls</SectionLabel>
                  <AllCalls key={`${range}${site}${listTag}`} base={base} initialTag={listTag} tags={o.calls.tags.map((t) => t.tag)} />
                </section>
              )}
            </>
          )}
        </div>
      </main>
      {detail != null && <Detail id={detail} onClose={closeDetail} />}
    </div>
  );
}

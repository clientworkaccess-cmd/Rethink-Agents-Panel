"use client";
// Feedback tab: the weekly readouts as emailed, and a simple form to give feedback on one.
// The email's "Give feedback" button opens this tab on its week (?week=YYYY-MM-DD).
import { useCallback, useEffect, useState } from "react";
import { ApiFailure, api } from "@/lib/client";
import type { Readout, ReadoutSummary } from "@/lib/cro-types";
import { fmtDate, fmtDay } from "@/lib/time";
import { Badge, Button, Card, EmptyState, InlineNotice, Loading, PageHeader, SectionLabel, Segmented, Select, cx, type Tone } from "../ui";

const errText = (e: unknown) => (e instanceof ApiFailure ? e.message : "Something went wrong.");
const day = fmtDay;
const weekText = (r: { week_start: string; week_end: string }) => `${day(r.week_start)} – ${day(r.week_end)}`;

const SITE: Record<string, { label: string; tone: Tone }> = {
  needs_attention: { label: "Needs attention", tone: "error" },
  strong: { label: "Strong week", tone: "done" },
  on_track: { label: "On track", tone: "idle" },
  not_measured: { label: "Not measured", tone: "paused" },
};
const MANAGER: Record<string, string> = { communications: "Communication", analytics: "Analytics", revops: "RevOps" };

function ReadoutView({ r }: { r: Readout }) {
  const c = r.content;
  const missing = c.sites.filter((s) => s.status === "not_measured").map((s) => s.name);
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <SectionLabel>Week of {weekText(r)}</SectionLabel>
        <p className="text-lg text-foreground">{c.headline}</p>
      </div>

      {c.sites.length > 0 && (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {c.sites.map((s) => (
            <Card key={s.name} className="flex flex-col gap-1 p-3">
              <span className="text-sm font-semibold text-foreground">{s.name}</span>
              <Badge tone={SITE[s.status]?.tone}>{SITE[s.status]?.label ?? s.status}</Badge>
              {s.note && <span className="text-xs">{s.note}</span>}
            </Card>
          ))}
        </div>
      )}

      <div className="flex flex-col gap-2">
        <SectionLabel>What stood out</SectionLabel>
        {c.outliers.length === 0 ? (
          <p className="text-sm text-foreground">
            {missing.length ? `Nothing unusual at the measured sites. Data missing for ${missing.join(", ")}.` : "Nothing unusual this week."}
          </p>
        ) : (
          c.outliers.map((o, i) => (
            <Card key={i} className="flex items-start gap-4 p-3">
              <div className="w-16 shrink-0">
                <p className="text-2xl text-foreground">{o.value}</p>
                <p className="text-xs">normally {o.normal}</p>
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-xs">
                  {o.site} · {MANAGER[o.manager] ?? o.manager}
                </p>
                <p className="text-sm font-semibold text-foreground">{o.metric}</p>
                {o.detail && <p className="text-xs">{o.detail}</p>}
                {o.linked && <p className="mt-1 text-xs">Linked: {o.linked}</p>}
              </div>
              <Badge tone={o.direction === "worse" ? "error" : "done"}>{o.direction === "worse" ? "Worse" : "Better"}</Badge>
            </Card>
          ))
        )}
      </div>

      {c.actions.length > 0 && (
        <div className="flex flex-col gap-2">
          <SectionLabel>Do this week</SectionLabel>
          <ol className="flex list-decimal flex-col gap-1 pl-5 text-sm text-foreground">
            {c.actions.map((a, i) => (
              <li key={i}>
                {a.text} <span className="text-xs text-muted-foreground">· {a.owner}</span>
              </li>
            ))}
          </ol>
        </div>
      )}

      {c.data_health.length > 0 && (
        <div className="flex flex-col gap-2">
          <SectionLabel>Data health</SectionLabel>
          <ul className="flex flex-col gap-1 text-sm text-foreground">
            {c.data_health.map((h, i) => (
              <li key={i}>
                <Badge tone={h.ok ? "done" : "waiting"}>{h.ok ? "OK" : "Gap"}</Badge> {h.text}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function FeedbackForm({ week, authors, onSent }: { week: string; authors: string[]; onSent: () => void }) {
  const [author, setAuthor] = useState("");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function send() {
    setBusy(true);
    setErr(null);
    try {
      await api(`/api/readouts/${week}/feedback`, { method: "POST", body: JSON.stringify({ author, text }) });
      setSent(true);
      setText("");
      onSent();
    } catch (e) {
      setErr(errText(e));
    } finally {
      setBusy(false);
    }
  }

  if (sent) {
    return (
      <InlineNotice action={<Button size="sm" variant="ghost" onClick={() => setSent(false)}>Add more</Button>}>
        Your feedback is submitted. The agents will improve on it.
      </InlineNotice>
    );
  }
  return (
    <div className="flex flex-col gap-3">
      <Select label="Who is giving feedback" value={author} onChange={setAuthor} className="w-full sm:w-64">
        <option value="" disabled>
          Who are you?
        </option>
        {authors.map((a) => (
          <option key={a} value={a}>
            {a}
          </option>
        ))}
      </Select>
      <textarea
        aria-label="Your feedback"
        value={text}
        onChange={(e) => setText(e.target.value)}
        rows={5}
        maxLength={10000}
        placeholder="Was anything wrong, unclear or missing?"
        className="w-full rounded-lg border border-control-border bg-background-alt p-3 text-sm text-foreground"
      />
      {err && <InlineNotice tone="error">{err}</InlineNotice>}
      <div>
        <Button variant="primary" onClick={send} disabled={busy || !author || !text.trim()}>
          {busy ? "Sending…" : "Send feedback"}
        </Button>
      </div>
    </div>
  );
}

export default function Feedback({ initialWeek }: { initialWeek: string | null }) {
  const [list, setList] = useState<ReadoutSummary[] | null>(null);
  const [listErr, setListErr] = useState<string | null>(null);
  const [filter, setFilter] = useState<"all" | "open">("all");
  const [week, setWeek] = useState<string | null>(initialWeek);
  const [readout, setReadout] = useState<{ readout: Readout; authors: string[] } | null>(null);
  const [readErr, setReadErr] = useState<string | null>(null);
  const [delErr, setDelErr] = useState<string | null>(null);

  const loadList = useCallback(async () => {
    try {
      const data = await api<{ readouts: ReadoutSummary[] }>("/api/readouts");
      setList(data.readouts);
      setListErr(null);
      setWeek((w) => w ?? data.readouts[0]?.week_end ?? null);
    } catch (e) {
      setListErr(errText(e));
    }
  }, []);

  const loadReadout = useCallback(async (w: string) => {
    setReadErr(null);
    try {
      setReadout(await api(`/api/readouts/${w}`));
    } catch (e) {
      setReadout(null);
      setReadErr(errText(e));
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial fetch
    loadList();
  }, [loadList]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch the chosen week
    if (week) loadReadout(week);
  }, [week, loadReadout]);

  const pick = (w: string) => {
    setReadout(null);
    setWeek(w);
    window.history.replaceState(null, "", `?week=${w}`);
  };
  const shown = (list ?? []).filter((r) => filter === "all" || r.feedback_count === 0);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <PageHeader title="Weekly Readouts" meta="Read each weekly readout and tell the agents what to improve." />
      {listErr && !list ? (
        <EmptyState mood="error" title="Readouts could not be loaded" text={listErr} onRetry={loadList} />
      ) : !list ? (
        <Loading />
      ) : list.length === 0 ? (
        <EmptyState title="No readouts yet" text="The first weekly readout appears here after it is emailed." />
      ) : (
        <div className="flex min-h-0 flex-1 flex-col md:flex-row">
          <nav aria-label="Weeks" className="flex shrink-0 flex-col gap-3 border-b border-border p-3 md:w-aside md:border-r md:border-b-0">
            <Segmented
              label="Show"
              compact
              value={filter}
              onChange={setFilter}
              options={[
                { value: "all", label: "All" },
                { value: "open", label: "No feedback yet" },
              ]}
            />
            <ul className="flex max-h-48 flex-col gap-0.5 overflow-y-auto md:max-h-none">
              {shown.map((r) => (
                <li key={r.week_end}>
                  <button
                    type="button"
                    onClick={() => pick(r.week_end)}
                    aria-current={r.week_end === week ? "page" : undefined}
                    className={cx(
                      "flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-sm text-foreground transition-colors duration-(--motion-duration-fast)",
                      r.week_end === week ? "bg-muted-highlight" : "hover:bg-muted-highlight",
                    )}
                  >
                    <span className="truncate">{weekText(r)}</span>
                    {r.feedback_count > 0 && <Badge tone="done">Feedback given</Badge>}
                  </button>
                </li>
              ))}
              {shown.length === 0 && <li className="px-2 py-1.5 text-sm">Every week has feedback.</li>}
            </ul>
          </nav>
          <main className="scroll-quiet min-h-0 flex-1 overflow-y-auto px-4 py-6 sm:px-6">
            <div className="mx-auto flex max-w-chat flex-col gap-8">
              {readErr ? (
                <EmptyState mood="error" title="This readout could not be opened" text={readErr} />
              ) : !readout ? (
                <Loading />
              ) : (
                <>
                  <ReadoutView r={readout.readout} />
                  <section className="flex flex-col gap-3 border-t border-border pt-6" aria-label="Your feedback">
                    <SectionLabel as="h2">Your feedback</SectionLabel>
                    {delErr && <InlineNotice tone="error">{delErr}</InlineNotice>}
                    {readout.readout.feedback.map((f) => (
                      <Card key={f.id} elevation="middle" className="p-3 text-sm text-foreground">
                        <div className="flex items-start justify-between gap-2">
                          <p className="text-xs">
                            {f.author} · {fmtDate(f.submitted_at)}
                          </p>
                          <Button
                            size="sm"
                            variant="ghost"
                            aria-label="Delete this feedback"
                            onClick={async () => {
                              if (!window.confirm("Delete this feedback? Rules already made from it stay.")) return;
                              try {
                                await api(`/api/feedback/${f.id}`, { method: "DELETE" });
                                setDelErr(null);
                                loadList();
                                loadReadout(readout.readout.week_end);
                              } catch (e) {
                                setDelErr(e instanceof ApiFailure ? e.message : "The feedback could not be deleted.");
                              }
                            }}
                          >
                            Delete
                          </Button>
                        </div>
                        <p className="whitespace-pre-wrap">{f.raw_text}</p>
                      </Card>
                    ))}
                    <FeedbackForm
                      key={readout.readout.week_end}
                      week={readout.readout.week_end}
                      authors={readout.authors}
                      onSent={() => {
                        loadList();
                        loadReadout(readout.readout.week_end);
                      }}
                    />
                  </section>
                </>
              )}
            </div>
          </main>
        </div>
      )}
    </div>
  );
}

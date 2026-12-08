"use client";
// Rules tab: what the agents follow. Three tabs: suggestions waiting for approval, rules the agents learned
// (from the Chief Agent or from feedback), and rules written by hand. Every tab can be narrowed to one agent.
import { useCallback, useEffect, useState } from "react";
import { ApiFailure, api } from "@/lib/client";
import type { Rule, RuleTarget } from "@/lib/cro-types";
import { fmtDate } from "@/lib/time";
import { Badge, Button, Card, EmptyState, Icon, IconButton, InlineNotice, Loading, PageHeader, Segmented, Select, Switch, type Tone } from "../ui";

type Tab = "review" | "learned" | "mine";
const errText = (e: unknown) => (e instanceof ApiFailure ? e.message : "Something went wrong.");
const enc = (t: { scope: string; key: string | null }) => `${t.scope}:${t.key ?? ""}`;
const dec = (v: string) => {
  const [scope, key] = v.split(":");
  return { scope, target: key || null };
};
const ORIGIN: Record<Rule["source"], { label: string; tone: Tone }> = {
  suggested: { label: "Chief Agent suggestion", tone: "working" },
  feedback: { label: "From feedback", tone: "waiting" },
  manual: { label: "Added by you", tone: "idle" },
};

function TargetSelect({ targets, value, onChange, label }: { targets: RuleTarget[]; value: string; onChange: (v: string) => void; label: string }) {
  return (
    <Select label={label} value={value} onChange={onChange} className="w-full sm:w-56">
      {targets.map((t) => (
        <option key={enc(t)} value={enc(t)}>
          {t.label}
        </option>
      ))}
    </Select>
  );
}

function Suggestion({ rule, targets, onDone }: { rule: Rule; targets: RuleTarget[]; onDone: (msg?: string) => void }) {
  const [who, setWho] = useState(enc({ scope: rule.scope, key: rule.target }));
  const [busy, setBusy] = useState(false);
  async function act(action: "approve" | "reject") {
    setBusy(true);
    try {
      await api(`/api/rules/${rule.id}`, { method: "PATCH", body: JSON.stringify(action === "approve" ? { action, ...dec(who) } : { action }) });
      onDone();
    } catch (e) {
      onDone(errText(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Card className="flex flex-col gap-3 p-4">
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <Badge tone={ORIGIN[rule.source].tone}>{ORIGIN[rule.source].label}</Badge>
        <span>{fmtDate(rule.created_at)}</span>
      </div>
      <p className="text-sm text-foreground">{rule.rule_text}</p>
      <div className="flex flex-wrap items-center gap-2">
        <TargetSelect label="Who the rule is for" targets={targets} value={who} onChange={setWho} />
        <Button variant="primary" size="sm" disabled={busy} onClick={() => act("approve")}>
          Approve
        </Button>
        <Button size="sm" disabled={busy} onClick={() => act("reject")}>
          Reject
        </Button>
      </div>
    </Card>
  );
}

function RuleRow({ rule, who, showOrigin, onDone }: { rule: Rule; who: string; showOrigin: boolean; onDone: (msg?: string) => void }) {
  const on = rule.status === "active";
  const [busy, setBusy] = useState(false);
  async function run(init: RequestInit) {
    setBusy(true);
    try {
      await api(`/api/rules/${rule.id}`, init);
      onDone();
    } catch (e) {
      onDone(errText(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <li className="flex items-center gap-4 px-4 py-3">
      <div className="min-w-0 flex-1">
        <p className={on ? "text-sm text-foreground" : "text-sm"}>{rule.rule_text}</p>
        <div className="mt-1 flex flex-wrap items-center gap-2 text-xs">
          <span>{who}</span>
          {showOrigin && <Badge tone={ORIGIN[rule.source].tone}>{ORIGIN[rule.source].label}</Badge>}
        </div>
      </div>
      <Switch label={`Rule ${on ? "on" : "off"}`} on={on} disabled={busy} onChange={(v) => run({ method: "PATCH", body: JSON.stringify({ action: v ? "on" : "off" }) })} />
      <IconButton label="Delete rule" disabled={busy} onClick={() => window.confirm("Delete this rule for good?") && run({ method: "DELETE" })}>
        <Icon name="close" />
      </IconButton>
    </li>
  );
}

function AddRule({ targets, initial, onDone }: { targets: RuleTarget[]; initial: string; onDone: (msg?: string) => void }) {
  const [text, setText] = useState("");
  const [who, setWho] = useState(initial);
  const [busy, setBusy] = useState(false);
  async function add() {
    setBusy(true);
    try {
      await api("/api/rules", { method: "POST", body: JSON.stringify({ text, ...dec(who) }) });
      setText("");
      onDone();
    } catch (e) {
      onDone(errText(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Card className="flex flex-col gap-2 p-4 sm:flex-row">
      <input
        aria-label="New rule"
        value={text}
        maxLength={400}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => e.key === "Enter" && text.trim().length >= 5 && !busy && add()}
        placeholder="Write a rule, e.g. Never count spam calls."
        className="h-control min-w-0 flex-1 rounded-lg border border-control-border bg-background-alt px-3 text-sm text-foreground"
      />
      <TargetSelect label="Who the new rule is for" targets={targets} value={who} onChange={setWho} />
      <Button variant="primary" disabled={busy || text.trim().length < 5} onClick={add}>
        Add
      </Button>
    </Card>
  );
}

export default function Rules() {
  const [data, setData] = useState<{ rules: Rule[]; targets: RuleTarget[] } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab | null>(null);
  const [agent, setAgent] = useState("");

  const load = useCallback(async () => {
    try {
      setData(await api("/api/rules"));
      setErr(null);
    } catch (e) {
      setErr(errText(e));
    }
  }, []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial fetch
    load();
  }, [load]);

  const done = (msg?: string) => {
    setNotice(msg ?? null);
    load();
  };

  const targets = data?.targets ?? [];
  const label = (r: Rule) => targets.find((t) => t.scope === r.scope && t.key === r.target)?.label ?? "Unknown";
  const forAgent = (r: Rule) => !agent || enc({ scope: r.scope, key: r.target }) === agent;
  const all = data?.rules ?? [];
  const review = all.filter((r) => r.status === "suggested");
  const learned = all.filter((r) => (r.status === "active" || r.status === "off") && r.source !== "manual");
  const mine = all.filter((r) => (r.status === "active" || r.status === "off") && r.source === "manual");
  // Open on "To review" while something waits; otherwise on the learned rules.
  const current: Tab = tab ?? (review.length ? "review" : "learned");
  const rows = (current === "review" ? review : current === "learned" ? learned : mine).filter(forAgent);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <PageHeader title="Rules" meta="What the agents follow. Only rules that are on are used." />
      <main className="scroll-quiet min-h-0 flex-1 overflow-y-auto px-4 py-6 sm:px-6">
        <div className="mx-auto flex max-w-chat flex-col gap-5">
          {err && !data ? (
            <EmptyState mood="error" title="Rules could not be loaded" text={err} onRetry={load} />
          ) : !data ? (
            <Loading />
          ) : (
            <>
              <p className="text-sm">
                Rules come from three places: the Chief Agent suggests them, your feedback on a readout creates them, or you add one
                yourself. Suggestions wait here for your approval, and agents only follow rules that are on.
              </p>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <Segmented
                  label="Rule list"
                  value={current}
                  onChange={setTab}
                  options={[
                    { value: "review", label: `To review (${review.filter(forAgent).length})` },
                    { value: "learned", label: `Agent rules (${learned.filter(forAgent).length})` },
                    { value: "mine", label: `My rules (${mine.filter(forAgent).length})` },
                  ]}
                />
                <Select label="Agent" value={agent} onChange={setAgent} className="w-full sm:w-56">
                  <option value="">All agents</option>
                  {targets.map((t) => (
                    <option key={enc(t)} value={enc(t)}>
                      {t.label}
                    </option>
                  ))}
                </Select>
              </div>

              <p className="text-xs">
                {current === "review"
                  ? "Suggestions from the Chief Agent and from your feedback. Approve to switch them on, or reject them."
                  : current === "learned"
                    ? "Rules the agents learned from the Chief Agent's suggestions and from your feedback."
                    : "Rules you wrote yourself. They are on as soon as you add them."}
              </p>

              {notice && <InlineNotice tone="error">{notice}</InlineNotice>}

              {current === "mine" && <AddRule key={agent} targets={targets} initial={agent || enc(targets[targets.length - 1])} onDone={done} />}

              {rows.length === 0 ? (
                <p className="text-sm">
                  {current === "review" ? "Nothing to review." : current === "learned" ? "No learned rules yet." : "You have not added a rule yet."}
                  {agent && " Try All agents."}
                </p>
              ) : current === "review" ? (
                <div className="flex flex-col gap-3">
                  {rows.map((r) => (
                    <Suggestion key={r.id} rule={r} targets={targets} onDone={done} />
                  ))}
                </div>
              ) : (
                <Card className="overflow-hidden">
                  <ul className="divide-y divide-border">
                    {rows.map((r) => (
                      <RuleRow key={r.id} rule={r} who={label(r)} showOrigin={current === "learned"} onDone={done} />
                    ))}
                  </ul>
                </Card>
              )}
            </>
          )}
        </div>
      </main>
    </div>
  );
}

"use client";
// Rules tab: what the agents have learned. Approve or reject suggestions, switch rules on or off, add a rule.
import { useCallback, useEffect, useState } from "react";
import { ApiFailure, api } from "@/lib/client";
import type { Rule, RuleTarget } from "@/lib/cro-types";
import { Button, Card, EmptyState, Icon, IconButton, InlineNotice, Loading, PageHeader, SectionLabel, Select } from "../ui";

const errText = (e: unknown) => (e instanceof ApiFailure ? e.message : "Something went wrong.");
const enc = (t: { scope: string; key: string | null }) => `${t.scope}:${t.key ?? ""}`;
const dec = (v: string) => {
  const [scope, key] = v.split(":");
  return { scope, target: key || null };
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
    <Card className="flex flex-col gap-3 p-3">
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

function RuleRow({ rule, onDone }: { rule: Rule; onDone: (msg?: string) => void }) {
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
    <li className="flex items-center gap-3 py-2">
      <p className={on ? "min-w-0 flex-1 text-sm text-foreground" : "min-w-0 flex-1 text-sm"}>{rule.rule_text}</p>
      <label className="flex shrink-0 items-center gap-2 text-xs">
        <input
          type="checkbox"
          role="switch"
          checked={on}
          disabled={busy}
          onChange={() => run({ method: "PATCH", body: JSON.stringify({ action: on ? "off" : "on" }) })}
          className="size-4 accent-(--primary)"
        />
        {on ? "On" : "Off"}
      </label>
      <IconButton
        label="Delete rule"
        disabled={busy}
        onClick={() => window.confirm("Delete this rule for good?") && run({ method: "DELETE" })}
      >
        <Icon name="close" />
      </IconButton>
    </li>
  );
}

function AddRule({ targets, onDone }: { targets: RuleTarget[]; onDone: (msg?: string) => void }) {
  const [text, setText] = useState("");
  const [who, setWho] = useState(enc(targets[targets.length - 1]));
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
    <div className="flex flex-col gap-2 sm:flex-row">
      <input
        aria-label="New rule"
        value={text}
        maxLength={400}
        onChange={(e) => setText(e.target.value)}
        placeholder="Write a rule, e.g. Never count spam calls."
        className="h-control min-w-0 flex-1 rounded-lg border border-control-border bg-background-alt px-3 text-sm text-foreground"
      />
      <TargetSelect label="Who the new rule is for" targets={targets} value={who} onChange={setWho} />
      <Button variant="primary" disabled={busy || text.trim().length < 5} onClick={add}>
        Add
      </Button>
    </div>
  );
}

export default function Rules() {
  const [data, setData] = useState<{ rules: Rule[]; targets: RuleTarget[] } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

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

  const label = (r: Rule) => data?.targets.find((t) => t.scope === r.scope && t.key === r.target)?.label ?? "Unknown";
  const suggested = data?.rules.filter((r) => r.status === "suggested") ?? [];
  const live = data?.rules.filter((r) => r.status === "active" || r.status === "off") ?? [];
  const groups = data ? data.targets.map((t) => ({ t, rules: live.filter((r) => label(r) === t.label) })).filter((g) => g.rules.length) : [];

  return (
    <div className="flex h-full min-h-0 flex-col">
      <PageHeader title="Rules" meta="What the agents have learned. They follow every rule that is on." />
      <main className="scroll-quiet min-h-0 flex-1 overflow-y-auto px-4 py-6 sm:px-6">
        <div className="mx-auto flex max-w-chat flex-col gap-8">
          {err && !data ? (
            <EmptyState mood="error" title="Rules could not be loaded" text={err} onRetry={load} />
          ) : !data ? (
            <Loading />
          ) : (
            <>
              {notice && <InlineNotice tone="error">{notice}</InlineNotice>}

              {suggested.length > 0 && (
                <section className="flex flex-col gap-2" aria-label="Waiting for approval">
                  <SectionLabel as="h2">Waiting for approval</SectionLabel>
                  {suggested.map((r) => (
                    <Suggestion key={r.id} rule={r} targets={data.targets} onDone={done} />
                  ))}
                </section>
              )}

              <section className="flex flex-col gap-4" aria-label="Rules">
                {groups.length === 0 && <p className="text-sm">No rules yet.</p>}
                {groups.map(({ t, rules }) => (
                  <div key={enc(t)} className="flex flex-col">
                    <SectionLabel as="h2">{t.label}</SectionLabel>
                    <ul className="divide-y divide-border">
                      {rules.map((r) => (
                        <RuleRow key={r.id} rule={r} onDone={done} />
                      ))}
                    </ul>
                  </div>
                ))}
              </section>

              <section className="flex flex-col gap-2 border-t border-border pt-6" aria-label="Add a rule">
                <SectionLabel as="h2">Add a rule</SectionLabel>
                <AddRule targets={data.targets} onDone={done} />
              </section>
            </>
          )}
        </div>
      </main>
    </div>
  );
}

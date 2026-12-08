"use client";
// Settings tab: edit each agent in Paperclip directly: name, title, role, system prompt, pause/resume.
// The only part of the panel that changes agents. Every save goes to Paperclip and re-reads the agent.
import { useCallback, useEffect, useState } from "react";
import { ApiFailure, api, isUnreachable, usePoll } from "@/lib/client";
import {
  AGENT_ROLES,
  type Agent,
  type AgentSettings,
  type AgentsPayload,
} from "@/lib/types";
import Critter from "../character/Critter";
import {
  Button,
  Card,
  InlineNotice,
  Loading,
  Markdown,
  PageHeader,
  SectionLabel,
  Segmented,
  Select,
  StatusBadge,
  Unreachable,
  cx,
} from "../ui";

const POLL_MS = 15_000;
/** Splits an optional YAML front matter block ("---" … "---") from the Markdown body. */
function splitFrontMatter(text: string): { meta: string | null; body: string } {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(text);
  return m
    ? { meta: m[1], body: text.slice(m[0].length) }
    : { meta: null, body: text };
}
const fieldClass =
  "h-control w-full rounded-lg border border-control-border bg-background-alt px-3 text-sm text-foreground";
const ROLE_LABEL: Record<string, string> = {
  ceo: "CEO",
  cto: "CTO",
  cmo: "CMO",
  cfo: "CFO",
  pm: "PM",
  qa: "QA",
};
const roleText = (r: string) =>
  ROLE_LABEL[r] ?? r.charAt(0).toUpperCase() + r.slice(1);
const errText = (e: unknown) =>
  e instanceof ApiFailure ? e.message : "Something went wrong.";

type Notice = { tone: "neutral" | "error"; text: string } | null;

function Field({
  label,
  help,
  children,
}: {
  label: string;
  help?: string;
  children: React.ReactNode;
}) {
  return (
    <label className="flex flex-col gap-1">
      <span className="text-sm font-semibold text-foreground">{label}</span>
      {children}
      {help && <span className="text-xs">{help}</span>}
    </label>
  );
}

function Editor({
  agentId,
  onChanged,
  onDirty,
}: {
  agentId: string;
  onChanged: () => void;
  onDirty: (d: boolean) => void;
}) {
  const [s, setS] = useState<AgentSettings | null>(null);
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [title, setTitle] = useState("");
  const [role, setRole] = useState("general");
  const [prompt, setPrompt] = useState("");
  const [promptView, setPromptView] = useState<"preview" | "edit">("preview");
  const [busy, setBusy] = useState<"fields" | "prompt" | "state" | null>(null);
  const [notice, setNotice] = useState<Notice>(null);

  const apply = useCallback((x: AgentSettings) => {
    setS(x);
    setName(x.name);
    setTitle(x.title ?? "");
    setRole(x.role);
    setPrompt(x.prompt ?? "");
  }, []);

  const load = useCallback(async () => {
    setLoadErr(null);
    try {
      apply(await api<AgentSettings>(`/api/settings/agents/${agentId}`));
    } catch (e) {
      setLoadErr(errText(e));
    }
  }, [agentId, apply]);

  useEffect(() => {
    // the Editor is keyed by agent, so state starts empty; set state only after the request settles
    let off = false;
    api<AgentSettings>(`/api/settings/agents/${agentId}`).then(
      (x) => !off && apply(x),
      (e) => !off && setLoadErr(errText(e)),
    );
    return () => {
      off = true;
    };
  }, [agentId, apply]);

  const fieldsDirty =
    !!s &&
    (name.trim() !== s.name ||
      (title.trim() || null) !== s.title ||
      role !== s.role);
  const promptDirty = !!s && prompt !== (s.prompt ?? "");
  useEffect(
    () => onDirty(fieldsDirty || promptDirty),
    [fieldsDirty, promptDirty, onDirty],
  );

  async function run(
    kind: "fields" | "prompt" | "state",
    fn: () => Promise<AgentSettings>,
    done: string,
  ) {
    setBusy(kind);
    setNotice(null);
    try {
      const x = await fn();
      // keep unsaved edits in the other section
      setS(x);
      if (kind === "fields") {
        setName(x.name);
        setTitle(x.title ?? "");
        setRole(x.role);
      }
      if (kind === "prompt") setPrompt(x.prompt ?? "");
      setNotice({ tone: "neutral", text: done });
      onChanged();
    } catch (e) {
      setNotice({ tone: "error", text: errText(e) });
    } finally {
      setBusy(null);
    }
  }

  if (loadErr)
    return (
      <InlineNotice
        tone="error"
        action={
          <Button size="sm" onClick={load}>
            Try again
          </Button>
        }
      >
        {loadErr}
      </InlineNotice>
    );
  if (!s) return <Loading label="Reading the agent from Paperclip…" />;

  const paused = s.status === "paused";
  const saveFields = () =>
    run(
      "fields",
      () =>
        api<AgentSettings>(`/api/settings/agents/${agentId}`, {
          method: "PATCH",
          body: JSON.stringify({
            name: name.trim(),
            title: title.trim() || null,
            role,
          }),
        }),
      "Saved to Paperclip.",
    );
  const savePrompt = () =>
    run(
      "prompt",
      () =>
        api<AgentSettings>(`/api/settings/agents/${agentId}/prompt`, {
          method: "PUT",
          body: JSON.stringify({ content: prompt, baseHash: s.promptHash }),
        }),
      "System prompt saved. It applies from the agent's next run.",
    );
  const toggle = () => {
    const verb = paused ? "Resume" : "Pause";
    if (
      !window.confirm(
        `${verb} ${s.name}? ${paused ? "Its routines and chats will run again." : "It will not run routines or answer chats until resumed."}`,
      )
    )
      return;
    run(
      "state",
      () =>
        api<AgentSettings>(`/api/settings/agents/${agentId}/state`, {
          method: "POST",
          body: JSON.stringify({ action: paused ? "resume" : "pause" }),
        }),
      paused ? "Agent resumed." : "Agent paused.",
    );
  };

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-center gap-4">
        <Critter agent={{ id: s.id, name: s.name, role: s.role }} size={56} />
        <div className="min-w-0 flex-1">
          <p className="truncate text-lg font-semibold text-foreground">
            {s.name}
          </p>
          <p className="truncate text-sm">{s.title || roleText(s.role)}</p>
        </div>
        <StatusBadge status={s.status} />
      </div>

      {notice && <InlineNotice tone={notice.tone}>{notice.text}</InlineNotice>}

      <Card className="flex flex-col gap-4 p-5">
        <SectionLabel as="h2">Profile</SectionLabel>
        <Field
          label="Agent name"
          help="The name shown everywhere for this agent."
        >
          <input
            className={fieldClass}
            value={name}
            maxLength={100}
            onChange={(e) => setName(e.target.value)}
          />
        </Field>
        <Field
          label="Title"
          help="What the agent is, e.g. Manager or Chief Revenue Officer."
        >
          <input
            className={fieldClass}
            value={title}
            maxLength={100}
            placeholder="Manager"
            onChange={(e) => setTitle(e.target.value)}
          />
        </Field>
        <Field
          label="Paperclip role"
          help="Paperclip's fixed list. Keep General unless you need another; use Title for Manager."
        >
          <Select
            label="Paperclip role"
            value={role}
            onChange={setRole}
            className="w-full"
          >
            {AGENT_ROLES.map((r) => (
              <option key={r} value={r}>
                {roleText(r)}
              </option>
            ))}
          </Select>
        </Field>
        <div className="flex justify-end gap-2">
          <Button
            variant="ghost"
            disabled={!fieldsDirty || !!busy}
            onClick={() => apply({ ...s, prompt })}
          >
            Discard
          </Button>
          <Button
            variant="primary"
            disabled={!fieldsDirty || !name.trim() || !!busy}
            onClick={saveFields}
          >
            {busy === "fields" ? "Saving…" : "Save profile"}
          </Button>
        </div>
      </Card>

      <Card className="flex flex-col gap-3 p-5">
        <SectionLabel as="h2">System prompt</SectionLabel>
        <p className="text-sm">
          The agent&apos;s instructions in Paperclip. Changes apply from its
          next run.
        </p>
        {s.prompt === null ? (
          <InlineNotice>
            This agent has no editable prompt file in Paperclip.
          </InlineNotice>
        ) : (
          <>
            <Segmented
              label="Prompt view"
              compact
              value={promptView}
              onChange={setPromptView}
              options={[
                { value: "preview", label: "Preview" },
                { value: "edit", label: "Edit" },
              ]}
            />
            {promptView === "preview" ? (
              <div className="scroll-quiet max-h-[36rem] overflow-y-auto rounded-lg border border-control-border bg-background-alt p-4">
                {(() => {
                  const { meta, body } = splitFrontMatter(prompt);
                  return (
                    <>
                      {meta && (
                        <pre className="mb-4 overflow-x-auto rounded-md bg-muted p-3 font-mono text-xs">
                          {meta}
                        </pre>
                      )}
                      {body.trim() ? (
                        <Markdown doc>{body}</Markdown>
                      ) : (
                        <p className="text-sm">The prompt is empty.</p>
                      )}
                    </>
                  );
                })()}
              </div>
            ) : (
              <textarea
                aria-label="System prompt"
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                rows={24}
                spellCheck={false}
                className="w-full resize-y rounded-lg border border-control-border bg-background-alt p-3 font-mono text-xs text-foreground"
              />
            )}
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs">
                {prompt.length.toLocaleString()} characters
                {promptDirty ? " · unsaved" : ""}
              </span>
              <div className="flex gap-2">
                <Button
                  variant="ghost"
                  disabled={!promptDirty || !!busy}
                  onClick={() => setPrompt(s.prompt ?? "")}
                >
                  Discard
                </Button>
                <Button
                  variant="primary"
                  disabled={!promptDirty || !prompt.trim() || !!busy}
                  onClick={savePrompt}
                >
                  {busy === "prompt" ? "Saving…" : "Save prompt"}
                </Button>
              </div>
            </div>
          </>
        )}
      </Card>

      <Card className="flex flex-wrap items-center gap-4 p-5">
        <div className="min-w-0 flex-1">
          <SectionLabel as="h2">{paused ? "Paused" : "Running"}</SectionLabel>
          <p className="text-sm">
            {paused
              ? "This agent does not run routines or answer chats."
              : "This agent runs its routines and answers chats."}
          </p>
        </div>
        <Button
          variant={paused ? "primary" : "destructive"}
          disabled={!!busy}
          onClick={toggle}
        >
          {busy === "state"
            ? "Working…"
            : paused
              ? "Resume agent"
              : "Pause agent"}
        </Button>
      </Card>
    </div>
  );
}

export default function Settings() {
  const [agents, setAgents] = useState<Agent[] | null>(null);
  const [unreachable, setUnreachable] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);

  const loadAgents = useCallback(async () => {
    try {
      const d = await api<AgentsPayload>("/api/agents");
      const list = d.agents
        .filter((a) => a.status !== "terminated")
        .sort((a, b) => a.name.localeCompare(b.name));
      setAgents(list);
      setUnreachable(false);
      setSelected((cur) => cur ?? list[0]?.id ?? null);
    } catch (e) {
      if (isUnreachable(e)) setUnreachable(true);
    }
  }, []);

  usePoll(loadAgents, POLL_MS);

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const pick = (id: string) => {
    if (id === selected) return;
    if (dirty && !window.confirm("You have unsaved changes. Leave them?"))
      return;
    setDirty(false);
    setSelected(id);
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <PageHeader
        title="Settings"
        meta="Edit the agents. Changes save straight to Paperclip."
      />
      {unreachable && !agents ? (
        <Unreachable onRetry={loadAgents} />
      ) : !agents ? (
        <Loading />
      ) : (
        <div className="flex min-h-0 flex-1 flex-col md:flex-row">
          <nav
            aria-label="Agents"
            className="shrink-0 border-b border-border p-3 md:w-aside md:border-r md:border-b-0"
          >
            <div className="md:hidden">
              <Select
                label="Agent"
                value={selected ?? ""}
                onChange={pick}
                className="w-full"
              >
                {agents.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </Select>
            </div>
            <ul className="hidden flex-col gap-0.5 md:flex">
              {agents.map((a) => (
                <li key={a.id}>
                  <button
                    type="button"
                    onClick={() => pick(a.id)}
                    aria-current={a.id === selected ? "page" : undefined}
                    className={cx(
                      "flex w-full items-center gap-3 rounded-md px-2 py-1.5 text-left transition-colors duration-(--motion-duration-fast)",
                      a.id === selected
                        ? "bg-muted-highlight"
                        : "hover:bg-muted-highlight",
                    )}
                  >
                    <Critter agent={a} size={28} head />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold text-foreground">
                        {a.name}
                      </span>
                      <span className="block truncate text-xs">
                        {a.title || roleText(a.role)}
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </nav>
          <main className="scroll-quiet min-h-0 flex-1 overflow-y-auto px-4 py-6 sm:px-6">
            <div className="mx-auto max-w-chat">
              {selected ? (
                <Editor
                  key={selected}
                  agentId={selected}
                  onChanged={loadAgents}
                  onDirty={setDirty}
                />
              ) : (
                <p className="text-sm">No agents yet.</p>
              )}
            </div>
          </main>
        </div>
      )}
    </div>
  );
}

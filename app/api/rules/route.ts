// Rules tab: every rule (except rejected suggestions) and who a rule can be for; add a rule.
import { apiError, handle } from "@/lib/api";
import { addRule, listRules, ruleTargets } from "@/lib/cro";
import type { RuleScope } from "@/lib/cro-types";

export const dynamic = "force-dynamic";
const SCOPES: RuleScope[] = ["agent", "team", "company"];

export function GET() {
  return handle(async () => ({ rules: await listRules(), targets: await ruleTargets() }));
}

export function POST(req: Request) {
  return handle(async () => {
    const b = (await req.json().catch(() => ({}))) as { text?: unknown; scope?: unknown; target?: unknown };
    if (typeof b.text !== "string" || !SCOPES.includes(b.scope as RuleScope)) return apiError("bad_request", "Write the rule and choose who it is for.", 400);
    const target = typeof b.target === "string" ? b.target : null;
    return { rule: await addRule(b.text, b.scope as RuleScope, target) };
  });
}

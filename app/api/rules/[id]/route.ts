// Rules tab: approve / reject a suggestion, switch a rule on or off, delete a rule.
import { apiError, handle } from "@/lib/api";
import { changeRule, deleteRule, type RuleAction } from "@/lib/cro";
import type { RuleScope } from "@/lib/cro-types";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string }> };

const ruleId = async (params: Ctx["params"]) => {
  const id = Number((await params).id);
  return Number.isInteger(id) && id > 0 ? id : null;
};

export function PATCH(req: Request, { params }: Ctx) {
  return handle(async () => {
    const id = await ruleId(params);
    if (!id) return apiError("bad_request", "Not a valid rule.", 400);
    const b = (await req.json().catch(() => ({}))) as { action?: unknown; scope?: unknown; target?: unknown };
    let change: RuleAction;
    if (b.action === "approve") {
      if (!["agent", "team", "company"].includes(b.scope as string)) return apiError("bad_request", "Choose who the rule is for.", 400);
      change = { action: "approve", scope: b.scope as RuleScope, target: typeof b.target === "string" ? b.target : null };
    } else if (b.action === "reject" || b.action === "on" || b.action === "off") {
      change = { action: b.action };
    } else return apiError("bad_request", "Unknown action.", 400);
    return { rule: await changeRule(id, change) };
  });
}

export function DELETE(_req: Request, { params }: Ctx) {
  return handle(async () => {
    const id = await ruleId(params);
    if (!id) return apiError("bad_request", "Not a valid rule.", 400);
    await deleteRule(id);
    return { ok: true };
  });
}

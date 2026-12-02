// Settings tab: read one agent's settings, or change its name, title and role in Paperclip.
import { apiError, handle } from "@/lib/api";
import { AGENT_ROLES, getAgentSettings, updateAgentFields } from "@/lib/paperclip";
import type { AgentSettingsPatch } from "@/lib/types";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ agentId: string }> };

export function GET(_req: Request, { params }: Ctx) {
  return handle(async () => getAgentSettings((await params).agentId));
}

export function PATCH(req: Request, { params }: Ctx) {
  return handle(async () => {
    const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const patch: AgentSettingsPatch = {};
    if (b.name !== undefined) {
      if (typeof b.name !== "string" || !b.name.trim() || b.name.trim().length > 100) return apiError("bad_request", "Name must be 1 to 100 characters.", 400);
      patch.name = b.name.trim();
    }
    if (b.title !== undefined) {
      if (b.title !== null && (typeof b.title !== "string" || b.title.trim().length > 100)) return apiError("bad_request", "Title must be at most 100 characters.", 400);
      patch.title = typeof b.title === "string" && b.title.trim() ? b.title.trim() : null;
    }
    if (b.role !== undefined) {
      if (typeof b.role !== "string" || !(AGENT_ROLES as readonly string[]).includes(b.role)) return apiError("bad_request", "Pick a role from the list.", 400);
      patch.role = b.role;
    }
    if (!Object.keys(patch).length) return apiError("bad_request", "Nothing to change.", 400);
    return updateAgentFields((await params).agentId, patch);
  });
}

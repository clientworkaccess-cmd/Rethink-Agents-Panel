// Settings tab: save an agent's system prompt (AGENTS.md in Paperclip). baseHash prevents overwriting a newer save.
import { apiError, handle } from "@/lib/api";
import { saveAgentPrompt } from "@/lib/paperclip";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ agentId: string }> };
const MAX_PROMPT = 100_000;

export function PUT(req: Request, { params }: Ctx) {
  return handle(async () => {
    const b = (await req.json().catch(() => ({}))) as { content?: unknown; baseHash?: unknown };
    if (typeof b.content !== "string" || !b.content.trim()) return apiError("bad_request", "The prompt cannot be empty.", 400);
    if (b.content.length > MAX_PROMPT) return apiError("bad_request", "The prompt is too long.", 400);
    const baseHash = typeof b.baseHash === "string" && b.baseHash ? b.baseHash : null;
    return saveAgentPrompt((await params).agentId, b.content, baseHash);
  });
}

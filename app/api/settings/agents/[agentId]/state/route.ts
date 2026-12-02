// Settings tab: pause or resume an agent in Paperclip.
import { apiError, handle } from "@/lib/api";
import { setAgentPaused } from "@/lib/paperclip";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ agentId: string }> };

export function POST(req: Request, { params }: Ctx) {
  return handle(async () => {
    const b = (await req.json().catch(() => ({}))) as { action?: unknown };
    if (b.action !== "pause" && b.action !== "resume") return apiError("bad_request", "Action must be pause or resume.", 400);
    return setAgentPaused((await params).agentId, b.action === "pause");
  });
}

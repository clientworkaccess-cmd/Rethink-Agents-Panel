// Feedback tab: save feedback on one readout, then give the CRO a task and wake it.
import { apiError, handle } from "@/lib/api";
import { addFeedback, croPaperclipId } from "@/lib/cro";
import { notifyCroOfFeedback } from "@/lib/paperclip";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ week: string }> };

export function POST(req: Request, { params }: Ctx) {
  return handle(async () => {
    const b = (await req.json().catch(() => ({}))) as { author?: unknown; text?: unknown };
    if (typeof b.author !== "string" || typeof b.text !== "string") return apiError("bad_request", "Choose who you are and write your feedback.", 400);
    const week = (await params).week;
    const { id } = await addFeedback(week, b.author, b.text);
    const cro = await croPaperclipId();
    if (cro) await notifyCroOfFeedback(cro, week, id);
    return { ok: true };
  });
}

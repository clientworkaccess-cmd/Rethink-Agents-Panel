// Feedback tab: delete one feedback.
import { apiError, handle } from "@/lib/api";
import { deleteFeedback } from "@/lib/cro";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string }> };

export function DELETE(_req: Request, { params }: Ctx) {
  return handle(async () => {
    const id = Number((await params).id);
    if (!Number.isInteger(id) || id < 1) return apiError("bad_request", "That feedback does not exist.", 400);
    await deleteFeedback(id);
    return { ok: true };
  });
}

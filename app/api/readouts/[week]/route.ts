// Feedback tab: one readout and the feedback already given on it.
import { handle } from "@/lib/api";
import { FEEDBACK_AUTHORS, getReadout } from "@/lib/cro";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ week: string }> };

export function GET(_req: Request, { params }: Ctx) {
  return handle(async () => ({ readout: await getReadout((await params).week), authors: FEEDBACK_AUTHORS }));
}

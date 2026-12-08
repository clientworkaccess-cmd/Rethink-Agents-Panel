// Analytics tab: one finding with its evidence, the CRO's check and the metric's recent values.
import { apiError, handle } from "@/lib/api";
import { findingDetail } from "@/lib/analytics";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string }> };

export function GET(_req: Request, { params }: Ctx) {
  return handle(async () => {
    const id = Number((await params).id);
    if (!Number.isInteger(id) || id < 1) return apiError("bad_request", "Not a valid finding.", 400);
    return findingDetail(id);
  });
}

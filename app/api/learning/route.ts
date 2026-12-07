// Dashboard: share of checked findings the CRO disputed, per manager, per week.
import { handle } from "@/lib/api";
import { learning } from "@/lib/cro";

export const dynamic = "force-dynamic";

export function GET() {
  return handle(async () => learning());
}

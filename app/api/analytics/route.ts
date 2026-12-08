// Analytics tab: everything the first view needs (summary, sites, outliers, call quality, agents) in one call.
import { handle } from "@/lib/api";
import { isRange, overview } from "@/lib/analytics";

export const dynamic = "force-dynamic";

export function GET(req: Request) {
  return handle(async () => {
    const p = new URL(req.url).searchParams;
    const range = p.get("range");
    return overview(isRange(range) ? range : "7d", p.get("site"));
  });
}

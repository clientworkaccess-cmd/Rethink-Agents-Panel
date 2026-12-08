// Analytics tab: every scored call / text thread, filtered and paged.
import { handle } from "@/lib/api";
import { isRange, listEvaluations } from "@/lib/analytics";

export const dynamic = "force-dynamic";

export function GET(req: Request) {
  return handle(async () => {
    const p = new URL(req.url).searchParams;
    const range = p.get("range");
    const band = p.get("band");
    const tag = p.get("tag");
    const type = p.get("type");
    return listEvaluations({
      range: isRange(range) ? range : "7d",
      site: p.get("site"),
      band: band && ["good", "ok", "poor"].includes(band) ? band : undefined,
      tag: tag && /^[a-z0-9_]{1,40}$/.test(tag) ? tag : undefined,
      type: type && /^[a-z_]{1,30}$/.test(type) ? type : undefined,
      sort: p.get("sort") === "new" ? "new" : "low",
      page: Math.max(1, Math.min(1000, Number(p.get("page")) || 1)),
    });
  });
}

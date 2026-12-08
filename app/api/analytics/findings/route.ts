// Analytics tab: all findings, filtered and paged.
import { handle } from "@/lib/api";
import { isRange, listFindings } from "@/lib/analytics";

export const dynamic = "force-dynamic";
const pick = (v: string | null, ok: string[]) => (v && ok.includes(v) ? v : undefined);

export function GET(req: Request) {
  return handle(async () => {
    const p = new URL(req.url).searchParams;
    const range = p.get("range");
    const agent = p.get("agent");
    return listFindings({
      range: isRange(range) ? range : "7d",
      site: p.get("site"),
      agent: agent && /^[a-z][a-z0-9_]{1,39}$/.test(agent) ? agent : undefined,
      status: pick(p.get("status"), ["on_track", "behind", "ahead", "not_measured"]),
      verification: pick(p.get("verification"), ["unverified", "confirmed", "disputed"]),
      search: p.get("q")?.trim() || undefined,
      page: Math.max(1, Math.min(1000, Number(p.get("page")) || 1)),
    });
  });
}

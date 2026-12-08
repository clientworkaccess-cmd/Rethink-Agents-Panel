import Analytics from "@/components/analytics/Analytics";

const VIEWS = ["sites", "outliers", "calls", "agents", "findings", "allcalls"] as const;
type View = (typeof VIEWS)[number];

export default async function AnalyticsPage({ searchParams }: { searchParams: Promise<{ range?: string; site?: string; view?: string }> }) {
  const p = await searchParams;
  const range = p.range === "28d" || p.range === "84d" ? p.range : "7d";
  const site = p.site && /^[A-Za-z0-9_-]{1,64}$/.test(p.site) ? p.site : null;
  const view: View = (VIEWS as readonly string[]).includes(p.view ?? "") ? (p.view as View) : "sites";
  return <Analytics initial={{ range, site, view }} />;
}

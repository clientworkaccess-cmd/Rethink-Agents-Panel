"use client";
// Small SVG charts for the Analytics tab. Colours come from the token layer only.
import { fmtDay } from "@/lib/time";

/** A short line with the last point marked. `baseline` draws the normal level as a dashed line. */
export function MiniLine({ values, baseline, tone = "var(--chart-1)", width = 120, height = 32 }: { values: number[]; baseline?: number | null; tone?: string; width?: number; height?: number }) {
  if (values.length < 2) return <span className="text-xs">Not enough history yet</span>;
  const all = baseline != null ? [...values, baseline] : values;
  const max = Math.max(...all, 1);
  const min = Math.min(...all, 0);
  const y = (v: number) => height - 3 - ((v - min) / (max - min || 1)) * (height - 6);
  const step = width / (values.length - 1);
  const pts = values.map((v, i) => `${i * step},${y(v)}`).join(" ");
  const last = values[values.length - 1];
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden className="shrink-0 overflow-visible">
      {baseline != null && <line x1="0" x2={width} y1={y(baseline)} y2={y(baseline)} stroke="var(--muted-foreground)" strokeDasharray="3 3" strokeWidth="1" />}
      <polyline points={pts} fill="none" stroke={tone} strokeWidth="1.6" strokeLinejoin="round" strokeLinecap="round" />
      <circle cx={width} cy={y(last)} r="2.6" fill={tone} />
    </svg>
  );
}

const SERIES = ["var(--chart-1)", "var(--chart-2)", "var(--status-done)", "var(--status-waiting)"];

function Legend({ items }: { items: { label: React.ReactNode; color: string }[] }) {
  return (
    <div className="flex flex-wrap gap-4 text-xs">
      {items.map((it, i) => (
        <span key={i} className="inline-flex items-center gap-1.5">
          <svg width="10" height="10" aria-hidden>
            <circle cx="5" cy="5" r="4" fill={it.color} />
          </svg>
          {it.label}
        </span>
      ))}
    </div>
  );
}

/** One line per series over shared week labels. Values on a 0–10 scale. */
export function WeeklyLines({ weeks, series }: { weeks: string[]; series: { name: string; values: (number | null)[] }[] }) {
  const W = 560;
  const H = 160;
  const pad = { l: 24, r: 8, t: 8, b: 20 };
  const x = (i: number) => pad.l + (i * (W - pad.l - pad.r)) / Math.max(1, weeks.length - 1);
  const y = (v: number) => pad.t + (1 - v / 10) * (H - pad.t - pad.b);
  const label = fmtDay;
  return (
    <div className="flex flex-col gap-2">
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label="Average score by week">
        {[0, 5, 10].map((v) => (
          <g key={v}>
            <line x1={pad.l} x2={W - pad.r} y1={y(v)} y2={y(v)} stroke="var(--chart-grid)" strokeWidth="1" />
            <text x={pad.l - 6} y={y(v) + 4} textAnchor="end" fontSize="10" fill="var(--muted-foreground)">
              {v}
            </text>
          </g>
        ))}
        {weeks.map((w, i) => (
          <text key={w} x={x(i)} y={H - 4} textAnchor="middle" fontSize="10" fill="var(--muted-foreground)">
            {label(w)}
          </text>
        ))}
        {series.map((s, si) => {
          const pts = s.values.map((v, i) => (v == null ? null : `${x(i)},${y(v)}`)).filter(Boolean);
          return pts.length === 1 ? (
            <circle key={s.name} cx={pts[0]!.split(",")[0]} cy={pts[0]!.split(",")[1]} r="3" fill={SERIES[si % SERIES.length]} />
          ) : (
            <polyline key={s.name} points={pts.join(" ")} fill="none" stroke={SERIES[si % SERIES.length]} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
          );
        })}
      </svg>
      <Legend items={series.map((s, si) => ({ label: s.name, color: SERIES[si % SERIES.length] }))} />
    </div>
  );
}

/** One horizontal bar split into good / OK / poor. */
export function BandBar({ good, ok, poor }: { good: number; ok: number; poor: number }) {
  const total = good + ok + poor;
  if (!total) return <p className="text-sm">No scored conversations in this period.</p>;
  const parts = [
    { n: good, label: "Good (8–10)", color: "var(--status-working)" },
    { n: ok, label: "OK (5–7)", color: "var(--status-waiting)" },
    { n: poor, label: "Poor (0–4)", color: "var(--status-error)" },
  ];
  let x = 0;
  return (
    <div className="flex flex-col gap-2">
      <svg viewBox="0 0 100 6" preserveAspectRatio="none" className="h-3 w-full overflow-hidden rounded-md" role="img" aria-label={parts.map((p) => `${p.label}: ${p.n}`).join(", ")}>
        {parts.map((p) => {
          const w = (p.n / total) * 100;
          const el = <rect key={p.label} x={x} y="0" width={w} height="6" fill={p.color} />;
          x += w;
          return el;
        })}
      </svg>
      <Legend items={parts.map((p) => ({ label: <>{p.label}: <span className="font-mono tabular-nums text-foreground">{p.n}</span></>, color: p.color }))} />
    </div>
  );
}

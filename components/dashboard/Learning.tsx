"use client";
// Dashboard: "Is it learning?" One line per manager: the share of its checked findings the CRO marked wrong,
// week by week. Going down means the agents are learning.
import { useEffect, useState } from "react";
import { api } from "@/lib/client";
import type { Learning as LearningData } from "@/lib/cro-types";
import { Card, Loading, SectionLabel } from "../ui";
import { Sparkline } from "./charts";

const pct = (p: { checked: number; disputed: number } | null) => (p && p.checked ? Math.round((p.disputed / p.checked) * 100) : null);

export default function Learning() {
  const [data, setData] = useState<LearningData | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    api<LearningData>("/api/learning").then(setData, () => setFailed(true));
  }, []);

  if (failed) return null;
  return (
    <section aria-label="Is it learning" className="flex flex-col gap-3">
      <div className="flex items-baseline gap-3">
        <SectionLabel as="h2">Mistakes per agent</SectionLabel>
        <span className="text-xs">Share of findings the CRO marked wrong, by week. Lower is better.</span>
      </div>
      <Card className="p-4">
        {!data ? (
          <Loading compact />
        ) : data.weeks.length === 0 ? (
          <p className="text-sm">No checked findings yet.</p>
        ) : (
          <ul className="grid gap-4 sm:grid-cols-3">
            {data.managers.map((m) => {
              const values = m.points.map(pct).filter((v): v is number => v !== null);
              const last = values.at(-1);
              return (
                <li key={m.key} className="flex items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-semibold text-foreground">{m.name}</p>
                    <p className="font-mono text-xs tabular-nums">{last === undefined ? "No data" : `${last}% last week`}</p>
                  </div>
                  {values.length > 1 && <Sparkline values={values} />}
                </li>
              );
            })}
          </ul>
        )}
      </Card>
    </section>
  );
}

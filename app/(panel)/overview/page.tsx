import { Suspense } from "react";
import Dashboard from "@/components/dashboard/Dashboard";

export default function OverviewPage() {
  return (
    <Suspense>
      <Dashboard />
    </Suspense>
  );
}

// The readout email links here (DASHBOARD_URL/readouts/<week_end>/feedback): open the Feedback tab on that week.
import { redirect } from "next/navigation";

export default async function ReadoutFeedbackLink({ params }: { params: Promise<{ week: string }> }) {
  const { week } = await params;
  redirect(/^\d{4}-\d{2}-\d{2}$/.test(week) ? `/feedback?week=${week}` : "/feedback");
}

import Feedback from "@/components/feedback/Feedback";

export default async function FeedbackPage({ searchParams }: { searchParams: Promise<{ week?: string }> }) {
  const { week } = await searchParams;
  return <Feedback initialWeek={week && /^\d{4}-\d{2}-\d{2}$/.test(week) ? week : null} />;
}

// Feedback tab: the list of sent weekly readouts, newest first, with how much feedback each has.
import { handle } from "@/lib/api";
import { croMock, listReadouts } from "@/lib/cro";

export const dynamic = "force-dynamic";

export function GET() {
  return handle(async () => ({ readouts: await listReadouts(), mock: croMock() }));
}

import { createCalendarAdapter } from "@/lib/adapters";
import { createRescheduleHandler } from "@/lib/recovery/rescheduleHandler";
import { createJsonRepository } from "@/lib/repository";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request): Promise<Response> {
  const handler = createRescheduleHandler({
    repo: createJsonRepository(),
    calendar: createCalendarAdapter(),
  });
  return handler(request);
}

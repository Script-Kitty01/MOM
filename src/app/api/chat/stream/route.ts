import { createFastBrainAdapter } from "@/lib/adapters";
import { createChatStreamHandler } from "@/lib/chat";
import { createJsonRepository } from "@/lib/repository";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request): Promise<Response> {
  const handler = createChatStreamHandler({
    repo: createJsonRepository(),
    fastBrain: createFastBrainAdapter(),
  });
  return handler(request);
}

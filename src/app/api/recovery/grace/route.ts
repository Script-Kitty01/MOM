import { createGraceHandler } from "@/lib/recovery/graceHandler";
import { createJsonRepository } from "@/lib/repository";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request): Promise<Response> {
  const handler = createGraceHandler({
    repo: createJsonRepository(),
  });
  return handler(request);
}

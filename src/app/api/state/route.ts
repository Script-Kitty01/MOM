import { loadOrCreateRulebookState } from "@/lib/chat";
import { serializeHudState } from "@/lib/recovery";
import { createJsonRepository } from "@/lib/repository";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(): Promise<Response> {
  const nowMs = Date.now();
  const repo = createJsonRepository();
  const state = await loadOrCreateRulebookState(repo, nowMs);
  return Response.json(serializeHudState(state, nowMs));
}

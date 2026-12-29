import { loadOrCreateRulebookState } from "@/lib/chat";
import { readActiveRulesShelf, readProofRubricsShelf } from "@/lib/memory";
import { createJsonRepository } from "@/lib/repository";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(): Promise<Response> {
  const repo = createJsonRepository();
  const state = await loadOrCreateRulebookState(repo, Date.now());
  return Response.json({
    checkInId: state.checkInId,
    taskTitle: state.taskTitle,
    status: state.status,
    deadlineMs: state.deadlineMs,
    streak: state.streak,
    ladderStep: state.ladderStep,
    shelves: {
      activeRules: readActiveRulesShelf(state),
      proofRubrics: readProofRubricsShelf(state),
      ledgerCount: state.patternLedger.length,
    },
  });
}

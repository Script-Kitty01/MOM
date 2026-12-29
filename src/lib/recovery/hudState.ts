import { readActiveRulesShelf, readProofRubricsShelf } from "@/lib/memory";
import { getGraceAvailability, type RulebookState } from "@/lib/rulebook";

export function serializeHudState(state: RulebookState, nowMs: number) {
  const { graceTokensRemaining, graceSuspended, graceEligible } =
    getGraceAvailability(state, nowMs);
  return {
    checkInId: state.checkInId,
    taskTitle: state.taskTitle,
    status: state.status,
    deadlineMs: state.deadlineMs,
    streak: state.streak,
    ladderStep: state.ladderStep,
    returnCheckInMs: state.returnCheckInMs,
    graceTokensRemaining,
    graceSuspended,
    graceEligible,
    shelves: {
      activeRules: readActiveRulesShelf(state),
      proofRubrics: readProofRubricsShelf(state),
      ledgerCount: state.patternLedger.length,
    },
  };
}

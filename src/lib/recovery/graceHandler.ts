import { loadOrCreateRulebookState } from "@/lib/chat";
import { readActiveRulesShelf, readProofRubricsShelf } from "@/lib/memory";
import type { RulebookRepository } from "@/lib/repository";
import {
  GRACE_COOLDOWN_MS,
  transitionRulebook,
  type RulebookState,
} from "@/lib/rulebook";

export const NEXT_DAY_MS = 24 * 60 * 60 * 1000;

export function getGraceAvailability(state: RulebookState, nowMs: number) {
  const recentTokens = state.graceTokensUsedAtMs.filter(
    (ts) => nowMs - ts < GRACE_COOLDOWN_MS,
  );
  const graceTokensRemaining = Math.max(0, 1 - recentTokens.length);
  const suspended =
    state.ladderStep === "GRACE_SUSPENDED" ||
    state.ladderStep === "ALERT_ESCALATED";
  const graceEligible =
    state.status === "WAITING_WINDOW" && !suspended && graceTokensRemaining > 0;
  return { graceTokensRemaining, graceEligible };
}

export function serializeHudState(state: RulebookState, nowMs: number) {
  const { graceTokensRemaining, graceEligible } = getGraceAvailability(
    state,
    nowMs,
  );
  return {
    checkInId: state.checkInId,
    taskTitle: state.taskTitle,
    status: state.status,
    deadlineMs: state.deadlineMs,
    streak: state.streak,
    ladderStep: state.ladderStep,
    returnCheckInMs: state.returnCheckInMs,
    graceTokensRemaining,
    graceEligible,
    shelves: {
      activeRules: readActiveRulesShelf(state),
      proofRubrics: readProofRubricsShelf(state),
      ledgerCount: state.patternLedger.length,
    },
  };
}

export interface GraceHandlerDeps {
  repo: RulebookRepository;
  now?: () => number;
}

interface GraceRequestBody {
  reason?: unknown;
}

export function createGraceHandler(deps: GraceHandlerDeps) {
  const now = deps.now ?? (() => Date.now());

  return async function handleGrace(request: Request): Promise<Response> {
    let body: GraceRequestBody;
    try {
      body = (await request.json()) as GraceRequestBody;
    } catch {
      return Response.json({ error: "Invalid JSON body." }, { status: 400 });
    }

    const reason = typeof body.reason === "string" ? body.reason.trim() : "";
    if (!reason) {
      return Response.json(
        { error: "Reason must be a non-empty string." },
        { status: 400 },
      );
    }

    const nowMs = now();
    const currentState = await loadOrCreateRulebookState(deps.repo, nowMs);
    const returnCheckInMs = nowMs + NEXT_DAY_MS;
    const transition = transitionRulebook(
      currentState,
      {
        type: "REQUEST_GRACE",
        reason,
        returnCheckInMs,
      },
      nowMs,
    );

    if (transition.state !== currentState) {
      await deps.repo.save(transition.state);
    }

    const serialized = serializeHudState(transition.state, nowMs);
    if (transition.rejected) {
      return Response.json(
        {
          accepted: false,
          rejected: true,
          rejectedReason: transition.rejectedReason ?? "Grace Paused denied.",
          state: serialized,
        },
        { status: 409 },
      );
    }

    return Response.json({
      accepted: true,
      rejected: false,
      returnCheckInMs: transition.state.returnCheckInMs,
      state: serialized,
    });
  };
}

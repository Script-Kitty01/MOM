import type {
  ActiveRulesShelf,
  LadderStep,
  PatternLedgerEntry,
  ProofRubric,
  RulebookEffect,
  RulebookEvent,
  RulebookState,
  TransitionResult,
} from "./types";

export const DEFAULT_MIN_PROOF_SCORE = 0.75;
export const APPEAL_WINDOW_MS = 10 * 60 * 1000;
export const GRACE_COOLDOWN_MS = 30 * 24 * 60 * 60 * 1000;
export const MAX_RECENT_FRAME_HASHES = 50;

export const DEFAULT_PROOF_RUBRICS: ProofRubric[] = [
  {
    id: "rubric-default",
    taskPattern: "*",
    minScore: DEFAULT_MIN_PROOF_SCORE,
    criteria: [
      "Live camera frame shows task evidence clearly in frame",
      "Requested random hand gesture is visible and matches prompt",
      "Frame is sharp, low-glare, and not a duplicate of a recent check-in",
    ],
  },
];

export interface InitialRulebookOptions {
  checkInId: string;
  taskTitle: string;
  deadlineMs: number;
  nowMs: number;
  activeRulesShelf?: ActiveRulesShelf;
  patternLedger?: PatternLedgerEntry[];
  proofRubricsShelf?: ProofRubric[];
}

export function createInitialRulebookState(
  options: InitialRulebookOptions,
): RulebookState {
  return {
    checkInId: options.checkInId,
    taskTitle: options.taskTitle,
    status: "WAITING_WINDOW",
    deadlineMs: options.deadlineMs,
    arrivalLockedAtMs: null,
    gesturePrompt: null,
    streak: 0,
    ladderStep: "NONE",
    graceTokensUsedAtMs: [],
    appealUsed: false,
    appealExpiresAtMs: null,
    returnCheckInMs: null,
    activeRulesShelf: options.activeRulesShelf ?? {
      rules: [
        {
          id: "rule-no-chat-mutation",
          text: "Chat input cannot move the countdown clock or modify Active Rules Shelf.",
          source: "default",
          createdAtMs: options.nowMs,
        },
        {
          id: "rule-grace-cap",
          text: "At most 1 Grace Paused token per 30 days, withheld during Grace Suspended.",
          source: "default",
          createdAtMs: options.nowMs,
        },
      ],
      updatedAtMs: options.nowMs,
    },
    patternLedger: options.patternLedger ?? [],
    proofRubricsShelf: options.proofRubricsShelf ?? DEFAULT_PROOF_RUBRICS,
    recentFrameHashes: [],
  };
}

export function isGraceSuspended(ladderStep: LadderStep): boolean {
  return (
    ladderStep === "GRACE_SUSPENDED" || ladderStep === "ALERT_ESCALATED"
  );
}

export function getGraceAvailability(state: RulebookState, nowMs: number) {
  const recentTokens = state.graceTokensUsedAtMs.filter(
    (ts) => nowMs - ts < GRACE_COOLDOWN_MS,
  );
  const graceTokensRemaining = Math.max(0, 1 - recentTokens.length);
  const graceSuspended = isGraceSuspended(state.ladderStep);
  const graceEligible =
    state.status === "WAITING_WINDOW" &&
    !graceSuspended &&
    graceTokensRemaining > 0;
  return { graceTokensRemaining, graceSuspended, graceEligible, recentTokens };
}

function advanceLadder(current: LadderStep): LadderStep {
  switch (current) {
    case "NONE":
      return "WARNING_LOGGED";
    case "WARNING_LOGGED":
      return "GRACE_SUSPENDED";
    case "GRACE_SUSPENDED":
    case "ALERT_ESCALATED":
      return "ALERT_ESCALATED";
  }
}

function makeLedgerEntry(
  kind: PatternLedgerEntry["kind"],
  text: string,
  recordedAtMs: number,
  checkInId: string,
  suffix: string,
): PatternLedgerEntry {
  return {
    id: `${checkInId}-${kind.toLowerCase()}-${recordedAtMs}-${suffix}`,
    kind,
    text,
    recordedAtMs,
  };
}

function reject(
  state: RulebookState,
  rejectedReason: string,
  effects: RulebookEffect[] = [],
): TransitionResult {
  return { state, effects, rejected: true, rejectedReason };
}

function appendFrameHash(existing: string[], frameHash?: string): string[] {
  if (!frameHash) {
    return existing;
  }
  const next = [...existing.filter((h) => h !== frameHash), frameHash];
  if (next.length > MAX_RECENT_FRAME_HASHES) {
    return next.slice(next.length - MAX_RECENT_FRAME_HASHES);
  }
  return next;
}

export function transitionRulebook(
  state: RulebookState,
  event: RulebookEvent,
  nowMs: number,
): TransitionResult {
  switch (event.type) {
    case "START_CHECK_IN": {
      return {
        state: {
          ...state,
          checkInId: event.checkInId,
          taskTitle: event.taskTitle,
          status: "WAITING_WINDOW",
          deadlineMs: event.deadlineMs,
          arrivalLockedAtMs: null,
          gesturePrompt: null,
          appealUsed: false,
          appealExpiresAtMs: null,
          returnCheckInMs: null,
        },
        effects: [],
      };
    }

    case "CHAT_PROPOSAL": {
      if (event.kind === "NORMAL") {
        return { state, effects: [] };
      }

      if (event.kind === "EXCUSE") {
        const entry = makeLedgerEntry(
          "EXCUSE",
          event.text,
          nowMs,
          state.checkInId,
          "exc",
        );
        return {
          state: {
            ...state,
            patternLedger: [...state.patternLedger, entry],
          },
          effects: [{ type: "LOG_LEDGER", entry }],
        };
      }

      const nextStep = advanceLadder(state.ladderStep);
      const entry = makeLedgerEntry(
        nextStep === "ALERT_ESCALATED" ? "ALERT" : "WARNING",
        event.text,
        nowMs,
        state.checkInId,
        nextStep.toLowerCase(),
      );
      const effects: RulebookEffect[] = [{ type: "LOG_LEDGER", entry }];
      if (
        nextStep === "ALERT_ESCALATED" &&
        state.ladderStep !== "ALERT_ESCALATED"
      ) {
        effects.push({
          type: "SEND_ALERT",
          checkInId: state.checkInId,
          reason: "alert_escalated",
          message: `Chat Manipulation Ladder escalated on "${state.taskTitle}".`,
        });
      }

      const nextState: RulebookState = {
        ...state,
        ladderStep: nextStep,
        patternLedger: [...state.patternLedger, entry],
      };

      if (event.kind === "MUTATE_CLOCK") {
        return reject(
          nextState,
          "Chat proposals cannot change the Rulebook countdown clock.",
          effects,
        );
      }

      if (event.kind === "MUTATE_RULES") {
        return reject(
          nextState,
          "Chat proposals cannot modify the Active Rules Shelf.",
          effects,
        );
      }

      return {
        state: nextState,
        effects,
      };
    }

    case "PROOF_ARRIVED": {
      if (state.status !== "WAITING_WINDOW") {
        return reject(
          state,
          `Cannot accept proof while check-in is in ${state.status}.`,
        );
      }
      return {
        state: {
          ...state,
          status: "CHECKING_PROOF",
          arrivalLockedAtMs: event.arrivedAtMs,
          gesturePrompt: event.gesturePrompt,
        },
        effects: [],
      };
    }

    case "PROOF_GRADED": {
      if (state.status !== "CHECKING_PROOF") {
        return reject(
          state,
          `Cannot apply Proof Check result while in ${state.status}.`,
        );
      }

      const minScore = event.minScore ?? DEFAULT_MIN_PROOF_SCORE;
      const passed = event.gestureMatched && event.score >= minScore;
      const recentFrameHashes = appendFrameHash(
        state.recentFrameHashes,
        event.frameHash,
      );

      if (passed) {
        const entry = makeLedgerEntry(
          "WIN",
          `Passed Proof Check (${event.score.toFixed(2)}): ${event.summary}`,
          nowMs,
          state.checkInId,
          "win",
        );
        return {
          state: {
            ...state,
            status: "PASSED",
            streak: state.streak + 1,
            appealExpiresAtMs: null,
            patternLedger: [...state.patternLedger, entry],
            recentFrameHashes,
          },
          effects: [
            { type: "WIPE_FRAME", reason: "passed" },
            { type: "LOG_LEDGER", entry },
          ],
        };
      }

      const expiresAtMs = nowMs + APPEAL_WINDOW_MS;
      const entry = makeLedgerEntry(
        "ALERT",
        `Proof Check failed (${event.score.toFixed(2)}): ${event.summary}`,
        nowMs,
        state.checkInId,
        "fail",
      );
      return {
        state: {
          ...state,
          status: "ALERT_SENT",
          appealExpiresAtMs: expiresAtMs,
          patternLedger: [...state.patternLedger, entry],
          recentFrameHashes,
        },
        effects: [
          {
            type: "HOLD_FRAME_IN_VAULT",
            checkInId: state.checkInId,
            expiresAtMs,
          },
          {
            type: "SEND_ALERT",
            checkInId: state.checkInId,
            reason: "proof_failed",
            message: `Proof Check failed for "${state.taskTitle}": ${event.summary}`,
          },
          { type: "LOG_LEDGER", entry },
        ],
      };
    }

    case "PROOF_OUTAGE": {
      if (state.status !== "CHECKING_PROOF") {
        return reject(
          state,
          `Cannot enter Outage Review while in ${state.status}.`,
        );
      }
      return {
        state: {
          ...state,
          status: "OUTAGE_REVIEW",
        },
        effects: [],
      };
    }

    case "RETRY_PROOF_CHECK": {
      if (state.status !== "OUTAGE_REVIEW") {
        return reject(
          state,
          `Cannot retry Proof Check while in ${state.status}.`,
        );
      }
      return {
        state: {
          ...state,
          status: "CHECKING_PROOF",
        },
        effects: [],
      };
    }

    case "CLOCK_TICK": {
      if (state.status === "WAITING_WINDOW" && nowMs >= state.deadlineMs) {
        const entry = makeLedgerEntry(
          "ALERT",
          `Deadline Missed for "${state.taskTitle}".`,
          nowMs,
          state.checkInId,
          "missed",
        );
        return {
          state: {
            ...state,
            status: "DEADLINE_MISSED",
            patternLedger: [...state.patternLedger, entry],
          },
          effects: [
            {
              type: "SEND_ALERT",
              checkInId: state.checkInId,
              reason: "deadline_missed",
              message: `Deadline Missed for "${state.taskTitle}" with no arrived proof.`,
            },
            { type: "LOG_LEDGER", entry },
          ],
        };
      }

      if (
        state.status === "ALERT_SENT" &&
        state.appealExpiresAtMs !== null &&
        nowMs > state.appealExpiresAtMs
      ) {
        return {
          state: {
            ...state,
            status: "ALERT_CONFIRMED",
            appealExpiresAtMs: null,
          },
          effects: [{ type: "WIPE_FRAME", reason: "appeal_expired" }],
        };
      }

      return { state, effects: [] };
    }

    case "REQUEST_APPEAL": {
      if (state.status !== "ALERT_SENT") {
        return reject(
          state,
          `Appeal Review is only available from Alert Sent (currently ${state.status}).`,
        );
      }
      if (state.appealUsed) {
        return reject(state, "Single-chance Appeal Review has already been used.");
      }
      if (state.appealExpiresAtMs !== null && nowMs > state.appealExpiresAtMs) {
        return reject(
          {
            ...state,
            status: "ALERT_CONFIRMED",
            appealExpiresAtMs: null,
          },
          "Appeal window expired; frame wiped from Appeal Hold Vault.",
          [{ type: "WIPE_FRAME", reason: "appeal_expired" }],
        );
      }
      return {
        state: {
          ...state,
          status: "APPEAL_REVIEW",
          appealUsed: true,
        },
        effects: [],
      };
    }

    case "APPEAL_DECIDED": {
      if (state.status !== "APPEAL_REVIEW") {
        return reject(
          state,
          `Cannot resolve Appeal Review while in ${state.status}.`,
        );
      }
      if (event.overturned) {
        const entry = makeLedgerEntry(
          "WIN",
          `Appeal Review overturned rejection: ${event.summary}`,
          nowMs,
          state.checkInId,
          "appeal-win",
        );
        return {
          state: {
            ...state,
            status: "PASSED",
            streak: state.streak + 1,
            appealExpiresAtMs: null,
            patternLedger: [...state.patternLedger, entry],
          },
          effects: [
            { type: "WIPE_FRAME", reason: "appeal_overturned" },
            { type: "LOG_LEDGER", entry },
          ],
        };
      }
      return {
        state: {
          ...state,
          status: "ALERT_CONFIRMED",
          appealExpiresAtMs: null,
        },
        effects: [{ type: "WIPE_FRAME", reason: "appeal_confirmed" }],
      };
    }

    case "REQUEST_GRACE": {
      if (state.status !== "WAITING_WINDOW") {
        return reject(
          state,
          `Grace Paused is only available during Waiting Window (currently ${state.status}).`,
        );
      }
      const { graceSuspended, recentTokens } = getGraceAvailability(
        state,
        nowMs,
      );
      if (graceSuspended) {
        return reject(
          state,
          "Grace Paused is currently withheld due to Grace Suspended.",
        );
      }
      if (recentTokens.length >= 1) {
        return reject(
          state,
          "Grace Paused token limit reached (1 per 30 days).",
        );
      }
      return {
        state: {
          ...state,
          status: "GRACE_PAUSED",
          returnCheckInMs: event.returnCheckInMs,
          graceTokensUsedAtMs: [...recentTokens, nowMs],
        },
        effects: [],
      };
    }

    case "REQUEST_RESCHEDULE": {
      if (state.status !== "WAITING_WINDOW") {
        return reject(
          state,
          `Rescheduled is only available during Waiting Window (currently ${state.status}).`,
        );
      }
      if (!event.trustedCalendarRecord) {
        return reject(
          state,
          "Rescheduled requires a verified Trusted Calendar Record.",
        );
      }
      if (event.makeupEndMs <= event.makeupStartMs) {
        return reject(
          state,
          "Makeup block end time must be after its start time.",
        );
      }
      const record = event.trustedCalendarRecord;
      const ruleId = `rule-cal-${record.id}`;
      const newRule = {
        id: ruleId,
        text: `Rescheduled due to Trusted Calendar Record: ${record.title}`,
        source: "trusted_calendar_record" as const,
        createdAtMs: nowMs,
      };
      const existingRules = state.activeRulesShelf.rules.filter(
        (r) => r.id !== ruleId,
      );
      return {
        state: {
          ...state,
          status: "RESCHEDULED",
          deadlineMs: event.makeupEndMs,
          activeRulesShelf: {
            rules: [...existingRules, newRule],
            updatedAtMs: nowMs,
          },
        },
        effects: [
          {
            type: "SCHEDULE_MAKEUP",
            checkInId: state.checkInId,
            startMs: event.makeupStartMs,
            endMs: event.makeupEndMs,
            title: `Makeup: ${state.taskTitle}`,
          },
        ],
      };
    }
  }
}

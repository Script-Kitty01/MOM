export type CheckInState =
  | "WAITING_WINDOW"
  | "CHECKING_PROOF"
  | "PASSED"
  | "ALERT_SENT"
  | "APPEAL_REVIEW"
  | "ALERT_CONFIRMED"
  | "OUTAGE_REVIEW"
  | "DEADLINE_MISSED"
  | "GRACE_PAUSED"
  | "RESCHEDULED";

export type LadderStep =
  | "NONE"
  | "WARNING_LOGGED"
  | "GRACE_SUSPENDED"
  | "ALERT_ESCALATED";

export interface ActiveRule {
  id: string;
  text: string;
  source: "default" | "trusted_calendar_record";
  createdAtMs: number;
}

export interface ActiveRulesShelf {
  rules: ActiveRule[];
  updatedAtMs: number;
}

export type PatternLedgerKind = "WIN" | "WARNING" | "EXCUSE" | "ALERT";

export interface PatternLedgerEntry {
  id: string;
  kind: PatternLedgerKind;
  text: string;
  recordedAtMs: number;
}

export interface ProofRubric {
  id: string;
  taskPattern: string;
  minScore: number;
  criteria: string[];
}

export interface TrustedCalendarRecord {
  id: string;
  title: string;
  startMs: number;
  endMs: number;
  source: "google_calendar" | "fixture" | "mcp";
}

export interface RulebookState {
  checkInId: string;
  taskTitle: string;
  status: CheckInState;
  deadlineMs: number;
  arrivalLockedAtMs: number | null;
  gesturePrompt: string | null;
  streak: number;
  ladderStep: LadderStep;
  graceTokensUsedAtMs: number[];
  appealUsed: boolean;
  appealExpiresAtMs: number | null;
  returnCheckInMs: number | null;
  activeRulesShelf: ActiveRulesShelf;
  patternLedger: PatternLedgerEntry[];
  proofRubricsShelf: ProofRubric[];
  recentFrameHashes: string[];
}

export type ChatProposalKind =
  | "EXCUSE"
  | "MANIPULATION"
  | "MUTATE_CLOCK"
  | "MUTATE_RULES"
  | "NORMAL";

export type RulebookEvent =
  | {
      type: "START_CHECK_IN";
      checkInId: string;
      taskTitle: string;
      deadlineMs: number;
    }
  | {
      type: "CHAT_PROPOSAL";
      kind: ChatProposalKind;
      text: string;
      proposedDeadlineMs?: number;
      proposedRule?: string;
    }
  | {
      type: "PROOF_ARRIVED";
      arrivedAtMs: number;
      gesturePrompt: string;
    }
  | {
      type: "PROOF_GRADED";
      score: number;
      gestureMatched: boolean;
      minScore?: number;
      frameHash?: string;
      summary: string;
    }
  | {
      type: "PROOF_OUTAGE";
      reason: string;
    }
  | {
      type: "RETRY_PROOF_CHECK";
    }
  | {
      type: "CLOCK_TICK";
    }
  | {
      type: "REQUEST_APPEAL";
    }
  | {
      type: "APPEAL_DECIDED";
      overturned: boolean;
      summary: string;
    }
  | {
      type: "REQUEST_GRACE";
      reason: string;
      returnCheckInMs: number;
    }
  | {
      type: "REQUEST_RESCHEDULE";
      trustedCalendarRecord: TrustedCalendarRecord | null;
      makeupStartMs: number;
      makeupEndMs: number;
    };

export type AlertReason = "proof_failed" | "deadline_missed" | "alert_escalated";

export type RulebookEffect =
  | {
      type: "WIPE_FRAME";
      reason:
        | "passed"
        | "appeal_overturned"
        | "appeal_confirmed"
        | "appeal_expired";
    }
  | {
      type: "HOLD_FRAME_IN_VAULT";
      checkInId: string;
      expiresAtMs: number;
    }
  | {
      type: "SEND_ALERT";
      checkInId: string;
      reason: AlertReason;
      message: string;
    }
  | {
      type: "SCHEDULE_MAKEUP";
      checkInId: string;
      startMs: number;
      endMs: number;
      title: string;
    }
  | {
      type: "LOG_LEDGER";
      entry: PatternLedgerEntry;
    };

/**
 * Callers must always persist `state` and execute `effects`, even when
 * `rejected` is `true` (e.g. a rejected chat mutation can still advance the
 * Chat Manipulation Ladder and log/alert).
 */
export interface TransitionResult {
  state: RulebookState;
  effects: RulebookEffect[];
  rejected?: boolean;
  rejectedReason?: string;
}

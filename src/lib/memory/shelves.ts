import type {
  ActiveRule,
  PatternLedgerEntry,
  ProofRubric,
  RulebookState,
} from "@/lib/rulebook";

export type ReadonlyActiveRule = Readonly<ActiveRule>;
export type ReadonlyProofRubric = Readonly<
  Omit<ProofRubric, "criteria"> & { criteria: readonly string[] }
>;
export type ReadonlyPatternLedgerEntry = Readonly<PatternLedgerEntry>;

export interface MemorySnapshot {
  readonly activeRules: readonly ReadonlyActiveRule[];
  readonly relevantExcuses: readonly ReadonlyPatternLedgerEntry[];
  readonly proofRubrics: readonly ReadonlyProofRubric[];
}

const STOP_WORDS = new Set([
  "the",
  "and",
  "for",
  "that",
  "this",
  "with",
  "was",
  "are",
  "but",
  "not",
  "have",
  "from",
  "will",
  "can",
  "just",
  "too",
  "very",
  "really",
]);

function tokenize(text: string): Set<string> {
  const words = text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !STOP_WORDS.has(w));
  return new Set(words);
}

/**
 * Returns a frozen, read-only copy of the Active Rules Shelf.
 * Chat / Fast Brain callers cannot mutate the shelf or inject rules into it.
 */
export function readActiveRulesShelf(
  state: RulebookState,
): readonly ReadonlyActiveRule[] {
  return Object.freeze(
    state.activeRulesShelf.rules.map((rule) => Object.freeze({ ...rule })),
  );
}

/**
 * Returns a frozen, read-only copy of the Proof Rubrics Shelf.
 */
export function readProofRubricsShelf(
  state: RulebookState,
): readonly ReadonlyProofRubric[] {
  return Object.freeze(
    state.proofRubricsShelf.map((rubric) =>
      Object.freeze({
        ...rubric,
        criteria: Object.freeze([...rubric.criteria]),
      }),
    ),
  );
}

/**
 * Recalls relevant past EXCUSE entries from the Pattern Ledger using
 * token overlap with recency tie-breaking. Never reads Active Rules Shelf.
 */
export function recallPatternLedgerExcuses(
  state: RulebookState,
  query: string,
  limit = 3,
): readonly ReadonlyPatternLedgerEntry[] {
  const excuses = state.patternLedger.filter((entry) => entry.kind === "EXCUSE");
  if (excuses.length === 0 || limit <= 0) {
    return Object.freeze([]);
  }

  const queryTokens = tokenize(query);
  const scored = excuses.map((entry) => {
    const entryTokens = tokenize(entry.text);
    let overlap = 0;
    for (const token of queryTokens) {
      if (entryTokens.has(token)) {
        overlap += 1;
      }
    }
    return { entry, overlap };
  });

  scored.sort((a, b) => {
    if (b.overlap !== a.overlap) {
      return b.overlap - a.overlap;
    }
    return b.entry.recordedAtMs - a.entry.recordedAtMs;
  });

  return Object.freeze(
    scored.slice(0, limit).map(({ entry }) => Object.freeze({ ...entry })),
  );
}

export function buildMemorySnapshot(
  state: RulebookState,
  query: string,
  excuseLimit = 3,
): MemorySnapshot {
  return Object.freeze({
    activeRules: readActiveRulesShelf(state),
    relevantExcuses: recallPatternLedgerExcuses(state, query, excuseLimit),
    proofRubrics: readProofRubricsShelf(state),
  });
}

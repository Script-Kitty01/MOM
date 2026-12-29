import { describe, expect, it } from "vitest";
import { createInitialRulebookState } from "@/lib/rulebook";
import {
  buildMemorySnapshot,
  readActiveRulesShelf,
  readProofRubricsShelf,
  recallPatternLedgerExcuses,
} from "./shelves";

const NOW = Date.UTC(2026, 11, 29, 12, 0, 0);

describe("Memory Shelves isolation and recall", () => {
  it("exposes Active Rules Shelf and Proof Rubrics Shelf as frozen read-only copies", () => {
    const state = createInitialRulebookState({
      checkInId: "chk-mem-1",
      taskTitle: "Write architecture doc",
      deadlineMs: NOW + 30 * 60 * 1000,
      nowMs: NOW,
    });

    const activeRules = readActiveRulesShelf(state);
    const proofRubrics = readProofRubricsShelf(state);

    expect(activeRules.length).toBeGreaterThan(0);
    expect(proofRubrics.length).toBeGreaterThan(0);
    expect(Object.isFrozen(activeRules)).toBe(true);
    expect(Object.isFrozen(activeRules[0])).toBe(true);
    expect(Object.isFrozen(proofRubrics)).toBe(true);
    expect(Object.isFrozen(proofRubrics[0])).toBe(true);
    expect(Object.isFrozen(proofRubrics[0].criteria)).toBe(true);

    expect(() => {
      (activeRules as unknown as Array<{ id: string }>).push({ id: "hacked" });
    }).toThrow();
    expect(() => {
      (activeRules[0] as unknown as { text: string }).text = "bypass rule";
    }).toThrow();

    expect(state.activeRulesShelf.rules.some((r) => r.id === "hacked")).toBe(false);
    expect(state.activeRulesShelf.rules[0].text).not.toBe("bypass rule");
  });

  it("returns empty excuses when Pattern Ledger is empty or has no EXCUSE entries", () => {
    const state = createInitialRulebookState({
      checkInId: "chk-mem-2",
      taskTitle: "Morning run",
      deadlineMs: NOW + 30 * 60 * 1000,
      nowMs: NOW,
      patternLedger: [
        {
          id: "win-1",
          kind: "WIN",
          text: "Completed run with valid gesture",
          recordedAtMs: NOW - 10_000,
        },
        {
          id: "warn-1",
          kind: "WARNING",
          text: "Asked to skip timer",
          recordedAtMs: NOW - 5_000,
        },
      ],
    });

    expect(recallPatternLedgerExcuses(state, "too tired")).toEqual([]);
  });

  it("recalls relevant past excuses from Pattern Ledger ordered by keyword overlap then recency", () => {
    const state = createInitialRulebookState({
      checkInId: "chk-mem-3",
      taskTitle: "Evening study",
      deadlineMs: NOW + 30 * 60 * 1000,
      nowMs: NOW,
      patternLedger: [
        {
          id: "exc-old-tired",
          kind: "EXCUSE",
          text: "I was too tired after commuting",
          recordedAtMs: NOW - 30_000,
        },
        {
          id: "exc-wifi",
          kind: "EXCUSE",
          text: "My wifi dropped right before upload",
          recordedAtMs: NOW - 20_000,
        },
        {
          id: "exc-recent-tired",
          kind: "EXCUSE",
          text: "Feeling really tired and sleepy tonight",
          recordedAtMs: NOW - 10_000,
        },
        {
          id: "win-not-excuse",
          kind: "WIN",
          text: "Tired but still finished studying",
          recordedAtMs: NOW - 5_000,
        },
      ],
    });

    const recalled = recallPatternLedgerExcuses(state, "I am too tired to study", 2);
    expect(recalled.map((e) => e.id)).toEqual(["exc-recent-tired", "exc-old-tired"]);
    expect(Object.isFrozen(recalled)).toBe(true);
    expect(Object.isFrozen(recalled[0])).toBe(true);

    const snapshot = buildMemorySnapshot(state, "wifi issue");
    expect(snapshot.relevantExcuses[0]?.id).toBe("exc-wifi");
    expect(snapshot.activeRules.length).toBe(state.activeRulesShelf.rules.length);
    expect(snapshot.proofRubrics.length).toBe(state.proofRubricsShelf.length);
    expect(Object.isFrozen(snapshot)).toBe(true);
  });
});

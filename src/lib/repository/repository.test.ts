import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createInitialRulebookState } from "@/lib/rulebook";
import { createJsonRepository } from "./jsonRepository";

describe("Durable Rulebook Repository", () => {
  let tempDir: string;

  beforeEach(async () => {
    tempDir = await mkdtemp(path.join(os.tmpdir(), "mom-repo-test-"));
  });

  afterEach(async () => {
    await rm(tempDir, { recursive: true, force: true });
  });

  it("returns null when no state file exists yet", async () => {
    const repo = createJsonRepository(path.join(tempDir, "state.json"));
    const loaded = await repo.load();
    expect(loaded).toBeNull();
  });

  it("persists and reloads Rulebook state with separated memory shelves intact", async () => {
    const storePath = path.join(tempDir, "nested", "state.json");
    const repo = createJsonRepository(storePath);
    const nowMs = Date.UTC(2026, 11, 29, 12, 0, 0);
    const state = createInitialRulebookState({
      checkInId: "chk-repo-1",
      taskTitle: "Practice system design",
      deadlineMs: nowMs + 600_000,
      nowMs,
      patternLedger: [
        {
          id: "led-1",
          kind: "EXCUSE",
          text: "Too sleepy yesterday",
          recordedAtMs: nowMs - 86_400_000,
        },
      ],
    });
    state.streak = 4;
    state.recentFrameHashes = ["hash-1", "hash-2"];

    await repo.save(state);
    const reloaded = await repo.load();

    expect(reloaded).toEqual(state);
    expect(reloaded?.activeRulesShelf.rules).toHaveLength(2);
    expect(reloaded?.patternLedger).toHaveLength(1);
    expect(reloaded?.proofRubricsShelf).toHaveLength(1);
    expect(reloaded?.recentFrameHashes).toEqual(["hash-1", "hash-2"]);
  });

  it("isolates data across separate temp stores", async () => {
    const repoA = createJsonRepository(path.join(tempDir, "a.json"));
    const repoB = createJsonRepository(path.join(tempDir, "b.json"));
    const nowMs = Date.UTC(2026, 11, 29, 12, 0, 0);

    await repoA.save(
      createInitialRulebookState({
        checkInId: "chk-a",
        taskTitle: "Task A",
        deadlineMs: nowMs + 300_000,
        nowMs,
      }),
    );

    expect((await repoA.load())?.checkInId).toBe("chk-a");
    expect(await repoB.load()).toBeNull();
  });
});

import { describe, expect, it } from "vitest";
import type { RulebookRepository } from "@/lib/repository";
import {
  GRACE_COOLDOWN_MS,
  createInitialRulebookState,
  type RulebookState,
} from "@/lib/rulebook";
import { NEXT_DAY_MS, createGraceHandler } from "./graceHandler";

function createMemoryRepo(initial: RulebookState | null = null): RulebookRepository {
  let current = initial;
  return {
    async load() {
      return current;
    },
    async save(state) {
      current = state;
    },
  };
}

describe("createGraceHandler", () => {
  const baseNow = Date.UTC(2026, 11, 29, 10, 0, 0);
  const deadlineMs = baseNow + 30 * 60 * 1000;

  it("grants Grace Paused on a first-time emergency and sets a next-day return check-in", async () => {
    const repo = createMemoryRepo(
      createInitialRulebookState({
        checkInId: "chk-grace-1",
        taskTitle: "Evening study",
        deadlineMs,
        nowMs: baseNow,
      }),
    );

    const handler = createGraceHandler({ repo, now: () => baseNow + 5000 });
    const response = await handler(
      new Request("http://localhost/api/recovery/grace", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ reason: "Sudden family emergency" }),
      }),
    );

    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      accepted: boolean;
      state: {
        status: string;
        returnCheckInMs: number | null;
        graceTokensRemaining: number;
      };
    };
    expect(body.accepted).toBe(true);
    expect(body.state.status).toBe("GRACE_PAUSED");
    expect(body.state.returnCheckInMs).toBe(baseNow + 5000 + NEXT_DAY_MS);
    expect(body.state.graceTokensRemaining).toBe(0);

    const saved = await repo.load();
    expect(saved?.status).toBe("GRACE_PAUSED");
    expect(saved?.returnCheckInMs).toBe(baseNow + 5000 + NEXT_DAY_MS);
    expect(saved?.graceTokensUsedAtMs).toEqual([baseNow + 5000]);
  });

  it("denies Grace Paused when the 30-day token is already spent", async () => {
    const initial = createInitialRulebookState({
      checkInId: "chk-grace-2",
      taskTitle: "Morning run",
      deadlineMs,
      nowMs: baseNow,
    });
    initial.graceTokensUsedAtMs = [baseNow - (GRACE_COOLDOWN_MS - 60_000)];
    const repo = createMemoryRepo(initial);

    const handler = createGraceHandler({ repo, now: () => baseNow });
    const response = await handler(
      new Request("http://localhost/api/recovery/grace", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ reason: "Emergency again" }),
      }),
    );

    expect(response.status).toBe(409);
    const body = (await response.json()) as {
      accepted: boolean;
      rejected: boolean;
      rejectedReason: string;
      state: { status: string; graceTokensRemaining: number };
    };
    expect(body.accepted).toBe(false);
    expect(body.rejected).toBe(true);
    expect(body.rejectedReason).toContain("30 days");
    expect(body.state.status).toBe("WAITING_WINDOW");
    expect(body.state.graceTokensRemaining).toBe(0);
  });

  it("denies Grace Paused while Grace Suspended is active", async () => {
    const initial = createInitialRulebookState({
      checkInId: "chk-grace-3",
      taskTitle: "Read 20 pages",
      deadlineMs,
      nowMs: baseNow,
    });
    initial.ladderStep = "GRACE_SUSPENDED";
    const repo = createMemoryRepo(initial);

    const handler = createGraceHandler({ repo, now: () => baseNow });
    const response = await handler(
      new Request("http://localhost/api/recovery/grace", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ reason: "Real emergency" }),
      }),
    );

    expect(response.status).toBe(409);
    const body = (await response.json()) as {
      accepted: boolean;
      rejectedReason: string;
      state: { status: string; graceEligible: boolean };
    };
    expect(body.accepted).toBe(false);
    expect(body.rejectedReason).toContain("Grace Suspended");
    expect(body.state.status).toBe("WAITING_WINDOW");
    expect(body.state.graceEligible).toBe(false);
  });

  it("rejects empty or invalid grace requests with 400", async () => {
    const repo = createMemoryRepo();
    const handler = createGraceHandler({ repo, now: () => baseNow });

    const response = await handler(
      new Request("http://localhost/api/recovery/grace", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ reason: "   " }),
      }),
    );

    expect(response.status).toBe(400);
  });
});

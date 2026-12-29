import { describe, expect, it, vi } from "vitest";
import type { CalendarAdapter } from "@/lib/adapters";
import type { RulebookRepository } from "@/lib/repository";
import { createInitialRulebookState, type RulebookState } from "@/lib/rulebook";
import { createRescheduleHandler } from "./rescheduleHandler";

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

describe("createRescheduleHandler", () => {
  const baseNow = Date.UTC(2026, 11, 29, 10, 0, 0);
  const deadlineMs = baseNow + 30 * 60 * 1000;
  const makeupStartMs = baseNow + 3 * 60 * 60 * 1000;
  const makeupEndMs = makeupStartMs + 60 * 60 * 1000;

  it("enters Rescheduled, updates Active Rules Shelf, and schedules makeup when a Trusted Calendar Record is found", async () => {
    const repo = createMemoryRepo(
      createInitialRulebookState({
        checkInId: "chk-resched-1",
        taskTitle: "Algorithms lab",
        deadlineMs,
        nowMs: baseNow,
      }),
    );
    const findTrustedConflict = vi.fn().mockResolvedValue({
      id: "cal-123",
      title: "Shifted Midterm Exam",
      startMs: baseNow,
      endMs: deadlineMs,
      source: "google_calendar" as const,
    });
    const scheduleMakeup = vi.fn().mockResolvedValue({
      scheduled: true,
      eventId: "makeup-evt-123",
      mode: "live" as const,
    });
    const calendar: CalendarAdapter = {
      mode: "live",
      findTrustedConflict,
      scheduleMakeup,
    };

    const handler = createRescheduleHandler({
      repo,
      calendar,
      now: () => baseNow,
    });
    const response = await handler(
      new Request("http://localhost/api/recovery/reschedule", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ makeupStartMs, makeupEndMs }),
      }),
    );

    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      accepted: boolean;
      trustedCalendarRecord: { id: string; title: string; source: string };
      makeupReceipt: { scheduled: boolean; eventId: string };
      state: {
        status: string;
        deadlineMs: number;
        shelves: { activeRules: Array<{ text: string; source: string }> };
      };
    };
    expect(body.accepted).toBe(true);
    expect(body.trustedCalendarRecord.id).toBe("cal-123");
    expect(body.makeupReceipt).toEqual({
      scheduled: true,
      eventId: "makeup-evt-123",
      mode: "live",
    });
    expect(body.state.status).toBe("RESCHEDULED");
    expect(body.state.deadlineMs).toBe(makeupEndMs);
    expect(
      body.state.shelves.activeRules.some(
        (rule) =>
          rule.source === "trusted_calendar_record" &&
          rule.text.includes("Shifted Midterm Exam"),
      ),
    ).toBe(true);

    expect(scheduleMakeup).toHaveBeenCalledWith({
      checkInId: "chk-resched-1",
      title: "Makeup: Algorithms lab",
      startMs: makeupStartMs,
      endMs: makeupEndMs,
    });

    const saved = await repo.load();
    expect(saved?.status).toBe("RESCHEDULED");
  });

  it("rejects reschedule when no Trusted Calendar Record exists and leaves Active Rules Shelf untouched", async () => {
    const initial = createInitialRulebookState({
      checkInId: "chk-resched-2",
      taskTitle: "Algorithms lab",
      deadlineMs,
      nowMs: baseNow,
    });
    const originalRules = [...initial.activeRulesShelf.rules];
    const repo = createMemoryRepo(initial);
    const scheduleMakeup = vi.fn();
    const calendar: CalendarAdapter = {
      mode: "mock",
      findTrustedConflict: vi.fn().mockResolvedValue(null),
      scheduleMakeup,
    };

    const handler = createRescheduleHandler({
      repo,
      calendar,
      now: () => baseNow,
    });
    const response = await handler(
      new Request("http://localhost/api/recovery/reschedule", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({}),
      }),
    );

    expect(response.status).toBe(409);
    const body = (await response.json()) as {
      accepted: boolean;
      rejected: boolean;
      rejectedReason: string;
      state: { status: string; deadlineMs: number };
    };
    expect(body.accepted).toBe(false);
    expect(body.rejected).toBe(true);
    expect(body.rejectedReason).toContain("Trusted Calendar Record");
    expect(body.state.status).toBe("WAITING_WINDOW");
    expect(body.state.deadlineMs).toBe(deadlineMs);
    expect(scheduleMakeup).not.toHaveBeenCalled();

    const saved = await repo.load();
    expect(saved?.activeRulesShelf.rules).toEqual(originalRules);
  });

  it("rejects invalid makeup windows without calling scheduleMakeup", async () => {
    const repo = createMemoryRepo(
      createInitialRulebookState({
        checkInId: "chk-resched-3",
        taskTitle: "Algorithms lab",
        deadlineMs,
        nowMs: baseNow,
      }),
    );
    const scheduleMakeup = vi.fn();
    const calendar: CalendarAdapter = {
      mode: "mock",
      findTrustedConflict: vi.fn().mockResolvedValue({
        id: "cal-999",
        title: "Exam",
        startMs: baseNow,
        endMs: deadlineMs,
        source: "fixture",
      }),
      scheduleMakeup,
    };

    const handler = createRescheduleHandler({
      repo,
      calendar,
      now: () => baseNow,
    });
    const response = await handler(
      new Request("http://localhost/api/recovery/reschedule", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ makeupStartMs: makeupEndMs, makeupEndMs: makeupStartMs }),
      }),
    );

    expect(response.status).toBe(409);
    expect(scheduleMakeup).not.toHaveBeenCalled();
  });

  it("returns 502 without mutating state when calendar lookup fails", async () => {
    const repo = createMemoryRepo(
      createInitialRulebookState({
        checkInId: "chk-resched-4",
        taskTitle: "Algorithms lab",
        deadlineMs,
        nowMs: baseNow,
      }),
    );
    const calendar: CalendarAdapter = {
      mode: "live",
      findTrustedConflict: vi.fn().mockRejectedValue(new Error("Calendar down")),
      scheduleMakeup: vi.fn(),
    };

    const handler = createRescheduleHandler({
      repo,
      calendar,
      now: () => baseNow,
    });
    const response = await handler(
      new Request("http://localhost/api/recovery/reschedule", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({}),
      }),
    );

    expect(response.status).toBe(502);
    const body = (await response.json()) as { accepted: boolean; error: string };
    expect(body.accepted).toBe(false);
    expect(body.error).toContain("Calendar down");
    const saved = await repo.load();
    expect(saved?.status).toBe("WAITING_WINDOW");
  });
});

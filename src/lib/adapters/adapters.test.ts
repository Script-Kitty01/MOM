import { describe, expect, it, vi } from "vitest";
import { createAlertAdapter } from "./alert";
import { createCalendarAdapter } from "./calendar";
import { createFastBrainAdapter } from "./fastBrain";
import { createVisionAdapter } from "./vision";

describe("External Adapter Mock Fallbacks", () => {
  it("streams deterministic Fast Brain pushback when Moss credentials are missing", async () => {
    const adapter = createFastBrainAdapter({});
    expect(adapter.mode).toBe("mock");

    const chunks: string[] = [];
    for await (const chunk of adapter.streamPushback({
      message: "I am too tired today",
      taskTitle: "Morning run",
      patternLedger: [
        {
          id: "led-1",
          kind: "EXCUSE",
          text: "I was tired last Tuesday",
          recordedAtMs: 1,
        },
      ],
    })) {
      chunks.push(chunk);
    }

    const reply = chunks.join("");
    expect(chunks.length).toBeGreaterThan(0);
    expect(reply).toContain("Morning run");
    expect(reply).toContain("I was tired last Tuesday");
    expect(reply.length).toBeGreaterThan(10);
  });

  it("falls back to mock mode when Moss project env vars are whitespace-only", () => {
    const adapter = createFastBrainAdapter({
      MOSS_PROJECT_ID: "   ",
      MOSS_PROJECT_KEY: "\t",
    });
    expect(adapter.mode).toBe("mock");
  });

  it("uses @moss-js/moss client in live mode to upsert Pattern Ledger excuses and semantically recall matches", async () => {
    const addDocs = vi.fn().mockRejectedValue(
      Object.assign(new Error("Index not found"), { code: "NOT_FOUND" }),
    );
    const createIndex = vi.fn().mockResolvedValue({ jobId: "job-1", docCount: 1 });
    const loadIndex = vi.fn().mockResolvedValue(undefined);
    const query = vi.fn().mockResolvedValue({
      docs: [
        {
          id: "exc-1",
          text: "Too tired on Tuesday",
          score: 0.94,
          metadata: { kind: "EXCUSE" },
        },
      ],
    });

    const adapter = createFastBrainAdapter(
      {
        MOSS_PROJECT_ID: "9c922ca6-9e83-478c-b447-4ba4f85c6e01",
        MOSS_PROJECT_KEY: "mo_test_key",
        MOSS_INDEX_NAME: "mom-test-ledger",
      },
      {
        createClient: async () => ({
          createIndex,
          addDocs,
          loadIndex,
          query,
        }),
      },
    );
    expect(adapter.mode).toBe("live");

    const chunks: string[] = [];
    for await (const chunk of adapter.streamPushback({
      message: "Exhausted tonight",
      taskTitle: "Evening study",
      patternLedger: [
        {
          id: "exc-1",
          kind: "EXCUSE",
          text: "Too tired on Tuesday",
          recordedAtMs: 100,
        },
        {
          id: "win-1",
          kind: "WIN",
          text: "Passed Monday proof",
          recordedAtMs: 90,
        },
      ],
    })) {
      chunks.push(chunk);
    }

    expect(createIndex).toHaveBeenCalledWith(
      "mom-test-ledger",
      [
        {
          id: "exc-1",
          text: "Too tired on Tuesday",
          metadata: { kind: "EXCUSE", recordedAtMs: "100" },
        },
      ],
      { modelId: "moss-minilm" },
    );
    expect(loadIndex).toHaveBeenCalledWith("mom-test-ledger");
    expect(query).toHaveBeenCalledWith("mom-test-ledger", "Exhausted tonight", {
      topK: 3,
      filter: { field: "kind", condition: { $eq: "EXCUSE" } },
    });
    expect(chunks.join("")).toContain("Too tired on Tuesday");
    expect(chunks.join("")).toContain("Show live camera proof to pass.");
  });

  it("grades Proof Check and Appeal Review deterministically without LLM credentials", async () => {
    const adapter = createVisionAdapter({});
    expect(adapter.mode).toBe("mock");

    const grade = await adapter.gradeProof({
      imageBytes: Buffer.from("mock-valid-frame"),
      mimeType: "image/jpeg",
      gesturePrompt: "two fingers up",
      taskTitle: "Read 20 pages",
      rubricCriteria: ["Book visible", "Gesture matches"],
    });
    expect(grade.score).toBeGreaterThanOrEqual(0.75);
    expect(grade.gestureMatched).toBe(true);

    const appeal = await adapter.reviewAppeal({
      imageBytes: Buffer.from("mock-disputed-frame"),
      mimeType: "image/jpeg",
      gesturePrompt: "two fingers up",
      taskTitle: "Read 20 pages",
      priorSummary: "Low confidence lighting",
    });
    expect(typeof appeal.overturned).toBe("boolean");
    expect(appeal.summary.length).toBeGreaterThan(0);
  });

  it("records alerts cleanly without Discord webhook URL", async () => {
    const adapter = createAlertAdapter({});
    expect(adapter.mode).toBe("mock");

    const receipt = await adapter.sendAlert({
      checkInId: "chk-1",
      reason: "proof_failed",
      message: "Proof Check failed.",
    });
    expect(receipt.delivered).toBe(true);
    expect(receipt.mode).toBe("mock");
  });

  it("looks up Trusted Calendar Records and schedules makeup blocks in mock mode", async () => {
    const adapter = createCalendarAdapter({});
    expect(adapter.mode).toBe("mock");

    const nowMs = Date.UTC(2026, 11, 29, 10, 0, 0);
    const conflict = await adapter.findTrustedConflict({
      startMs: nowMs,
      endMs: nowMs + 30 * 60 * 1000,
    });
    expect(conflict).not.toBeNull();
    expect(conflict?.source).toBe("fixture");

    const scheduled = await adapter.scheduleMakeup({
      checkInId: "chk-1",
      title: "Makeup: Study",
      startMs: nowMs + 3 * 60 * 60 * 1000,
      endMs: nowMs + 4 * 60 * 60 * 1000,
    });
    expect(scheduled.scheduled).toBe(true);
    expect(scheduled.mode).toBe("mock");
  });
});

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

  it("streams live Moss /v1/chat/completions with required model, low reasoning effort, and recalled excuses", async () => {
    const ssePayload = [
      'data: {"choices":[{"delta":{"content":"Clock "}}]}\n\n',
      'data: {"choices":[{"delta":{"content":"is ticking."}}]}\n\n',
      'data: {"choices":[],"usage":{"total_tokens":12}}\n\n',
      "data: [DONE]\n\n",
    ].join("");

    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        new ReadableStream({
          start(controller) {
            controller.enqueue(new TextEncoder().encode(ssePayload));
            controller.close();
          },
        }),
        { status: 200, headers: { "content-type": "text/event-stream" } },
      ),
    );
    vi.stubGlobal("fetch", fetchMock);

    try {
      const adapter = createFastBrainAdapter({
        MOSS_API_KEY: "test-moss-key",
        MOSS_BASE_URL: "https://api.mosi.cn/v1/",
      });
      expect(adapter.mode).toBe("live");

      const chunks: string[] = [];
      for await (const chunk of adapter.streamPushback({
        message: "Too tired tonight",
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

      expect(chunks).toEqual(["Clock ", "is ticking."]);
      expect(fetchMock).toHaveBeenCalledTimes(1);

      const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
      expect(url).toBe("https://api.mosi.cn/v1/chat/completions");
      expect(init.headers).toMatchObject({
        authorization: "Bearer test-moss-key",
        "content-type": "application/json",
      });

      const body = JSON.parse(init.body as string) as {
        model: string;
        stream: boolean;
        reasoning_effort: string;
        messages: Array<{ role: string; content: string }>;
      };
      expect(body.model).toBe("nex-n2.6");
      expect(body.stream).toBe(true);
      expect(body.reasoning_effort).toBe("low");
      expect(body.messages.some((m) => m.content.includes("Too tired on Tuesday"))).toBe(
        true,
      );
      expect(body.messages.some((m) => m.content.includes("Passed Monday proof"))).toBe(
        false,
      );
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("grades Proof Check and Appeal Review deterministically without Gemini credentials", async () => {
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

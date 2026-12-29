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

  it("falls back to mock mode when calendar env vars are whitespace-only", () => {
    const adapter = createCalendarAdapter({
      GOOGLE_CALENDAR_CREDENTIALS: "   ",
      GOOGLE_CALENDAR_ID: " ",
      CALENDAR_MCP_URL: "\t",
    });
    expect(adapter.mode).toBe("mock");
  });

  it("uses Google Calendar REST API in live mode to lookup conflicts and schedule makeup blocks", async () => {
    const nowMs = Date.UTC(2026, 11, 29, 10, 0, 0);
    const conflictStartMs = nowMs + 5 * 60 * 1000;
    const conflictEndMs = nowMs + 65 * 60 * 1000;
    const makeupStartMs = nowMs + 3 * 60 * 60 * 1000;
    const makeupEndMs = makeupStartMs + 60 * 60 * 1000;

    const fetchFn = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            items: [
              {
                id: "gcal-evt-42",
                summary: "Midterm Lab Exam",
                start: { dateTime: new Date(conflictStartMs).toISOString() },
                end: { dateTime: new Date(conflictEndMs).toISOString() },
              },
            ],
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ id: "gcal-makeup-99" }), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
      );

    const adapter = createCalendarAdapter(
      {
        GOOGLE_CALENDAR_CREDENTIALS: JSON.stringify({
          access_token: "ya29.test-token",
        }),
        GOOGLE_CALENDAR_ID: "primary",
      },
      { fetchFn },
    );

    expect(adapter.mode).toBe("live");

    const conflict = await adapter.findTrustedConflict({
      startMs: nowMs,
      endMs: nowMs + 30 * 60 * 1000,
    });
    expect(conflict).toEqual({
      id: "gcal-evt-42",
      title: "Midterm Lab Exam",
      startMs: conflictStartMs,
      endMs: conflictEndMs,
      source: "google_calendar",
    });

    const [lookupUrl, lookupInit] = fetchFn.mock.calls[0];
    expect(String(lookupUrl)).toContain(
      "https://www.googleapis.com/calendar/v3/calendars/primary/events",
    );
    expect(String(lookupUrl)).toContain("singleEvents=true");
    expect((lookupInit?.headers as Record<string, string>)?.Authorization).toBe(
      "Bearer ya29.test-token",
    );

    const receipt = await adapter.scheduleMakeup({
      checkInId: "chk-1",
      title: "Makeup: Study",
      startMs: makeupStartMs,
      endMs: makeupEndMs,
    });
    expect(receipt).toEqual({
      scheduled: true,
      eventId: "gcal-makeup-99",
      mode: "live",
    });

    const [scheduleUrl, scheduleInit] = fetchFn.mock.calls[1];
    expect(String(scheduleUrl)).toBe(
      "https://www.googleapis.com/calendar/v3/calendars/primary/events",
    );
    expect(scheduleInit?.method).toBe("POST");
  });

  it("returns null from Google Calendar lookup when no overlapping event exists", async () => {
    const fetchFn = vi.fn<typeof fetch>().mockResolvedValueOnce(
      new Response(JSON.stringify({ items: [] }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );

    const adapter = createCalendarAdapter(
      {
        GOOGLE_CALENDAR_CREDENTIALS: "ya29.direct-token",
        GOOGLE_CALENDAR_ID: "study@example.com",
      },
      { fetchFn },
    );

    const conflict = await adapter.findTrustedConflict({
      startMs: Date.UTC(2026, 11, 29, 10, 0, 0),
      endMs: Date.UTC(2026, 11, 29, 10, 30, 0),
    });
    expect(conflict).toBeNull();
  });

  it("ignores Google Calendar events created after the query window starts", async () => {
    const nowMs = Date.UTC(2026, 11, 29, 10, 0, 0);
    const fetchFn = vi.fn<typeof fetch>().mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          items: [
            {
              id: "gcal-late-excuse",
              summary: "Added right now",
              created: new Date(nowMs + 5000).toISOString(),
              start: { dateTime: new Date(nowMs).toISOString() },
              end: { dateTime: new Date(nowMs + 30 * 60 * 1000).toISOString() },
            },
          ],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    );

    const adapter = createCalendarAdapter(
      {
        GOOGLE_CALENDAR_CREDENTIALS: "ya29.direct-token",
        GOOGLE_CALENDAR_ID: "primary",
      },
      { fetchFn },
    );

    const conflict = await adapter.findTrustedConflict({
      startMs: nowMs,
      endMs: nowMs + 30 * 60 * 1000,
    });
    expect(conflict).toBeNull();
  });

  it("uses MCP endpoint in live mode when CALENDAR_MCP_URL is configured", async () => {
    const nowMs = Date.UTC(2026, 11, 29, 10, 0, 0);
    const fetchFn = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            record: {
              id: "mcp-evt-7",
              title: "Advisor Meeting",
              startMs: nowMs,
              endMs: nowMs + 45 * 60 * 1000,
            },
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ eventId: "mcp-makeup-7" }), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
      );

    const adapter = createCalendarAdapter(
      { CALENDAR_MCP_URL: "https://mcp.example.com/calendar" },
      { fetchFn },
    );
    expect(adapter.mode).toBe("live");

    const conflict = await adapter.findTrustedConflict({
      startMs: nowMs,
      endMs: nowMs + 30 * 60 * 1000,
    });
    expect(conflict).toEqual({
      id: "mcp-evt-7",
      title: "Advisor Meeting",
      startMs: nowMs,
      endMs: nowMs + 45 * 60 * 1000,
      source: "mcp",
    });

    const receipt = await adapter.scheduleMakeup({
      checkInId: "chk-mcp",
      title: "Makeup: Study",
      startMs: nowMs + 2 * 60 * 60 * 1000,
      endMs: nowMs + 3 * 60 * 60 * 1000,
    });
    expect(receipt).toEqual({
      scheduled: true,
      eventId: "mcp-makeup-7",
      mode: "live",
    });
  });
});

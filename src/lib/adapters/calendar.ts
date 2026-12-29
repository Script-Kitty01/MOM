import type { TrustedCalendarRecord } from "@/lib/rulebook";

export interface ConflictQuery {
  startMs: number;
  endMs: number;
}

export interface MakeupScheduleInput {
  checkInId: string;
  title: string;
  startMs: number;
  endMs: number;
}

export interface MakeupScheduleReceipt {
  scheduled: boolean;
  eventId: string;
  mode: "live" | "mock";
}

export interface CalendarAdapter {
  mode: "live" | "mock";
  findTrustedConflict(query: ConflictQuery): Promise<TrustedCalendarRecord | null>;
  scheduleMakeup(input: MakeupScheduleInput): Promise<MakeupScheduleReceipt>;
}

export interface CalendarEnv {
  GOOGLE_CALENDAR_CREDENTIALS?: string;
  GOOGLE_CALENDAR_ID?: string;
  CALENDAR_MCP_URL?: string;
}

export function createCalendarAdapter(
  env: CalendarEnv = {
    GOOGLE_CALENDAR_CREDENTIALS: process.env.GOOGLE_CALENDAR_CREDENTIALS,
    GOOGLE_CALENDAR_ID: process.env.GOOGLE_CALENDAR_ID,
    CALENDAR_MCP_URL: process.env.CALENDAR_MCP_URL,
  },
): CalendarAdapter {
  const hasLiveConfig = Boolean(
    (env.GOOGLE_CALENDAR_CREDENTIALS && env.GOOGLE_CALENDAR_ID) ||
      env.CALENDAR_MCP_URL,
  );

  if (hasLiveConfig) {
    return {
      mode: "live",
      async findTrustedConflict() {
        throw new Error(
          "Live calendar conflict lookup is implemented in Lane A (#5); unset calendar env vars for mock mode.",
        );
      },
      async scheduleMakeup() {
        throw new Error(
          "Live calendar makeup scheduling is implemented in Lane A (#5); unset calendar env vars for mock mode.",
        );
      },
    };
  }

  return {
    mode: "mock",
    async findTrustedConflict(query) {
      return {
        id: "fixture-exam-conflict",
        title: "Shifted Midterm Exam (Trusted Calendar Record fixture)",
        startMs: query.startMs,
        endMs: query.endMs,
        source: "fixture",
      };
    },
    async scheduleMakeup(input) {
      return {
        scheduled: true,
        eventId: `mock-makeup-${input.checkInId}-${input.startMs}`,
        mode: "mock",
      };
    },
  };
}

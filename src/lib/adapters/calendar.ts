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

export interface CalendarAdapterOptions {
  fetchFn?: typeof fetch;
}

interface GoogleCalendarEvent {
  id?: string;
  summary?: string;
  status?: string;
  created?: string;
  start?: { dateTime?: string; date?: string };
  end?: { dateTime?: string; date?: string };
}

function trimOrUndefined(value?: string): string | undefined {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

function extractBearerToken(rawCredentials: string): string {
  if (rawCredentials.startsWith("{")) {
    try {
      const parsed = JSON.parse(rawCredentials) as {
        access_token?: unknown;
        token?: unknown;
      };
      if (typeof parsed.access_token === "string" && parsed.access_token.trim()) {
        return parsed.access_token.trim();
      }
      if (typeof parsed.token === "string" && parsed.token.trim()) {
        return parsed.token.trim();
      }
    } catch {
      // Fall through and treat as opaque token string.
    }
  }
  return rawCredentials;
}

function parseEventMs(value?: { dateTime?: string; date?: string }): number | null {
  const raw = value?.dateTime ?? value?.date;
  if (!raw) return null;
  const parsed = Date.parse(raw);
  return Number.isNaN(parsed) ? null : parsed;
}

function createGoogleCalendarAdapter(
  credentials: string,
  calendarId: string,
  fetchFn: typeof fetch,
): CalendarAdapter {
  const token = extractBearerToken(credentials);
  const baseUrl = `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendarId)}/events`;
  const headers: Record<string, string> = {
    Authorization: `Bearer ${token}`,
    "Content-Type": "application/json",
  };

  return {
    mode: "live",
    async findTrustedConflict(query) {
      const url = new URL(baseUrl);
      url.searchParams.set("timeMin", new Date(query.startMs).toISOString());
      url.searchParams.set("timeMax", new Date(query.endMs).toISOString());
      url.searchParams.set("singleEvents", "true");
      url.searchParams.set("orderBy", "startTime");

      const response = await fetchFn(url.toString(), { method: "GET", headers });
      if (!response.ok) {
        throw new Error(`Google Calendar lookup failed (${response.status}).`);
      }

      const payload = (await response.json()) as { items?: GoogleCalendarEvent[] };
      const event = (payload.items ?? []).find((item) => {
        if (item.status === "cancelled" || !item.id) {
          return false;
        }
        // Only treat pre-declared (prior) records as Trusted Calendar Records.
        if (item.created) {
          const createdMs = Date.parse(item.created);
          if (Number.isNaN(createdMs) || createdMs > query.startMs) {
            return false;
          }
        }
        return true;
      });
      if (!event || !event.id) {
        return null;
      }

      const startMs = parseEventMs(event.start) ?? query.startMs;
      const endMs = parseEventMs(event.end) ?? query.endMs;
      return {
        id: event.id,
        title: event.summary?.trim() || "Calendar event",
        startMs,
        endMs,
        source: "google_calendar",
      };
    },
    async scheduleMakeup(input) {
      const response = await fetchFn(baseUrl, {
        method: "POST",
        headers,
        body: JSON.stringify({
          summary: input.title,
          description: `MOM makeup block for check-in ${input.checkInId}`,
          start: { dateTime: new Date(input.startMs).toISOString() },
          end: { dateTime: new Date(input.endMs).toISOString() },
        }),
      });
      if (!response.ok) {
        throw new Error(`Google Calendar schedule failed (${response.status}).`);
      }
      const payload = (await response.json()) as { id?: string };
      return {
        scheduled: true,
        eventId: payload.id ?? `gcal-makeup-${input.checkInId}-${input.startMs}`,
        mode: "live",
      };
    },
  };
}

function createMcpCalendarAdapter(
  mcpUrl: string,
  fetchFn: typeof fetch,
): CalendarAdapter {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };

  return {
    mode: "live",
    async findTrustedConflict(query) {
      const response = await fetchFn(mcpUrl, {
        method: "POST",
        headers,
        body: JSON.stringify({ tool: "find_trusted_conflict", input: query }),
      });
      if (!response.ok) {
        throw new Error(`Calendar MCP lookup failed (${response.status}).`);
      }
      const payload = (await response.json()) as {
        record?: {
          id?: string;
          title?: string;
          startMs?: number;
          endMs?: number;
        } | null;
      };
      if (!payload.record?.id) {
        return null;
      }
      return {
        id: payload.record.id,
        title: payload.record.title?.trim() || "Calendar event",
        startMs: payload.record.startMs ?? query.startMs,
        endMs: payload.record.endMs ?? query.endMs,
        source: "mcp",
      };
    },
    async scheduleMakeup(input) {
      const response = await fetchFn(mcpUrl, {
        method: "POST",
        headers,
        body: JSON.stringify({ tool: "schedule_makeup", input }),
      });
      if (!response.ok) {
        throw new Error(`Calendar MCP schedule failed (${response.status}).`);
      }
      const payload = (await response.json()) as { eventId?: string };
      return {
        scheduled: true,
        eventId: payload.eventId ?? `mcp-makeup-${input.checkInId}-${input.startMs}`,
        mode: "live",
      };
    },
  };
}

export function createCalendarAdapter(
  env: CalendarEnv = {
    GOOGLE_CALENDAR_CREDENTIALS: process.env.GOOGLE_CALENDAR_CREDENTIALS,
    GOOGLE_CALENDAR_ID: process.env.GOOGLE_CALENDAR_ID,
    CALENDAR_MCP_URL: process.env.CALENDAR_MCP_URL,
  },
  options: CalendarAdapterOptions = {},
): CalendarAdapter {
  const fetchFn = options.fetchFn ?? fetch;
  const googleCredentials = trimOrUndefined(env.GOOGLE_CALENDAR_CREDENTIALS);
  const googleCalendarId = trimOrUndefined(env.GOOGLE_CALENDAR_ID);
  const mcpUrl = trimOrUndefined(env.CALENDAR_MCP_URL);

  if (googleCredentials && googleCalendarId) {
    return createGoogleCalendarAdapter(
      googleCredentials,
      googleCalendarId,
      fetchFn,
    );
  }

  if (mcpUrl) {
    return createMcpCalendarAdapter(mcpUrl, fetchFn);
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

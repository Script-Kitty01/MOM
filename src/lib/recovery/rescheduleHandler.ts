import type { CalendarAdapter, MakeupScheduleReceipt } from "@/lib/adapters";
import { loadOrCreateRulebookState } from "@/lib/chat";
import type { RulebookRepository } from "@/lib/repository";
import { transitionRulebook } from "@/lib/rulebook";
import { serializeHudState } from "./hudState";

export const DEFAULT_MAKEUP_OFFSET_MS = 3 * 60 * 60 * 1000;
export const DEFAULT_MAKEUP_DURATION_MS = 60 * 60 * 1000;

export interface RescheduleHandlerDeps {
  repo: RulebookRepository;
  calendar: CalendarAdapter;
  now?: () => number;
}

interface RescheduleRequestBody {
  conflictStartMs?: unknown;
  conflictEndMs?: unknown;
  makeupStartMs?: unknown;
  makeupEndMs?: unknown;
}

function asFiniteNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

export function createRescheduleHandler(deps: RescheduleHandlerDeps) {
  const now = deps.now ?? (() => Date.now());

  return async function handleReschedule(request: Request): Promise<Response> {
    let body: RescheduleRequestBody = {};
    const raw = await request.text();
    if (raw.trim().length > 0) {
      try {
        body = JSON.parse(raw) as RescheduleRequestBody;
      } catch {
        return Response.json({ error: "Invalid JSON body." }, { status: 400 });
      }
    }

    const nowMs = now();
    const currentState = await loadOrCreateRulebookState(deps.repo, nowMs);
    const conflictStartMs = asFiniteNumber(body.conflictStartMs) ?? nowMs;
    const conflictEndMs =
      asFiniteNumber(body.conflictEndMs) ?? Math.max(currentState.deadlineMs, nowMs + 1000);
    const makeupStartMs =
      asFiniteNumber(body.makeupStartMs) ?? nowMs + DEFAULT_MAKEUP_OFFSET_MS;
    const makeupEndMs =
      asFiniteNumber(body.makeupEndMs) ?? makeupStartMs + DEFAULT_MAKEUP_DURATION_MS;

    let trustedCalendarRecord;
    try {
      trustedCalendarRecord = await deps.calendar.findTrustedConflict({
        startMs: conflictStartMs,
        endMs: conflictEndMs,
      });
    } catch (err) {
      return Response.json(
        {
          accepted: false,
          rejected: true,
          error:
            err instanceof Error
              ? err.message
              : "Calendar conflict lookup failed.",
          state: serializeHudState(currentState, nowMs),
        },
        { status: 502 },
      );
    }

    const transition = transitionRulebook(
      currentState,
      {
        type: "REQUEST_RESCHEDULE",
        trustedCalendarRecord,
        makeupStartMs,
        makeupEndMs,
      },
      nowMs,
    );

    if (transition.rejected) {
      return Response.json(
        {
          accepted: false,
          rejected: true,
          rejectedReason:
            transition.rejectedReason ??
            "Rescheduled requires a verified Trusted Calendar Record.",
          trustedCalendarRecord,
          state: serializeHudState(transition.state, nowMs),
        },
        { status: 409 },
      );
    }

    let makeupReceipt: MakeupScheduleReceipt | null = null;
    for (const effect of transition.effects) {
      if (effect.type === "SCHEDULE_MAKEUP") {
        try {
          makeupReceipt = await deps.calendar.scheduleMakeup({
            checkInId: effect.checkInId,
            title: effect.title,
            startMs: effect.startMs,
            endMs: effect.endMs,
          });
        } catch (err) {
          return Response.json(
            {
              accepted: false,
              rejected: true,
              error:
                err instanceof Error
                  ? err.message
                  : "Calendar makeup scheduling failed.",
              trustedCalendarRecord,
              state: serializeHudState(currentState, nowMs),
            },
            { status: 502 },
          );
        }
      }
    }

    if (transition.state !== currentState) {
      await deps.repo.save(transition.state);
    }

    return Response.json({
      accepted: true,
      rejected: false,
      trustedCalendarRecord,
      makeupReceipt,
      state: serializeHudState(transition.state, nowMs),
    });
  };
}

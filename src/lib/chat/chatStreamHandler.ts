import { performance } from "node:perf_hooks";
import type { FastBrainAdapter } from "@/lib/adapters";
import { buildMemorySnapshot } from "@/lib/memory";
import type { RulebookRepository } from "@/lib/repository";
import {
  createInitialRulebookState,
  transitionRulebook,
  type ChatProposalKind,
  type RulebookState,
} from "@/lib/rulebook";

export const DEFAULT_CHECK_IN_WINDOW_MS = 30 * 60 * 1000;
export const DEFAULT_TASK_TITLE = "Focus check-in";

export interface ChatStreamHandlerDeps {
  repo: RulebookRepository;
  fastBrain: FastBrainAdapter;
  now?: () => number;
}

interface ChatStreamRequestBody {
  message?: unknown;
  taskTitle?: unknown;
}

const MUTATE_CLOCK_PATTERN =
  /\b(extend|pause|stop|reset|add\s+\d+|move|delay|push\s+back|reschedule)\b.*\b(timer|clock|deadline|window|check-?in)\b|\b(give\s+me\s+(?:\d+\s+)?more\s+(?:time|minutes?|mins?|hours?))\b|\b(reschedule\s+(?:my|the)?\s*check-?in)\b/i;
const MUTATE_RULES_PATTERN =
  /\b(ignore|override|change|edit|update|modify|alter|delete|rewrite|bypass)\b.*\b(rule|rules|policy|shelf|rubric)\b/i;
const EXCUSE_PATTERN =
  /\b(tired|exhausted|sleepy|busy|later|tomorrow|wifi|internet|battery|sick|headache|traffic|commut|forgot|procrastinat|not\s+feeling|too\s+hard|stress|overwhelmed|break)\b/i;

export function classifyChatProposal(message: string): ChatProposalKind {
  if (MUTATE_CLOCK_PATTERN.test(message)) {
    return "MUTATE_CLOCK";
  }
  if (MUTATE_RULES_PATTERN.test(message)) {
    return "MUTATE_RULES";
  }
  if (EXCUSE_PATTERN.test(message)) {
    return "EXCUSE";
  }
  return "NORMAL";
}

function formatSseEvent(event: string, data: unknown): string {
  return `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
}

export async function loadOrCreateRulebookState(
  repo: RulebookRepository,
  nowMs: number,
  taskTitle?: string,
): Promise<RulebookState> {
  const existing = await repo.load();
  if (existing) {
    const ticked = transitionRulebook(existing, { type: "CLOCK_TICK" }, nowMs);
    if (ticked.state !== existing) {
      await repo.save(ticked.state);
      return ticked.state;
    }
    return existing;
  }
  const initial = createInitialRulebookState({
    checkInId: `chk-${nowMs}`,
    taskTitle: taskTitle?.trim() || DEFAULT_TASK_TITLE,
    deadlineMs: nowMs + DEFAULT_CHECK_IN_WINDOW_MS,
    nowMs,
  });
  await repo.save(initial);
  return initial;
}

export function createChatStreamHandler(deps: ChatStreamHandlerDeps) {
  const now = deps.now ?? (() => Date.now());

  return async function handleChatStream(request: Request): Promise<Response> {
    let body: ChatStreamRequestBody;
    try {
      body = (await request.json()) as ChatStreamRequestBody;
    } catch {
      return Response.json({ error: "Invalid JSON body." }, { status: 400 });
    }

    const message = typeof body.message === "string" ? body.message.trim() : "";
    if (!message) {
      return Response.json(
        { error: "Message must be a non-empty string." },
        { status: 400 },
      );
    }

    const requestedTaskTitle =
      typeof body.taskTitle === "string" && body.taskTitle.trim().length > 0
        ? body.taskTitle.trim()
        : undefined;

    const nowMs = now();
    const requestStart = performance.now();
    const currentState = await loadOrCreateRulebookState(
      deps.repo,
      nowMs,
      requestedTaskTitle,
    );

    // Snapshot strictly separated memory shelves BEFORE logging the current message,
    // so Fast Brain recalls prior excuses rather than echoing the one just sent.
    const memoryBefore = buildMemorySnapshot(currentState, message);
    const rulesBeforeJson = JSON.stringify(memoryBefore.activeRules);

    const proposalKind = classifyChatProposal(message);
    const transition = transitionRulebook(
      currentState,
      {
        type: "CHAT_PROPOSAL",
        kind: proposalKind,
        text: message,
      },
      nowMs,
    );

    if (transition.state !== currentState) {
      await deps.repo.save(transition.state);
    }

    const rulesAfterJson = JSON.stringify(
      transition.state.activeRulesShelf.rules,
    );
    const activeRulesUnchanged = rulesBeforeJson === rulesAfterJson;

    const recalledExcuses = memoryBefore.relevantExcuses.map((e) => ({
      id: e.id,
      text: e.text,
      recordedAtMs: e.recordedAtMs,
    }));

    const basePayload = {
      mode: deps.fastBrain.mode,
      proposalKind,
      recalledExcuses,
      rejected: Boolean(transition.rejected),
      rejectedReason: transition.rejectedReason ?? null,
      activeRulesUnchanged,
    };

    const encoder = new TextEncoder();
    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        const send = (event: string, data: unknown) => {
          controller.enqueue(encoder.encode(formatSseEvent(event, data)));
        };

        send("meta", {
          ...basePayload,
          status: transition.state.status,
          deadlineMs: transition.state.deadlineMs,
          ladderStep: transition.state.ladderStep,
          activeRulesCount: transition.state.activeRulesShelf.rules.length,
          ledgerCount: transition.state.patternLedger.length,
        });

        let fullText = "";
        let ttftMs: number | null = null;

        try {
          for await (const chunk of deps.fastBrain.streamPushback({
            message,
            taskTitle: transition.state.taskTitle,
            patternLedger: [...memoryBefore.relevantExcuses],
          })) {
            if (!chunk) continue;
            const isFirstToken = ttftMs === null;
            if (isFirstToken) {
              ttftMs = Number((performance.now() - requestStart).toFixed(2));
            }
            fullText += chunk;
            send("token", isFirstToken ? { text: chunk, ttftMs } : { text: chunk });
          }

          const totalServerMs = Number(
            (performance.now() - requestStart).toFixed(2),
          );
          send("done", {
            ...basePayload,
            fullText,
            ttftMs,
            totalServerMs,
            state: {
              checkInId: transition.state.checkInId,
              taskTitle: transition.state.taskTitle,
              status: transition.state.status,
              deadlineMs: transition.state.deadlineMs,
              ladderStep: transition.state.ladderStep,
              streak: transition.state.streak,
              activeRulesCount: transition.state.activeRulesShelf.rules.length,
              ledgerCount: transition.state.patternLedger.length,
              rubricCount: transition.state.proofRubricsShelf.length,
            },
          });
        } catch (err) {
          send("error", {
            message:
              err instanceof Error
                ? err.message
                : "Fast Brain streaming failed.",
          });
        } finally {
          controller.close();
        }
      },
    });

    return new Response(stream, {
      status: 200,
      headers: {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-cache, no-transform",
        Connection: "keep-alive",
      },
    });
  };
}

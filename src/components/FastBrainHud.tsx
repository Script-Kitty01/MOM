"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import type {
  ActiveRule,
  ChatProposalKind,
  CheckInState,
  LadderStep,
} from "@/lib/rulebook";

interface RecalledExcuse {
  id: string;
  text: string;
  recordedAtMs: number;
}

interface ActiveRuleItem {
  id: string;
  text: string;
  source: ActiveRule["source"];
}

interface ProofRubricItem {
  id: string;
  taskPattern: string;
  minScore: number;
  criteria: string[];
}

interface HudStatePayload {
  checkInId: string;
  taskTitle: string;
  status: CheckInState;
  deadlineMs: number;
  streak: number;
  ladderStep: LadderStep;
  shelves: {
    activeRules: ActiveRuleItem[];
    proofRubrics: ProofRubricItem[];
    ledgerCount: number;
  };
}

interface ChatTurn {
  id: string;
  userMessage: string;
  assistantText: string;
  streaming: boolean;
  mode: "live" | "mock" | null;
  proposalKind: ChatProposalKind | null;
  recalledExcuses: RecalledExcuse[];
  rejected: boolean;
  rejectedReason: string | null;
  serverTtftMs: number | null;
  clientE2eRttMs: number | null;
  error: string | null;
}

const STATUS_LABELS: Record<CheckInState, string> = {
  WAITING_WINDOW: "Waiting Window",
  CHECKING_PROOF: "Checking Proof",
  PASSED: "Passed",
  ALERT_SENT: "Alert Sent",
  APPEAL_REVIEW: "Appeal Review",
  ALERT_CONFIRMED: "Alert Confirmed",
  OUTAGE_REVIEW: "Outage Review",
  DEADLINE_MISSED: "Deadline Missed",
  GRACE_PAUSED: "Grace Paused",
  RESCHEDULED: "Rescheduled",
};

const LADDER_LABELS: Record<LadderStep, string> = {
  NONE: "Clear",
  WARNING_LOGGED: "Warning Logged",
  GRACE_SUSPENDED: "Grace Suspended",
  ALERT_ESCALATED: "Alert Escalated",
};

function parseSseBlock(block: string): { event: string; data: Record<string, unknown> } | null {
  let event = "message";
  let dataRaw = "";
  for (const line of block.split("\n")) {
    if (line.startsWith("event:")) {
      event = line.slice(6).trim();
    } else if (line.startsWith("data:")) {
      dataRaw += line.slice(5).trim();
    }
  }
  if (!dataRaw) return null;
  try {
    return { event, data: JSON.parse(dataRaw) as Record<string, unknown> };
  } catch {
    return null;
  }
}

export function FastBrainHud() {
  const [hudState, setHudState] = useState<HudStatePayload | null>(null);
  const [turns, setTurns] = useState<ChatTurn[]>([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let active = true;
    fetch("/api/state")
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json() as Promise<HudStatePayload>;
      })
      .then((data) => {
        if (active) setHudState(data);
      })
      .catch((err) => {
        if (active) {
          setLoadError(err instanceof Error ? err.message : "Failed to load HUD state");
        }
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [turns]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const message = input.trim();
    if (!message || sending) return;

    const turnId = `turn-${Date.now()}`;
    const sentAt = performance.now();

    setInput("");
    setSending(true);
    setTurns((prev) => [
      ...prev,
      {
        id: turnId,
        userMessage: message,
        assistantText: "",
        streaming: true,
        mode: null,
        proposalKind: null,
        recalledExcuses: [],
        rejected: false,
        rejectedReason: null,
        serverTtftMs: null,
        clientE2eRttMs: null,
        error: null,
      },
    ]);

    const updateTurn = (updater: (turn: ChatTurn) => ChatTurn) => {
      setTurns((prev) => prev.map((t) => (t.id === turnId ? updater(t) : t)));
    };

    try {
      const response = await fetch("/api/chat/stream", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          message,
          taskTitle: hudState?.taskTitle,
        }),
      });

      if (!response.ok || !response.body) {
        throw new Error(`Chat stream failed (${response.status})`);
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let finalized = false;

      const handleBlock = (block: string) => {
        const parsed = parseSseBlock(block);
        if (!parsed) return;

        if (parsed.event === "meta") {
          const mode = parsed.data.mode === "live" ? "live" : "mock";
          const recalled = Array.isArray(parsed.data.recalledExcuses)
            ? (parsed.data.recalledExcuses as RecalledExcuse[])
            : [];
          updateTurn((turn) => ({
            ...turn,
            mode,
            proposalKind:
              typeof parsed.data.proposalKind === "string"
                ? (parsed.data.proposalKind as ChatProposalKind)
                : null,
            recalledExcuses: recalled,
            rejected: Boolean(parsed.data.rejected),
            rejectedReason:
              typeof parsed.data.rejectedReason === "string"
                ? parsed.data.rejectedReason
                : null,
          }));
        } else if (parsed.event === "token") {
          const text = typeof parsed.data.text === "string" ? parsed.data.text : "";
          const firstTtftMs =
            typeof parsed.data.ttftMs === "number" ? parsed.data.ttftMs : null;
          updateTurn((turn) => ({
            ...turn,
            assistantText: turn.assistantText + text,
            serverTtftMs: turn.serverTtftMs ?? firstTtftMs,
          }));
        } else if (parsed.event === "done") {
          finalized = true;
          const clientE2eRttMs = Number((performance.now() - sentAt).toFixed(1));
          const serverTtftMs =
            typeof parsed.data.ttftMs === "number" ? parsed.data.ttftMs : null;
          const nextState = parsed.data.state as
            | {
                taskTitle?: string;
                status?: CheckInState;
                deadlineMs?: number;
                ladderStep?: LadderStep;
                streak?: number;
                ledgerCount?: number;
              }
            | undefined;

          updateTurn((turn) => ({
            ...turn,
            streaming: false,
            serverTtftMs: turn.serverTtftMs ?? serverTtftMs,
            clientE2eRttMs,
          }));

          if (nextState) {
            setHudState((prev) =>
              prev
                ? {
                    ...prev,
                    taskTitle: nextState.taskTitle ?? prev.taskTitle,
                    status: nextState.status ?? prev.status,
                    deadlineMs: nextState.deadlineMs ?? prev.deadlineMs,
                    ladderStep: nextState.ladderStep ?? prev.ladderStep,
                    streak: nextState.streak ?? prev.streak,
                    shelves: {
                      ...prev.shelves,
                      ledgerCount: nextState.ledgerCount ?? prev.shelves.ledgerCount,
                    },
                  }
                : prev,
            );
          }
        } else if (parsed.event === "error") {
          finalized = true;
          updateTurn((turn) => ({
            ...turn,
            streaming: false,
            error:
              typeof parsed.data.message === "string"
                ? parsed.data.message
                : "Fast Brain stream error",
          }));
        }
      };

      while (true) {
        const { done, value } = await reader.read();
        if (done) {
          buffer += decoder.decode();
          if (buffer.trim().length > 0) {
            handleBlock(buffer);
          }
          break;
        }
        buffer += decoder.decode(value, { stream: true });
        const blocks = buffer.split("\n\n");
        buffer = blocks.pop() ?? "";
        for (const block of blocks) {
          handleBlock(block);
        }
      }

      if (!finalized) {
        const clientE2eRttMs = Number((performance.now() - sentAt).toFixed(1));
        updateTurn((turn) => ({
          ...turn,
          streaming: false,
          clientE2eRttMs: turn.clientE2eRttMs ?? clientE2eRttMs,
          error: turn.error ?? "Stream ended before completion.",
        }));
      }
    } catch (err) {
      updateTurn((turn) => ({
        ...turn,
        streaming: false,
        error: err instanceof Error ? err.message : "Failed to send message",
      }));
    } finally {
      setSending(false);
    }
  }

  const statusLabel = hudState
    ? (STATUS_LABELS[hudState.status] ?? hudState.status)
    : "Waiting Window";
  const ladderLabel = hudState
    ? (LADDER_LABELS[hudState.ladderStep] ?? hudState.ladderStep)
    : "Clear";

  return (
    <div className="flex flex-1 flex-col justify-between gap-4">
      <header className="space-y-1.5 border-b border-zinc-800 pb-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold tracking-[0.2em] text-amber-400 uppercase">
            MOM
          </span>
          <div className="flex items-center gap-1.5">
            {hudState && hudState.ladderStep !== "NONE" && (
              <span className="rounded-full border border-rose-500/40 bg-rose-950/60 px-2 py-0.5 text-[10px] font-medium text-rose-200">
                {ladderLabel}
              </span>
            )}
            <span className="rounded-full border border-zinc-700 bg-zinc-900 px-2.5 py-0.5 text-[11px] text-zinc-200">
              {statusLabel}
            </span>
          </div>
        </div>
        <h1 className="text-lg font-semibold tracking-tight text-zinc-100">
          {hudState?.taskTitle ?? "Fast Brain HUD"}
        </h1>
        <p className="text-xs text-zinc-400">
          AI proposes. The deterministic Rulebook owns the clock and Active Rules Shelf.
        </p>
      </header>

      <section
        aria-label="Memory shelves"
        className="grid grid-cols-3 gap-2 text-[11px]"
      >
        <div className="rounded-lg border border-zinc-800 bg-zinc-900/70 p-2.5">
          <div className="font-medium text-zinc-300">Active Rules Shelf</div>
          <div className="mt-0.5 text-base font-semibold text-zinc-100">
            {hudState?.shelves.activeRules.length ?? 0}
          </div>
          <div className="text-[10px] text-emerald-400/90">Read-only</div>
        </div>
        <div className="rounded-lg border border-zinc-800 bg-zinc-900/70 p-2.5">
          <div className="font-medium text-zinc-300">Pattern Ledger</div>
          <div className="mt-0.5 text-base font-semibold text-zinc-100">
            {hudState?.shelves.ledgerCount ?? 0}
          </div>
          <div className="text-[10px] text-amber-400/90">Excuses recalled</div>
        </div>
        <div className="rounded-lg border border-zinc-800 bg-zinc-900/70 p-2.5">
          <div className="font-medium text-zinc-300">Proof Rubrics Shelf</div>
          <div className="mt-0.5 text-base font-semibold text-zinc-100">
            {hudState?.shelves.proofRubrics.length ?? 0}
          </div>
          <div className="text-[10px] text-zinc-400">Read-only</div>
        </div>
      </section>

      <section
        aria-label="Fast Brain pushback stream"
        className="flex min-h-[240px] flex-1 flex-col gap-3 overflow-y-auto rounded-xl border border-zinc-800 bg-zinc-900/40 p-3"
      >
        {loadError && (
          <p className="rounded-lg border border-rose-500/40 bg-rose-950/40 p-2 text-xs text-rose-200">
            Could not load state: {loadError}
          </p>
        )}

        {turns.length === 0 ? (
          <p className="my-auto text-center text-xs text-zinc-500">
            Try sending an excuse or asking to extend the timer to watch SSE pushback and
            memory isolation live.
          </p>
        ) : (
          turns.map((turn) => (
            <div key={turn.id} className="space-y-2">
              <div className="ml-8 rounded-lg bg-zinc-800 px-3 py-2 text-sm text-zinc-100">
                {turn.userMessage}
              </div>

              <div className="mr-4 space-y-2 rounded-lg border border-zinc-800 bg-zinc-950/80 px-3 py-2.5">
                <div className="flex items-center justify-between gap-2 text-[10px] uppercase tracking-wider text-zinc-400">
                  <span>Fast Brain {turn.mode ? `(${turn.mode})` : ""}</span>
                  {turn.rejected && (
                    <span className="rounded bg-rose-950 px-1.5 py-0.5 text-rose-300">
                      Blocked by Rulebook
                    </span>
                  )}
                </div>

                <p className="text-sm leading-relaxed text-zinc-200">
                  {turn.assistantText || (turn.streaming ? "Streaming…" : "")}
                </p>

                {turn.rejectedReason && (
                  <p className="text-[11px] text-rose-300/90">{turn.rejectedReason}</p>
                )}

                {turn.error && (
                  <p className="text-[11px] text-rose-300">{turn.error}</p>
                )}

                {turn.recalledExcuses.length > 0 && (
                  <div className="flex flex-wrap gap-1 pt-0.5">
                    {turn.recalledExcuses.map((excuse) => (
                      <span
                        key={excuse.id}
                        className="rounded border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5 text-[10px] text-amber-200"
                      >
                        Recalled: {excuse.text}
                      </span>
                    ))}
                  </div>
                )}

                <div className="flex items-center gap-3 border-t border-zinc-800/80 pt-1.5 font-mono text-[10px] text-zinc-400">
                  <span>
                    Server TTFT:{" "}
                    <strong className="text-amber-300">
                      {turn.serverTtftMs !== null ? `${turn.serverTtftMs} ms` : "…"}
                    </strong>
                  </span>
                  <span>
                    Client E2E RTT:{" "}
                    <strong className="text-zinc-200">
                      {turn.clientE2eRttMs !== null ? `${turn.clientE2eRttMs} ms` : "…"}
                    </strong>
                  </span>
                </div>
              </div>
            </div>
          ))
        )}
        <div ref={bottomRef} />
      </section>

      <form onSubmit={handleSubmit} className="flex gap-2">
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Message Fast Brain…"
          disabled={sending}
          aria-label="Message Fast Brain"
          className="flex-1 rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-amber-400 focus:outline-none disabled:opacity-60"
        />
        <button
          type="submit"
          disabled={sending || input.trim().length === 0}
          className="rounded-lg bg-amber-400 px-4 py-2 text-sm font-semibold text-zinc-950 transition hover:bg-amber-300 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {sending ? "…" : "Send"}
        </button>
      </form>
    </div>
  );
}

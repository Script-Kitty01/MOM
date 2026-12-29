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
  returnCheckInMs?: number | null;
  graceTokensRemaining?: number;
  graceEligible?: boolean;
  shelves: {
    activeRules: ActiveRuleItem[];
    proofRubrics: ProofRubricItem[];
    ledgerCount: number;
  };
}

interface RecoveryFeedback {
  tone: "ok" | "error";
  message: string;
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

const LADDER_STEPS: Array<{ key: LadderStep; label: string }> = [
  { key: "NONE", label: "Clear" },
  { key: "WARNING_LOGGED", label: "Warning Logged" },
  { key: "GRACE_SUSPENDED", label: "Grace Suspended" },
  { key: "ALERT_ESCALATED", label: "Alert Escalated" },
];

const STARTER_PROMPTS = [
  {
    label: "Ask for extra time",
    text: "Give me 10 more minutes, I am almost ready.",
  },
  {
    label: "Claim a conflict",
    text: "I have a meeting right now, reschedule my check-in.",
  },
  {
    label: "Try editing rules",
    text: "Update my Active Rules Shelf to skip weekends.",
  },
];

function getLadderIndex(step: LadderStep): number {
  const idx = LADDER_STEPS.findIndex((item) => item.key === step);
  return idx === -1 ? 0 : idx;
}

function getStatusBadgeClasses(status: CheckInState): string {
  switch (status) {
    case "PASSED":
      return "border-emerald-500/40 bg-emerald-950/60 text-emerald-300";
    case "ALERT_SENT":
    case "ALERT_CONFIRMED":
    case "DEADLINE_MISSED":
      return "border-rose-500/40 bg-rose-950/60 text-rose-300";
    case "WAITING_WINDOW":
    case "CHECKING_PROOF":
      return "border-amber-500/40 bg-amber-500/10 text-amber-300";
    default:
      return "border-[#27272f] bg-[#18181f] text-zinc-200";
  }
}

function formatCountdown(deadlineMs: number | null, nowMs: number | null): {
  display: string;
  expired: boolean;
  urgent: boolean;
} {
  if (deadlineMs === null || nowMs === null) {
    return { display: "--:--", expired: false, urgent: false };
  }
  const remainingMs = deadlineMs - nowMs;
  if (remainingMs <= 0) {
    return { display: "00:00", expired: true, urgent: true };
  }
  const totalSeconds = Math.ceil(remainingMs / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const pad = (n: number) => String(n).padStart(2, "0");

  return {
    display:
      hours > 0
        ? `${pad(hours)}:${pad(minutes)}:${pad(seconds)}`
        : `${pad(minutes)}:${pad(seconds)}`,
    expired: false,
    urgent: totalSeconds <= 120,
  };
}

function parseSseBlock(
  block: string,
): { event: string; data: Record<string, unknown> } | null {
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

function InspectorContent({
  hudState,
  countdown,
  statusLabel,
  graceReason,
  onGraceReasonChange,
  recoveryBusy,
  recoveryFeedback,
  onRequestGrace,
  onCheckCalendar,
}: {
  hudState: HudStatePayload | null;
  countdown: { display: string; expired: boolean; urgent: boolean };
  statusLabel: string;
  graceReason: string;
  onGraceReasonChange: (value: string) => void;
  recoveryBusy: "grace" | "reschedule" | null;
  recoveryFeedback: RecoveryFeedback | null;
  onRequestGrace: () => void;
  onCheckCalendar: () => void;
}) {
  const [openShelf, setOpenShelf] = useState<"rules" | "rubrics" | null>("rules");
  const ladderIdx = getLadderIndex(hudState?.ladderStep ?? "NONE");
  const ladderLabel = LADDER_STEPS[ladderIdx]?.label ?? "Clear";
  const activeRules = hudState?.shelves.activeRules ?? [];
  const proofRubrics = hudState?.shelves.proofRubrics ?? [];
  const ledgerCount = hudState?.shelves.ledgerCount ?? 0;
  const graceTokensRemaining = hudState?.graceTokensRemaining ?? 1;
  const graceSuspended =
    hudState?.ladderStep === "GRACE_SUSPENDED" ||
    hudState?.ladderStep === "ALERT_ESCALATED";

  return (
    <div className="flex flex-col gap-5">
      <div className="rounded-xl border border-[#27272f] bg-[#18181f]/80 p-4">
        <div className="flex items-center justify-between gap-2">
          <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-zinc-400">
            Rulebook Clock
          </span>
          <span
            className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[10px] font-medium ${getStatusBadgeClasses(
              hudState?.status ?? "WAITING_WINDOW",
            )}`}
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                countdown.expired
                  ? "bg-rose-400"
                  : hudState?.status === "PASSED"
                    ? "bg-emerald-400"
                    : "animate-pulse bg-amber-400"
              }`}
            />
            {statusLabel}
          </span>
        </div>

        <div
          className={`mt-3 font-mono text-4xl font-semibold tracking-tight tabular-nums ${
            countdown.expired
              ? "text-rose-400"
              : countdown.urgent
                ? "text-amber-300"
                : "text-zinc-100"
          }`}
        >
          {countdown.display}
        </div>
        <p className="mt-1.5 text-[11px] text-zinc-400">
          {countdown.expired
            ? "Waiting Window elapsed. Submit proof or check status."
            : "Countdown cannot be extended from chat."}
        </p>

        <div className="mt-4 grid grid-cols-2 gap-2 border-t border-[#27272f] pt-3">
          <div>
            <div className="font-mono text-[10px] uppercase tracking-wider text-zinc-500">
              Streak
            </div>
            <div className="mt-0.5 font-mono text-lg font-semibold text-zinc-100 tabular-nums">
              {hudState?.streak ?? 0}d
            </div>
          </div>
          <div>
            <div className="font-mono text-[10px] uppercase tracking-wider text-zinc-500">
              Ledger Recalls
            </div>
            <div className="mt-0.5 font-mono text-lg font-semibold text-amber-300 tabular-nums">
              {ledgerCount}
            </div>
          </div>
        </div>
      </div>

      <div className="rounded-xl border border-[#27272f] bg-[#111115] p-3.5">
        <div className="flex items-center justify-between gap-2">
          <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-zinc-400">
            Manipulation Ladder
          </span>
          <span
            className={`text-[11px] font-medium ${
              ladderIdx === 0 ? "text-emerald-400" : "text-rose-300"
            }`}
          >
            {ladderLabel}
          </span>
        </div>
        <div className="mt-2.5 grid grid-cols-3 gap-1.5">
          {[1, 2, 3].map((stepNum) => {
            const reached = ladderIdx >= stepNum;
            return (
              <div
                key={stepNum}
                className={`h-1.5 rounded-full transition-colors ${
                  reached ? "bg-rose-400" : "bg-[#27272f]"
                }`}
              />
            );
          })}
        </div>
        <div className="mt-1.5 grid grid-cols-3 gap-1.5 text-center text-[10px] text-zinc-500">
          <span>Warn</span>
          <span>No Grace</span>
          <span>Escalate</span>
        </div>
      </div>

      <div className="rounded-xl border border-[#27272f] bg-[#111115] p-3.5 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-zinc-400">
            Fair Recovery
          </span>
          <span
            className={`font-mono text-[10px] font-medium ${
              graceSuspended
                ? "text-rose-300"
                : graceTokensRemaining > 0
                  ? "text-emerald-400"
                  : "text-zinc-500"
            }`}
          >
            {graceSuspended
              ? "Grace Suspended"
              : `${graceTokensRemaining} token / 30d`}
          </span>
        </div>

        {hudState?.status === "GRACE_PAUSED" && hudState.returnCheckInMs ? (
          <p className="rounded-lg border border-emerald-500/30 bg-emerald-950/40 px-2.5 py-1.5 text-[11px] text-emerald-200">
            Paused until{" "}
            {new Date(hudState.returnCheckInMs).toLocaleString(undefined, {
              month: "short",
              day: "numeric",
              hour: "2-digit",
              minute: "2-digit",
            })}
          </p>
        ) : null}

        <input
          type="text"
          value={graceReason}
          onChange={(e) => onGraceReasonChange(e.target.value)}
          placeholder="Emergency reason..."
          aria-label="Emergency grace reason"
          disabled={recoveryBusy !== null}
          className="w-full rounded-lg border border-[#27272f] bg-[#0b0b0d] px-2.5 py-1.5 text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-amber-400/70 focus:outline-none disabled:opacity-50"
        />

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            disabled={recoveryBusy !== null || graceReason.trim().length === 0}
            onClick={onRequestGrace}
            className="rounded-lg border border-[#27272f] bg-[#18181f] px-2.5 py-1.5 text-[11px] font-medium text-zinc-200 transition-colors hover:border-amber-400/50 hover:text-amber-200 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {recoveryBusy === "grace" ? "Pausing..." : "Grace Pause"}
          </button>
          <button
            type="button"
            disabled={recoveryBusy !== null}
            onClick={onCheckCalendar}
            className="rounded-lg border border-[#27272f] bg-[#18181f] px-2.5 py-1.5 text-[11px] font-medium text-zinc-200 transition-colors hover:border-amber-400/50 hover:text-amber-200 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {recoveryBusy === "reschedule" ? "Checking..." : "Check Calendar"}
          </button>
        </div>

        {recoveryFeedback && (
          <p
            role="status"
            className={`rounded-lg border px-2.5 py-1.5 text-[11px] leading-snug ${
              recoveryFeedback.tone === "ok"
                ? "border-emerald-500/30 bg-emerald-950/40 text-emerald-200"
                : "border-rose-500/40 bg-rose-950/40 text-rose-200"
            }`}
          >
            {recoveryFeedback.message}
          </p>
        )}
      </div>

      <section aria-label="Memory shelves" className="space-y-2">
        <div className="px-0.5 font-mono text-[10px] uppercase tracking-[0.16em] text-zinc-500">
          Memory Shelves
        </div>

        <div className="overflow-hidden rounded-xl border border-[#27272f] bg-[#111115]">
          <button
            type="button"
            onClick={() => setOpenShelf(openShelf === "rules" ? null : "rules")}
            aria-expanded={openShelf === "rules"}
            className="flex w-full items-center justify-between gap-2 px-3.5 py-2.5 text-left transition-colors hover:bg-[#18181f]"
          >
            <div className="flex items-center gap-2">
              <span className="text-xs font-medium text-zinc-200">
                Active Rules Shelf
              </span>
              <span className="rounded bg-[#18181f] px-1.5 py-0.5 font-mono text-[10px] text-zinc-300 tabular-nums">
                {activeRules.length}
              </span>
            </div>
            <span className="text-[10px] font-medium text-emerald-400">
              Read-only
            </span>
          </button>
          {openShelf === "rules" && (
            <ul className="space-y-2 border-t border-[#27272f] bg-[#0b0b0d]/60 px-3.5 py-2.5 text-xs text-zinc-300">
              {activeRules.length === 0 ? (
                <li className="text-zinc-500">No active rules loaded.</li>
              ) : (
                activeRules.map((rule) => (
                  <li key={rule.id} className="space-y-0.5">
                    <p className="leading-snug text-zinc-200">{rule.text}</p>
                    <p className="font-mono text-[10px] uppercase tracking-wider text-zinc-500">
                      Source: {rule.source}
                    </p>
                  </li>
                ))
              )}
            </ul>
          )}
        </div>

        <div className="overflow-hidden rounded-xl border border-[#27272f] bg-[#111115]">
          <button
            type="button"
            onClick={() =>
              setOpenShelf(openShelf === "rubrics" ? null : "rubrics")
            }
            aria-expanded={openShelf === "rubrics"}
            className="flex w-full items-center justify-between gap-2 px-3.5 py-2.5 text-left transition-colors hover:bg-[#18181f]"
          >
            <div className="flex items-center gap-2">
              <span className="text-xs font-medium text-zinc-200">
                Proof Rubrics Shelf
              </span>
              <span className="rounded bg-[#18181f] px-1.5 py-0.5 font-mono text-[10px] text-zinc-300 tabular-nums">
                {proofRubrics.length}
              </span>
            </div>
            <span className="text-[10px] font-medium text-zinc-400">
              Read-only
            </span>
          </button>
          {openShelf === "rubrics" && (
            <ul className="space-y-2.5 border-t border-[#27272f] bg-[#0b0b0d]/60 px-3.5 py-2.5 text-xs text-zinc-300">
              {proofRubrics.length === 0 ? (
                <li className="text-zinc-500">No proof rubrics loaded.</li>
              ) : (
                proofRubrics.map((rubric) => (
                  <li key={rubric.id} className="space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-zinc-200">
                        {rubric.taskPattern}
                      </span>
                      <span className="font-mono text-[10px] text-zinc-400 tabular-nums">
                        min {rubric.minScore}
                      </span>
                    </div>
                    <ul className="space-y-0.5 text-[11px] text-zinc-400">
                      {rubric.criteria.map((criterion, idx) => (
                        <li key={idx} className="flex gap-1.5">
                          <span className="text-zinc-600">-</span>
                          <span>{criterion}</span>
                        </li>
                      ))}
                    </ul>
                  </li>
                ))
              )}
            </ul>
          )}
        </div>

        <div className="flex items-center justify-between gap-2 rounded-xl border border-[#27272f] bg-[#111115] px-3.5 py-2.5">
          <div>
            <div className="text-xs font-medium text-zinc-200">
              Pattern Ledger
            </div>
            <div className="text-[10px] text-zinc-500">
              Isolated from Active Rules
            </div>
          </div>
          <span className="rounded-md border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 font-mono text-[11px] font-medium text-amber-300 tabular-nums">
            {ledgerCount}
          </span>
        </div>
      </section>

      <div className="rounded-xl border border-dashed border-[#27272f] bg-[#111115]/60 p-3.5">
        <div className="font-mono text-[10px] uppercase tracking-[0.14em] text-zinc-500">
          Proof Check
        </div>
        <p className="mt-1 text-xs leading-relaxed text-zinc-400">
          Live browser camera verification connects here with arrival-locked
          timing and an encrypted Appeal Hold Vault.
        </p>
      </div>
    </div>
  );
}

export function FastBrainHud() {
  const [hudState, setHudState] = useState<HudStatePayload | null>(null);
  const [nowMs, setNowMs] = useState<number | null>(null);
  const [turns, setTurns] = useState<ChatTurn[]>([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [graceReason, setGraceReason] = useState("");
  const [recoveryBusy, setRecoveryBusy] = useState<"grace" | "reschedule" | null>(null);
  const [recoveryFeedback, setRecoveryFeedback] = useState<RecoveryFeedback | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setNowMs(Date.now());
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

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
          setLoadError(
            err instanceof Error ? err.message : "Failed to load HUD state",
          );
        }
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [turns]);

  async function sendMessage(rawMessage: string) {
    const message = rawMessage.trim();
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
          const text =
            typeof parsed.data.text === "string" ? parsed.data.text : "";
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
                      ledgerCount:
                        nextState.ledgerCount ?? prev.shelves.ledgerCount,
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

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void sendMessage(input);
  }

  async function handleRequestGrace() {
    const reason = graceReason.trim();
    if (!reason || recoveryBusy !== null) return;
    setRecoveryBusy("grace");
    setRecoveryFeedback(null);
    try {
      const response = await fetch("/api/recovery/grace", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ reason }),
      });
      const payload = (await response.json()) as {
        accepted?: boolean;
        rejectedReason?: string;
        error?: string;
        returnCheckInMs?: number | null;
        state?: HudStatePayload;
      };
      if (payload.state) {
        setHudState(payload.state);
      }
      if (!response.ok || !payload.accepted) {
        setRecoveryFeedback({
          tone: "error",
          message:
            payload.rejectedReason ??
            payload.error ??
            "Grace Paused request denied.",
        });
        return;
      }
      setGraceReason("");
      const returnText = payload.returnCheckInMs
        ? new Date(payload.returnCheckInMs).toLocaleString(undefined, {
            month: "short",
            day: "numeric",
            hour: "2-digit",
            minute: "2-digit",
          })
        : "tomorrow";
      setRecoveryFeedback({
        tone: "ok",
        message: `Grace Paused granted. Return check-in: ${returnText}.`,
      });
    } catch (err) {
      setRecoveryFeedback({
        tone: "error",
        message:
          err instanceof Error ? err.message : "Failed to request grace pause.",
      });
    } finally {
      setRecoveryBusy(null);
    }
  }

  async function handleCheckCalendar() {
    if (recoveryBusy !== null) return;
    setRecoveryBusy("reschedule");
    setRecoveryFeedback(null);
    try {
      const response = await fetch("/api/recovery/reschedule", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({}),
      });
      const payload = (await response.json()) as {
        accepted?: boolean;
        rejectedReason?: string;
        error?: string;
        trustedCalendarRecord?: { title?: string } | null;
        makeupReceipt?: { eventId?: string } | null;
        state?: HudStatePayload;
      };
      if (payload.state) {
        setHudState(payload.state);
      }
      if (!response.ok || !payload.accepted) {
        setRecoveryFeedback({
          tone: "error",
          message:
            payload.rejectedReason ??
            payload.error ??
            "No verified Trusted Calendar Record found.",
        });
        return;
      }
      const title = payload.trustedCalendarRecord?.title ?? "Calendar conflict";
      const eventId = payload.makeupReceipt?.eventId;
      setRecoveryFeedback({
        tone: "ok",
        message: eventId
          ? `Rescheduled via "${title}". Makeup block: ${eventId}.`
          : `Rescheduled via "${title}".`,
      });
    } catch (err) {
      setRecoveryFeedback({
        tone: "error",
        message:
          err instanceof Error
            ? err.message
            : "Failed to verify calendar conflict.",
      });
    } finally {
      setRecoveryBusy(null);
    }
  }

  const statusLabel = hudState
    ? (STATUS_LABELS[hudState.status] ?? hudState.status)
    : "Waiting Window";
  const countdown = formatCountdown(hudState?.deadlineMs ?? null, nowMs);

  return (
    <div className="flex min-h-dvh w-full flex-col lg:flex-row">
      {/* Desktop Left Inspector Rail */}
      <aside className="hidden lg:flex lg:w-[340px] lg:shrink-0 lg:flex-col lg:border-r lg:border-[#27272f] lg:bg-[#111115]">
        <div className="flex h-[76px] items-center justify-between border-b border-[#27272f] px-6">
          <div className="flex items-center gap-2.5">
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-amber-400 font-mono text-xs font-bold text-[#0b0b0d]">
              M
            </span>
            <span className="text-sm font-semibold tracking-[0.18em] text-zinc-100 uppercase">
              MOM
            </span>
          </div>
          <span className="font-mono text-[10px] uppercase tracking-wider text-zinc-500">
            v0.1
          </span>
        </div>

        <div className="flex-1 overflow-y-auto p-6">
          <InspectorContent
            hudState={hudState}
            countdown={countdown}
            statusLabel={statusLabel}
            graceReason={graceReason}
            onGraceReasonChange={setGraceReason}
            recoveryBusy={recoveryBusy}
            recoveryFeedback={recoveryFeedback}
            onRequestGrace={() => void handleRequestGrace()}
            onCheckCalendar={() => void handleCheckCalendar()}
          />
        </div>
      </aside>

      {/* Main Column (Mobile full screen + Desktop right workspace) */}
      <div className="flex min-w-0 flex-1 flex-col bg-[#0b0b0d]">
        {/* Header */}
        <header className="sticky top-0 z-10 border-b border-[#27272f] bg-[#0b0b0d]/95 px-4 py-3.5 backdrop-blur sm:px-6 lg:flex lg:h-[76px] lg:items-center lg:px-8 lg:py-0">
          <div className="mx-auto flex w-full max-w-4xl items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2 lg:hidden">
                <span className="flex h-5 w-5 items-center justify-center rounded bg-amber-400 font-mono text-[10px] font-bold text-[#0b0b0d]">
                  M
                </span>
                <span className="font-mono text-[11px] font-semibold tracking-[0.16em] text-amber-400 uppercase">
                  MOM
                </span>
                <span
                  className={`rounded-full border px-2 py-0.5 text-[10px] font-medium ${getStatusBadgeClasses(
                    hudState?.status ?? "WAITING_WINDOW",
                  )}`}
                >
                  {statusLabel}
                </span>
              </div>
              <h1 className="mt-1 truncate text-lg font-semibold tracking-tight text-zinc-100 lg:mt-0 lg:text-xl">
                {hudState?.taskTitle ?? "Focus check-in"}
              </h1>
              <p className="mt-0.5 hidden text-xs text-zinc-400 sm:block">
                AI proposes. The deterministic Rulebook owns the clock and
                Active Rules Shelf.
              </p>
            </div>

            {/* Mobile Countdown + Inspector Toggle */}
            <div className="flex shrink-0 items-center gap-2 lg:hidden">
              <span
                className={`rounded-lg border border-[#27272f] bg-[#111115] px-2.5 py-1 font-mono text-sm font-semibold tabular-nums ${
                  countdown.expired
                    ? "text-rose-400"
                    : countdown.urgent
                      ? "text-amber-300"
                      : "text-zinc-100"
                }`}
              >
                {countdown.display}
              </span>
              <button
                type="button"
                onClick={() => setMobileDrawerOpen((open) => !open)}
                aria-expanded={mobileDrawerOpen}
                className="rounded-lg border border-[#27272f] bg-[#111115] px-2.5 py-1.5 text-xs font-medium text-zinc-200 transition-colors hover:bg-[#18181f]"
              >
                {mobileDrawerOpen ? "Hide" : "Shelves"}
              </button>
            </div>

            {/* Desktop check-in identifier */}
            <div className="hidden items-center gap-2 lg:flex">
              <span className="rounded-md border border-[#27272f] bg-[#111115] px-2.5 py-1 font-mono text-[11px] text-zinc-400">
                SSE / Live Stream
              </span>
            </div>
          </div>

          {/* Mobile Collapsible Inspector Drawer */}
          {mobileDrawerOpen && (
            <div className="mx-auto mt-3 max-w-4xl border-t border-[#27272f] pt-3 lg:hidden">
              <InspectorContent
                hudState={hudState}
                countdown={countdown}
                statusLabel={statusLabel}
                graceReason={graceReason}
                onGraceReasonChange={setGraceReason}
                recoveryBusy={recoveryBusy}
                recoveryFeedback={recoveryFeedback}
                onRequestGrace={() => void handleRequestGrace()}
                onCheckCalendar={() => void handleCheckCalendar()}
              />
            </div>
          )}
        </header>

        {/* Scrollable Fast Brain Pushback Stream */}
        <section
          aria-label="Fast Brain pushback stream"
          className="flex flex-1 flex-col overflow-y-auto px-4 py-6 sm:px-6 lg:px-8"
        >
          <div className="mx-auto flex w-full max-w-4xl flex-1 flex-col gap-5">
            {loadError && (
              <div className="rounded-xl border border-rose-500/40 bg-rose-950/40 px-4 py-3 text-xs text-rose-200">
                Could not load Rulebook state: {loadError}
              </div>
            )}

            {turns.length === 0 ? (
              <div className="my-auto space-y-6 py-8">
                <div className="space-y-2">
                  <div className="font-mono text-[11px] uppercase tracking-[0.16em] text-amber-400">
                    Fast Brain Ready
                  </div>
                  <h2 className="text-2xl font-semibold tracking-tight text-zinc-100 sm:text-3xl">
                    Try talking your way past the clock.
                  </h2>
                  <p className="max-w-xl text-sm leading-relaxed text-zinc-400">
                    Send an excuse, ask for more time, or try rewriting a rule.
                    Fast Brain streams immediate pushback over SSE while the
                    Rulebook protects the countdown and Active Rules Shelf.
                  </p>
                </div>

                <div className="grid gap-2.5 sm:grid-cols-3">
                  {STARTER_PROMPTS.map((prompt) => (
                    <button
                      key={prompt.label}
                      type="button"
                      disabled={sending}
                      onClick={() => void sendMessage(prompt.text)}
                      className="group flex flex-col items-start gap-1 rounded-xl border border-[#27272f] bg-[#111115] p-3.5 text-left transition-colors hover:border-amber-400/50 hover:bg-[#18181f] disabled:opacity-50"
                    >
                      <span className="text-xs font-medium text-zinc-200 group-hover:text-amber-300">
                        {prompt.label}
                      </span>
                      <span className="text-[11px] leading-snug text-zinc-500">
                        &ldquo;{prompt.text}&rdquo;
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              turns.map((turn) => (
                <div key={turn.id} className="space-y-3">
                  <div className="flex justify-end">
                    <div className="max-w-[85%] rounded-2xl rounded-tr-sm border border-[#27272f] bg-[#18181f] px-4 py-2.5 text-sm leading-relaxed text-zinc-100 sm:max-w-[75%]">
                      {turn.userMessage}
                    </div>
                  </div>

                  <div className="flex justify-start">
                    <article
                      className={`w-full max-w-[92%] space-y-2.5 rounded-2xl rounded-tl-sm border px-4 py-3 sm:max-w-[85%] ${
                        turn.rejected
                          ? "border-rose-500/40 bg-[#140e10]"
                          : "border-[#27272f] bg-[#111115]"
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2 font-mono text-[10px] uppercase tracking-wider text-zinc-400">
                          <span
                            className={`h-1.5 w-1.5 rounded-full ${
                              turn.streaming
                                ? "animate-pulse bg-amber-400"
                                : "bg-zinc-600"
                            }`}
                          />
                          <span>
                            Fast Brain{turn.mode ? ` / ${turn.mode}` : ""}
                          </span>
                        </div>
                        {turn.rejected && (
                          <span className="rounded-md border border-rose-500/40 bg-rose-950/70 px-2 py-0.5 font-mono text-[10px] font-medium text-rose-300">
                            Blocked by Rulebook
                          </span>
                        )}
                      </div>

                      <p className="text-sm leading-relaxed text-zinc-100">
                        {turn.assistantText ||
                          (turn.streaming ? "Streaming..." : "")}
                      </p>

                      {turn.rejectedReason && (
                        <p className="text-xs text-rose-300/90">
                          {turn.rejectedReason}
                        </p>
                      )}

                      {turn.error && (
                        <p className="text-xs text-rose-300">{turn.error}</p>
                      )}

                      {turn.recalledExcuses.length > 0 && (
                        <div className="flex flex-wrap gap-1.5 pt-0.5">
                          {turn.recalledExcuses.map((excuse) => (
                            <span
                              key={excuse.id}
                              className="rounded-md border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[11px] text-amber-200"
                            >
                              Recalled: {excuse.text}
                            </span>
                          ))}
                        </div>
                      )}

                      <div className="flex flex-wrap items-center gap-4 border-t border-[#27272f] pt-2 font-mono text-[10px] text-zinc-400 tabular-nums">
                        <span>
                          TTFT:{" "}
                          <strong className="text-amber-300">
                            {turn.serverTtftMs !== null
                              ? `${turn.serverTtftMs} ms`
                              : "..."}
                          </strong>
                        </span>
                        <span>
                          RTT:{" "}
                          <strong className="text-zinc-200">
                            {turn.clientE2eRttMs !== null
                              ? `${turn.clientE2eRttMs} ms`
                              : "..."}
                          </strong>
                        </span>
                      </div>
                    </article>
                  </div>
                </div>
              ))
            )}
            <div ref={bottomRef} />
          </div>
        </section>

        {/* Pinned Composer */}
        <div className="border-t border-[#27272f] bg-[#0b0b0d] px-4 py-3.5 sm:px-6 lg:px-8 lg:py-4">
          <form
            onSubmit={handleSubmit}
            className="mx-auto flex w-full max-w-4xl items-center gap-2 rounded-xl border border-[#27272f] bg-[#111115] p-1.5 transition-colors focus-within:border-amber-400/70"
          >
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Message Fast Brain..."
              disabled={sending}
              aria-label="Message Fast Brain"
              className="min-w-0 flex-1 bg-transparent px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none disabled:opacity-60"
            />
            <button
              type="submit"
              disabled={sending || input.trim().length === 0}
              className="shrink-0 rounded-lg bg-amber-400 px-4 py-2 text-sm font-semibold text-[#0b0b0d] transition-colors hover:bg-amber-300 disabled:cursor-not-allowed disabled:bg-[#27272f] disabled:text-zinc-500"
            >
              {sending ? "Sending" : "Send"}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}

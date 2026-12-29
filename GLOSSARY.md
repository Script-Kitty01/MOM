# MOM

MOM is a personal anti-cheat accountability agent that pairs instant memory-backed pushback with live browser camera verification behind a deterministic rulebook.

## Core Roles

**Fast Brain**:
The low-latency conversational lane (powered by Moss Inference) that recalls past excuses, streams immediate pushback, detects manipulation, and proposes actions without authority to change state.
_Avoid_: Chatbot, LLM judge

**Rulebook**:
The deterministic state machine that owns the countdown clock, validates every **Fast Brain** and **Proof Check** proposal, and approves every state transition, grace pause, reschedule, and alert.
_Avoid_: Policy engine, backend brain, AI arbiter

**Proof Check**:
The asynchronous verification pipeline that inspects a live camera frame for blur, glare, duplicates, the random hand gesture, and the task rubric.
_Avoid_: Photo scan, upload validator

## Privacy & Recovery

**Appeal Hold Vault**:
Volatile, encrypted in-memory storage that holds a single failed or disputed camera frame just long enough for one **Appeal Review** before wiping it; never written to disk.
_Avoid_: Photo cache, image store, temp bucket

**Appeal Review**:
A single-chance independent second opinion on a disputed **Proof Check** failure using the frame held in the **Appeal Hold Vault**.
_Avoid_: Re-check, manual override, retry

**Outage Review**:
A safe-hold state entered when a vision or model service stalls or times out during **Checking Proof**, preserving the frozen arrival timestamp so the user is never penalized for a service failure.
_Avoid_: Error state, timeout failure

## Check-In Lifecycle

**Waiting Window**:
The active countdown period where the **Rulebook** clock is running and a live proof upload or chat message can arrive.
_Avoid_: Active task, open timer

**Checking Proof**:
The arrival-locked state entered the instant a live camera frame reaches the server, preventing the **Waiting Window** timer from expiring while **Proof Check** runs.
_Avoid_: Uploading, pending

**Passed**:
The terminal win state where a **Proof Check** satisfies both the live gesture and task rubric, incrementing the streak and wiping the frame immediately.
_Avoid_: Done, completed, approved

**Alert Sent**:
The disputable failure state entered when a **Proof Check** fails, triggering an accountability alert while placing the failed frame in the **Appeal Hold Vault** for one optional **Appeal Review**.
_Avoid_: Failed, busted, enforcer fired

**Alert Confirmed**:
The closed failure state after an **Appeal Review** upholds a rejection or the appeal window expires, wiping the disputed frame from the **Appeal Hold Vault**.
_Avoid_: Final failure, locked

**Deadline Missed**:
The automatic failure state entered when the **Waiting Window** clock reaches zero with no arrived proof.
_Avoid_: Expired, skipped

**Grace Paused**:
A capped emergency pause (one token per 30 days) for a genuine disruption that suspends penalties and schedules a next-day return check-in.
_Avoid_: Snoozed, free pass, excused

**Rescheduled**:
The state entered when a conflict matches a **Trusted Calendar Record**, updating the commitment plan and scheduling a makeup block.
_Avoid_: Moved, deferred

## Manipulation & Memory

**Chat Manipulation Ladder**:
The three-step escalation sequence triggered by begging, sweet-talking, or jailbreak chat attempts without ever touching the clock: **Warning Logged** → **Grace Suspended** → **Alert Escalated**.
_Avoid_: Strike counter, spam filter

**Warning Logged**:
First step on the **Chat Manipulation Ladder**: firm pushback calling out the excuse while the **Waiting Window** keeps ticking untouched.

**Grace Suspended**:
Second step on the **Chat Manipulation Ladder**: temporarily withholds **Grace Paused** eligibility so repeated manipulation cannot unlock extensions.

**Alert Escalated**:
Third step on the **Chat Manipulation Ladder**: triggers an accountability alert without continuing to debate in chat.

**Active Rules Shelf**:
The protected memory shelf containing habits and strict fairness rules, writable only by the **Rulebook** after a verified **Trusted Calendar Record** conflict — never from chat.
_Avoid_: System prompt, chat rules

**Pattern Ledger**:
The memory shelf recording verified wins, warnings, and past excuses for fast recall, kept strictly separate from **Active Rules Shelf**.
_Avoid_: Chat history, memory dump

**Proof Rubrics Shelf**:
The read-only memory shelf defining what genuine live task proof looks like for a **Proof Check**.
_Avoid_: Grading notes, examples

**Trusted Calendar Record**:
A pre-declared schedule entry verified outside chat that is the sole valid basis for entering **Rescheduled**.
_Avoid_: Self-declared conflict, chat excuse

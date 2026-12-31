# MOM

MOM is an accountability agent that pushes back on excuses in chat and checks live camera proof behind a strict state machine.

## Core Roles

**Fast Brain**:
The fast chat lane that finds similar past excuses, replies right away, spots manipulation attempts, and proposes actions. It can never change state on its own.
_Avoid_: Chatbot, LLM judge

**Rulebook**:
The strict state machine that owns the countdown clock and approves or rejects every proposal from **Fast Brain** and **Proof Check**.
_Avoid_: Policy engine, backend brain, AI arbiter

**Proof Check**:
The background pipeline that checks a live camera frame for blur, glare, duplicates, the required hand gesture, and task completion.
_Avoid_: Photo scan, upload validator

## Privacy & Recovery

**Appeal Hold Vault**:
Encrypted, temporary RAM storage that holds one failed camera frame long enough for one **Appeal Review**, then deletes it. Nothing is written to disk.
_Avoid_: Photo cache, image store, temp bucket

**Appeal Review**:
A single second check on a failed **Proof Check**, using the frame stored in the **Appeal Hold Vault**.
_Avoid_: Re-check, manual override, retry

**Outage Review**:
A pause state entered when a vision or model service fails or times out during **Checking Proof**. It keeps the original upload timestamp so the user is not penalized for a service error.
_Avoid_: Error state, timeout failure

## Check-In Lifecycle

**Waiting Window**:
The active countdown period while the **Rulebook** clock is running and a user can send chat messages or live proof.
_Avoid_: Active task, open timer

**Checking Proof**:
The state entered the moment a live camera frame reaches the server. The upload time is locked so the **Waiting Window** timer cannot expire while **Proof Check** runs.
_Avoid_: Uploading, pending

**Passed**:
The final win state after a **Proof Check** passes both the hand gesture and task rules. It increases the streak and deletes the frame immediately.
_Avoid_: Done, completed, approved

**Alert Sent**:
The failure state entered when a **Proof Check** fails. It sends an alert and saves the frame in the **Appeal Hold Vault** for one optional **Appeal Review**.
_Avoid_: Failed, busted, enforcer fired

**Alert Confirmed**:
The final failure state after an **Appeal Review** upholds a rejection or the appeal window expires. The frame is deleted from the **Appeal Hold Vault**.
_Avoid_: Final failure, locked

**Deadline Missed**:
The automatic failure state entered when the **Waiting Window** clock hits zero with no uploaded proof.
_Avoid_: Expired, skipped

**Grace Paused**:
An emergency pause (max one per 30 days) for a real disruption. It stops penalties and sets a return check-in for the next day.
_Avoid_: Snoozed, free pass, excused

**Rescheduled**:
The state entered when a schedule conflict matches a **Trusted Calendar Record**. It updates the plan and books a makeup block.
_Avoid_: Moved, deferred

## Manipulation & Memory

**Chat Manipulation Ladder**:
A three-step penalty sequence for begging, sweet-talking, or trying to bypass rules in chat, without ever changing the clock: **Warning Logged** → **Grace Suspended** → **Alert Escalated**.
_Avoid_: Strike counter, spam filter

**Warning Logged**:
Step 1 of the **Chat Manipulation Ladder**: replies firmly to call out the excuse while the **Waiting Window** keeps running.

**Grace Suspended**:
Step 2 of the **Chat Manipulation Ladder**: blocks **Grace Paused** temporarily so repeated chat pressure cannot earn an extension.

**Alert Escalated**:
Step 3 of the **Chat Manipulation Ladder**: sends an accountability alert instead of continuing to argue in chat.

**Active Rules Shelf**:
Protected memory storing habits, fairness rules, and the active **Strictness Profile**. Only the **Rulebook** can edit it (after a verified **Trusted Calendar Record** conflict or between check-ins) — never from chat.
_Avoid_: System prompt, chat rules

**Strictness Profile**:
One of three presets (`Gentle`, `Balanced`, `Strict`) set before a check-in starts. It controls the **Rulebook** strictness (default window, minimum proof score, ladder strikes) and **Fast Brain** tone, and stays locked during an active **Waiting Window**.
_Avoid_: Personality type, MBTI, mood slider

**Pattern Ledger**:
Memory storing past wins, warnings, alerts, and excuses for quick recall. Kept strictly separate from the **Active Rules Shelf**.
_Avoid_: Chat history, memory dump

**Proof Rubrics Shelf**:
Read-only memory defining what counts as valid proof during a **Proof Check**.
_Avoid_: Grading notes, examples

**Trusted Calendar Record**:
A schedule entry verified outside chat. It is the only valid proof for entering **Rescheduled**.
_Avoid_: Self-declared conflict, chat excuse

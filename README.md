# MOM

**Strict on excuses, fair on real life.**

MOM is a personal anti-cheat accountability app (mobile web app / PWA). It pairs instant, memory-backed pushback with live browser camera verification — while a deterministic **Rulebook** approves every final decision so the AI can never bend the rules or move the clock.

> **Core rule:** AI proposes. The deterministic Rulebook approves every state transition.

## Why MOM?

Most habit tools trap you between two bad options:

- **Honor-system trackers** are easy to cheat — anyone can tap "Done" from the couch.
- **Rigid blockers** ignore real life — illness, shifted exams, or sudden emergencies cause unfair streak losses and rage-quits.

MOM sits in the middle: it pushes back on excuses immediately, asks for live camera proof with a random hand gesture, and stays fair when genuine emergencies or service outages happen.

## Quick Start

Requires **Node.js 20+** and **npm**.

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) in your browser.

No API keys are required to run locally — all external services automatically fall back to deterministic **mock mode**.

### Run with Docker

To match Node.js version, dependencies, and native modules across laptops without local setup drift:

```bash
docker compose up --build
```

Open [http://localhost:3000](http://localhost:3000). `.env.local` is loaded automatically if present (otherwise the app runs in mock mode), and state persists in the `mom-data` volume.

### Optional: Configure Real Services

Copy `.env.example` to `.env.local` and fill in any credentials you want to enable:

```bash
cp .env.example .env.local
```

| Service | Env Vars | Purpose |
| --- | --- | --- |
| **Moss (`@moss-js/moss`)** | `MOSS_PROJECT_ID`, `MOSS_PROJECT_KEY`, `MOSS_INDEX_NAME` | Fast Brain semantic excuse retrieval from Pattern Ledger |
| **LLM / Vision** | `MODEL_PROVIDER`, `LLM_API_KEY`, `LLM_BASE_URL`, `LLM_MODEL`, `LLM_APPEAL_MODEL` | Vision grading & one-time appeal review (defaults: Google `gemini-3.5-flash-lite` / `gemini-helium`) |
| **Discord** | `DISCORD_WEBHOOK_URL` | Accountability alerts |
| **Calendar** | `GOOGLE_CALENDAR_CREDENTIALS`, `GOOGLE_CALENDAR_ID`, `CALENDAR_MCP_URL` | Trusted calendar lookup & rescheduling |
| **Local state** | `MOM_STATE_FILE` | Path to JSON state file (default: `./data/state.json`) |

## Useful Commands

```bash
npm run dev          # Start the dev server
npm run build        # Build for production
npm run start        # Run the production build
npm run typecheck    # Type-check with TypeScript
npm test             # Run unit tests with Vitest
npm run test:watch   # Watch mode for tests
```

## How It Works

When a check-in arrives, MOM splits the work into two parallel lanes behind one deterministic Rulebook:

1. **Fast Brain (Lane A)** — Low-latency semantic excuse recall (`@moss-js/moss`) paired with deterministic streaming pushback (no LLM required). It remembers past excuses, pushes back immediately, and detects begging or jailbreaks. It can *propose* actions, never change state.
2. **Proof Check (Lane B)** — Asynchronous verification of a live camera frame for blur, glare, duplicates, the random hand gesture, and the task rubric (via the configured vision LLM: default `gemini-3.5-flash-lite` for grading, `gemini-helium` for appeal review).
3. **Rulebook** — A deterministic TypeScript finite state machine (10 states + the 3-step **Chat Manipulation Ladder**: `WARNING_LOGGED` → `GRACE_SUSPENDED` → `ALERT_ESCALATED`). It owns the countdown clock, locks arrival time on upload, blocks chat persuasion, and approves alerts, grace pauses, reschedules, and frame wipes.

### How Every Check-In Plays Out

| Scenario | State | What Happens |
| --- | --- | --- |
| Valid live proof | `PASSED` | Streak goes up and the frame is wiped immediately. |
| Fake, blurry, glaring, or duplicate photo | `ALERT_SENT` | Alert fires; frame is held briefly in encrypted RAM for one optional **Appeal Review**. |
| Appeal overturned / confirmed | `PASSED` / `ALERT_CONFIRMED` | Frame is wiped immediately after the single second opinion (or expiry). |
| Begging, sweet-talking, or jailbreak chat | Ladder step advances | Clock keeps ticking untouched: Warning Logged → Grace Suspended → Alert Escalated. |
| Ignoring the check-in until time runs out | `DEADLINE_MISSED` | Server-owned clock triggers the alert automatically. |
| Genuine illness or emergency | `GRACE_PAUSED` | Capped grace token (1 per 30 days) pauses penalties and sets a next-day return check-in. |
| Pre-declared calendar clash | `RESCHEDULED` | Verified against a **Trusted Calendar Record** (never chat alone) and books a makeup block. |
| Vision/model timeout or stall | `OUTAGE_REVIEW` | Arrival timestamp stays locked; paused safely for retry with zero blame. |

## Memory Separation

To stop users from planting excuses in chat early and reusing them later, MOM separates memory into three shelves:

- **Active Rules Shelf** — Habits and strict fairness rules (updated only after a verified calendar clash, never from chat).
- **Pattern Ledger** — Verified wins, warnings, and past excuses for fast pushback.
- **Proof Rubrics Shelf** — Read-only criteria for what genuine live task proof looks like.

## Privacy & Honest Limits

- **Volatile photo privacy:** Passing camera frames are wiped from RAM immediately. Failed/disputed frames stay briefly inside a volatile, encrypted in-memory **Appeal Hold Vault** (never written to disk) so one independent **Appeal Review** can inspect them.
- **External vision policy:** Frames sent for grading follow the external vision provider's data policy.
- **Anti-cheat scope:** Browser camera checks stop casual gallery uploads, blur, glare, and duplicates. They cannot stop OS virtual cameras or filming a second screen.
- **Deliberate scope cuts:** No phone voice calls, escrow payments, native app-store wrappers, multi-tenant logins, or live two-way voice streaming.

## Project Structure

```text
src/
├── app/                 # Next.js App Router UI (layout, page, styles, manifest)
└── lib/
    ├── rulebook/        # Deterministic FSM, state types, and unit tests
    ├── repository/      # Durable JSON state store and tests
    └── adapters/        # Mock-friendly wrappers for Moss, Gemini, Discord, Calendar
docs/
├── adr/                 # Architecture Decision Records
├── agents/              # Issue tracker, triage, and domain doc conventions
└── reference/           # Original PRD and Judge Brief PDFs
GLOSSARY.md              # Canonical domain vocabulary
```

## Key Docs & Reference Material

- [GLOSSARY.md](GLOSSARY.md) — Exact meanings of domain terms like *Waiting Window*, *Appeal Hold Vault*, and *Active Rules Shelf*.
- [docs/reference/MOM-Judge-Brief.pdf](docs/reference/MOM-Judge-Brief.pdf) — Hackathon overview, fairness/recovery flow, excuse shield, and Q&A defense sheet.
- [docs/reference/MOMPRD.pdf](docs/reference/MOMPRD.pdf) — Concise Product Requirements Document.
- **Where this repo intentionally differs from the reference PDFs:**
  - [ADR 0001](docs/adr/0001-full-stack-nextjs-no-python.md) — Full-stack **Next.js (TypeScript)** instead of a separate Python backend.
  - [ADR 0002](docs/adr/0002-appeal-hold-vault.md) — Volatile encrypted **Appeal Hold Vault** for disputed frames only (passing frames still wipe immediately).
  - [ADR 0003](docs/adr/0003-sse-over-websocket.md) — **SSE + HTTP POST** Route Handlers instead of WebSockets.

## Commit Standards

Use Conventional Commits (`feat:`, `fix:`, `docs:`, `refactor:`, `test:`, `chore:`) with optional `(#<issue>)`.

## Current Status

The foundation is ready and tested:
- Deterministic Rulebook FSM (10 states + Chat Manipulation Ladder)
- Isolated durable JSON repository with three separated memory shelves
- Mock-friendly adapters for Moss, Gemini, Discord, and Calendar
- Minimal Next.js HUD shell ready to connect Lane A (Fast Brain) and Lane B (Proof Check)

# Full-stack Next.js (TypeScript) instead of a separate Python backend

Both source PDFs (`MOMPRD.pdf` and `MOM-Judge-Brief.pdf`) describe a React/Vite frontend paired with a separate Python Rulebook service (OpenCV, Moss, Playwright, WebSocket). We chose to build the entire application in Next.js (TypeScript) instead so a two-person hackathon team avoids the integration, deployment, and contract-drift overhead of running two languages and two servers simultaneously.

## Considered Options

- **React/Vite or Next.js + separate Python backend**: rejected because cross-service wiring and running two toolchains slows down parallel hackathon development for a duo team.
- **Full-stack Next.js (TypeScript)**: accepted. The UI, API routes, deterministic Rulebook FSM, image checks, Moss/Gemini integrations, and volatile in-memory Appeal Hold Vault live in one typed codebase.

## Consequences

- All deterministic Rulebook transitions and guards are implemented in TypeScript modules with strict types and unit tests, preserving the "AI proposes; Rulebook approves" guarantee without Python.
- Image filtering (blur, glare, duplicate pHash/MSE) must use Node/browser JS tooling instead of Python OpenCV.

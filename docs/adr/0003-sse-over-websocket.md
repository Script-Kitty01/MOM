# SSE + HTTP POST Route Handlers instead of WebSocket

Both source PDFs describe a "WebSocket HUD" for real-time check-in updates. Because we chose full-stack Next.js App Router (ADR-0001), native Route Handlers support Server-Sent Events (SSE) and streaming HTTP responses out of the box, whereas WebSockets require a custom server or separate realtime service.

## Considered Options

- **Custom Node WebSocket server**: rejected because it breaks standard Next.js deployment and adds server-lifecycle complexity for a hackathon duo.
- **SSE streaming + POST Route Handlers**: accepted. The check-in flow is naturally asymmetric (client POSTs messages/frames; server streams reply-first tokens and Rulebook state updates).

## Consequences

- Client-to-server actions (chat message, proof upload, appeal, grace request) use typed POST Route Handlers.
- Server-to-client reply-first pushback and HUD state transitions stream over SSE with standard reconnection.

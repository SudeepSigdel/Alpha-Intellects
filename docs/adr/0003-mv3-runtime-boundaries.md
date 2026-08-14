# ADR-0003: Manifest V3 Runtime Boundaries

- **Status:** Accepted
- **Date:** 2026-08-14

## Context

Chrome Manifest V3 service workers are event-driven, lack DOM access, and may be suspended. Heavy local inference needs a longer-lived execution context and must not block UI or orchestration.

## Decision

- Use the service worker for orchestration, routing, lifecycle coordination, and persisted workflow state.
- Use the content script for page observation and approved controlled execution.
- Use an Offscreen Document only as the supported document context for the inference worker.
- Use a Web Worker for WebLLM and WebGPU work.
- Use the Side Panel for user interaction and status.

## Consequences

- Important state must survive worker suspension.
- Messaging contracts become critical shared APIs.
- Offscreen lifecycle must be explicit and limited.
- Inference failure cannot be allowed to bypass authorization.

## Rejected alternatives

- Treating the service worker as a permanently alive model host.
- Giving the service worker DOM assumptions.
- Turning the Offscreen Document into the primary orchestrator.

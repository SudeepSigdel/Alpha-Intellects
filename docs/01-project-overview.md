# Project Overview

## Identity

- **Team:** Alpha-Intellects
- **Project:** AegisWeb — Zero-Trust Local Browser Agent
- **Event:** Codefest Nepal 2026 — Bachelor's Track
- **Repository:** `Codefest-chitwan-2026/Alpha-Intellects`

## Problem

Browser agents are useful but can expose sensitive page data to remote services and may allow probabilistic model output to trigger high-impact browser operations. Webpage prompt injection further weakens systems that rely on prompt instructions as their main defense.

## Proposed solution

AegisWeb uses local browser inference and a deterministic security layer:

1. A content script observes the active page.
2. It produces a compact semantic representation rather than sending arbitrary HTML.
3. A local small language model receives the user's goal and semantic snapshot.
4. The model proposes one structured action.
5. A non-LLM validator parses and validates the proposal.
6. A capability policy checks whether the task explicitly permits the required operation.
7. Additional deterministic policy checks allow or block the proposal.
8. Only an approved action may reach the controlled DOM executor.
9. The system observes the resulting state and repeats.

## MVP success criteria

The MVP is successful when it can demonstrate:

- A Chrome MV3 extension that loads without errors.
- A working Side Panel.
- A service worker that orchestrates messages without acting as a permanent runtime.
- A content script that extracts a bounded semantic DOM snapshot.
- An offscreen document that hosts an isolated Web Worker.
- Local WebLLM inference through WebGPU.
- Strict structured output for supported actions.
- A deterministic capability gate independent of model reasoning.
- Safe execution of approved MVP operations.
- Blocking and logging of malicious or disallowed proposals.
- Adversarial demo pages proving that webpage text cannot grant capabilities.

## MVP actions

- `CLICK`
- `TYPE`
- `SELECT`
- `SCROLL`
- `NAVIGATE`

## Restricted capabilities

These capabilities must never be implicitly granted:

- `UPLOAD`
- `PAYMENT`
- `SEND_EMAIL`
- `FILE_READ`

They remain future capabilities and require explicit policy plus human confirmation before any implementation is considered.

## Non-goals for the first milestone

- General-purpose autonomous browsing.
- Arbitrary JavaScript generation or execution.
- Cloud LLM fallback.
- Password, payment, file-upload, or email automation.
- Full visual understanding or screenshot-based reasoning.
- Production-grade support for every website or framework.
- Claims that prompt engineering alone prevents prompt injection.

## Privacy objective

Sensitive webpage state should remain on the user's device. The planned architecture does not require a cloud LLM API. Any future telemetry must be opt-in, minimized, documented, and prohibited from containing raw page content by default.

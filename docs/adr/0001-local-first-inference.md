# ADR-0001: Local-First Browser Inference

- **Status:** Accepted
- **Date:** 2026-08-14

## Context

AegisWeb processes webpage information that may include personal or sensitive data. Sending semantic snapshots to a cloud model would weaken the project's privacy value and create network, credential, latency, and availability dependencies.

## Decision

The MVP will run small-language-model inference locally in Chrome through WebLLM and WebGPU. The model runtime will live in a Web Worker hosted by an Offscreen Document, not in the MV3 service worker.

## Consequences

### Positive

- Page data can remain on-device.
- No cloud LLM API key is required.
- The demo can show offline inference after model assets are cached.
- Network exfiltration is not required for core reasoning.

### Negative

- Model size and capability are constrained.
- First-load download and compilation can be slow.
- WebGPU/browser/device compatibility must be handled.
- Prompt construction and semantic extraction must be compact.

## Rejected alternatives

- Cloud LLM API as the primary inference path.
- Remote inference server.
- Running inference in the service worker.

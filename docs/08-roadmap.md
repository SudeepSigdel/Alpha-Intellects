# Roadmap

## Milestone 0 — Repository foundation

**Status: current**

- Initialize npm, TypeScript, React, Vite, Tailwind, Vitest, and ESLint.
- Create the agreed directory structure.
- Document architecture, contracts, security, workflow, and team ownership.
- Establish Git history and GitHub remote.

Exit criteria: clean install, type-check, zero-test bootstrap, lint, documentation review.

## Milestone 1 — Loadable MV3 shell

- Configure Vite multi-entry extension build.
- Add complete Manifest V3 declarations.
- Implement basic service-worker startup.
- Implement Side Panel bootstrap.
- Implement basic content-script health response.
- Implement offscreen document and worker health response.

Exit criteria: extension builds, loads unpacked, opens Side Panel, and all runtime contexts report healthy.

## Milestone 2 — Shared contracts and security core

**Primary owner:** Person 3, with affected-owner review for shared contracts and integration boundaries.

**Working branch:** `codex/person-3-security-core`.

- Implement strict contracts.
- Implement parser, validator, normalization, action-capability mapping, policy, risk checks, and logging.
- Add exhaustive unit and pipeline tests.
- Keep DOM execution disabled.
- Complete the phased tasks and handoffs in the [Person 3 Security and Capability Gate Work Plan](13-person-3-security-work-plan.md).

Exit criteria: deterministic tests prove allowed and blocked decisions, including prompt-injection proposals, and the Person 3 definition of done is satisfied for the security-core scope.

## Milestone 3 — Semantic DOM and controlled executor

- Extract bounded interactive elements.
- Redact sensitive data.
- Add snapshot freshness/versioning.
- Implement supported executor operations.
- Add mutation and SPA handling.

Exit criteria: safe test page can be observed and approved actions execute; stale and blocked actions do not.

## Milestone 4 — Local inference

- Add WebLLM.
- Load Qwen2.5-0.5B-Instruct.
- Add SmolLM2-360M fallback evaluation.
- Enforce structured generation and bounded prompts.
- Add caching, progress, cancellation, and benchmark instrumentation.

Exit criteria: a local model proposes valid actions without any cloud API.

## Milestone 5 — End-to-end workflow

- Implement observe-propose-authorize-execute-repeat orchestration.
- Persist recoverable task state.
- Add stop conditions and maximum-step limits.
- Build blocked-action and error UI.

Exit criteria: search and safe form workflows complete locally with visible security decisions.

## Milestone 6 — Adversarial hardening and demo

- Complete malicious test pages.
- Add prompt-injection, stale-target, unsafe-navigation, and capability-confusion scenarios.
- Capture benchmarks and demo evidence.
- Rehearse offline-capable presentation.

Exit criteria: repeatable hackathon demo with measurable privacy, latency, and security claims.

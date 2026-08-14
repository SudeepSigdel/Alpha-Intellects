# Team Ownership

AegisWeb is organized for four parallel owners with shared contracts and explicit integration boundaries.

## Person 1 — Local AI and inference

Owns:

- WebLLM and WebGPU integration.
- Model selection, loading, caching, and progress.
- Qwen2.5-0.5B-Instruct baseline.
- SmolLM2-360M-Instruct fallback evaluation.
- Prompt construction and structured proposal generation.
- Cancellation, errors, and inference benchmarks.

Must not own authorization or DOM execution.

## Person 2 — DOM and web understanding

Owns:

- Semantic DOM extraction.
- Interactive element identification and labels.
- Snapshot freshness and mutation handling.
- Controlled DOM executor.
- React/Vue controlled inputs.
- SPA navigation and observation.
- Safe and representative page fixtures.

Must consume approved actions only and must not bypass the gate.

## Person 3 — Security and capability gate

Owns:

- Security architecture and threat model.
- Strict action validation.
- Capability policy and deterministic gate.
- Risk classification.
- Prompt-injection defenses outside prompt text.
- Blocked-action reason codes and logging.
- Malicious page fixtures.
- Security unit and integration tests.

Must remain independent of model calls and DOM execution.

Current implementation branch: `codex/person-3-security-core`.

Detailed phases, task IDs, deliverables, integration handoffs, test matrix, and definition of done are maintained in [Person 3 Security and Capability Gate Work Plan](13-person-3-security-work-plan.md).

## Person 4 — Orchestration, UI, and demo

Owns:

- End-to-end workflow state machine.
- Chrome messaging and lifecycle integration.
- Side Panel UI.
- Status, progress, decision, and error states.
- Demo flow, benchmark presentation, and pitch.
- Integration of the other three workstreams.

Must not silently weaken contracts to simplify UI integration.

## Shared ownership

Changes to these areas require affected-owner review:

- `src/contracts/`
- Manifest permissions
- Message schemas
- Workflow state transitions
- Security-sensitive executor behavior
- Model prompt/output schema
- Demo claims and benchmark methodology

## Integration rule

Each owner should deliver small vertical slices with tests. Avoid long-lived branches that redefine shared contracts independently.

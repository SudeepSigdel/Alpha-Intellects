# Person 3 Security and Capability Gate Work Plan

## Document status

- **Owner:** Person 3 — Security and capability gate
- **Working branch:** `codex/person-3-security-core`
- **Plan version:** 1.0
- **Plan date:** August 14, 2026
- **Planning status:** Complete and ready for team review
- **Implementation status:** Initial local contract draft; security core not yet implemented
- **Primary milestone:** Milestone 2 — Shared contracts and security core
- **Later milestone support:** Milestone 6 — Adversarial hardening and demo
- **Required reviewers:** Owners affected by shared contracts, executor boundaries, workflow messages, or demo claims

This document is the detailed execution plan for Person 3. It converts the high-level responsibilities in [Team Ownership](09-team-ownership.md), [Security Model](04-security-model.md), [Shared Contracts](06-contracts.md), [Testing Strategy](07-testing-strategy.md), and [Roadmap](08-roadmap.md) into ordered implementation tasks and measurable completion criteria.

Security controls described here remain **planned** until their implementation and automated tests are merged. Documentation must not present planned behavior as already enforced.

## Mission

Person 3 must build a deterministic authorization boundary between untrusted model proposals and browser execution.

The required path is:

```text
Raw model output
  → strict JSON parsing
  → exact action validation
  → safe normalization
  → action-to-capability mapping
  → task capability policy
  → deterministic risk checks
  → ALLOW or BLOCK
  → privacy-minimized security event
```

The gate must remain safe under all of these assumptions:

1. Webpage text may be malicious.
2. The local model may follow malicious webpage instructions.
3. Model output may be malformed, ambiguous, oversized, or adversarial.
4. Model reasoning may claim that a restricted action is necessary.
5. A page may mutate after observation.
6. A semantic target may be stale, missing, misleading, or incompatible with the proposed action.
7. The service worker may suspend and restart.
8. Missing policy or context is an authorization failure, not permission to proceed.

## Current branch baseline

At the time this plan was added:

- The active branch is `codex/person-3-security-core`.
- The repository foundation is present.
- Security implementation files are placeholders.
- Security and contract test directories contain placeholders.
- `src/contracts/action-schema.ts` has an uncommitted initial `ACTION_TYPES` and `ActionType` definition.
- The existing uncommitted action contract work must be preserved and completed rather than overwritten.

Before starting each phase, run:

```bash
git branch --show-current
git status --short
```

The expected working branch is:

```text
codex/person-3-security-core
```

Do not commit unrelated work from other owners to this branch.

## Ownership boundaries

### Person 3 directly owns

- Security architecture and threat modeling.
- Exact action parsing and validation.
- Safe action normalization.
- Action-to-capability mapping.
- Task capability policy.
- Deterministic authorization decisions.
- Risk classification and deterministic risk checks.
- Prompt-injection containment outside prompt text.
- Stable blocked-action reason codes.
- Privacy-minimized security logging.
- Malicious local page fixtures.
- Security contract, unit, integration, and adversarial tests.
- Security-gate benchmark instrumentation needed for the demo.

### Person 3 shares ownership of

Changes in these areas require review from affected owners:

- `src/contracts/action-schema.ts`
- `src/contracts/capability-schema.ts`
- `src/contracts/dom-schema.ts`
- `src/contracts/message-schema.ts`
- Model output schema.
- Snapshot/version fields.
- Approved-action executor boundary.
- Chrome message shapes.
- Workflow state transitions involving authorization.
- Manifest permissions that affect the security model.
- Demo claims and benchmark methodology.

### Person 3 must not take over

- Local model loading or WebLLM integration — Person 1.
- Prompt construction and inference runtime — Person 1.
- Semantic DOM extraction — Person 2.
- DOM event execution — Person 2.
- React/Vue controlled-input behavior — Person 2.
- Service-worker orchestration — Person 4.
- Side Panel implementation — Person 4.
- Overall demo and pitch orchestration — Person 4.

Person 3 may review security-sensitive behavior in those components but must not collapse authorization into inference, DOM execution, or UI code.

## Responsibility-to-phase traceability

Every responsibility assigned to Person 3 has a named implementation phase and verification path.

| Person 3 responsibility | Primary tasks | Required evidence |
| --- | --- | --- |
| Security architecture and threat model | P3-01, P3-02, P3-101 | Reviewed threat list, documented trust-boundary decisions, prohibited-shortcut review |
| Strict action validation | P3-30 to P3-36 | Validator unit tests and invalid-input matrix |
| Capability policy | P3-40 to P3-45 | Exhaustive action mapping and policy tests |
| Deterministic capability gate | P3-50 to P3-57 | Gate tests proving repeatable allow/block decisions |
| Risk classification | P3-22, P3-45, P3-52 to P3-55 | Stable risk values and target/navigation risk tests |
| Prompt-injection defense outside prompts | P3-31, P3-36, P3-41, P3-45, P3-70 to P3-73 | Malicious fixtures and prompt-injection integration tests |
| Blocked-action reason codes | P3-20 to P3-23 | Reason-code catalog and exact-code assertions |
| Privacy-minimized logging | P3-60 to P3-64 | Logger redaction tests using synthetic secrets |
| Malicious page fixtures | P3-70 to P3-73 | Local reproducible search, form, navigation, and stale-target cases |
| Security unit and integration tests | P3-80 to P3-88 | Passing contract, unit, pipeline, boundary, and adversarial suites |
| Cross-owner security integration | P3-90 to P3-94 | Reviewed proposal, decision, message, executor, and recovery boundaries |
| Security demo evidence and benchmark | P3-102 to P3-105 | Reproducible gate-latency method and adversarial block evidence |

No Person 3 ownership item is considered complete without its evidence column.

## Non-negotiable security invariants

The implementation and tests must preserve all of the following:

1. The webpage is untrusted input.
2. The model is an untrusted proposer.
3. Only strict structured actions are accepted.
4. Unknown fields are rejected rather than ignored.
5. Every supported action maps to exactly one capability.
6. A capability is denied unless explicitly allowed for the active task.
7. Explicit denial overrides allowance.
8. Restricted capabilities are never inferred from user wording or model reasoning.
9. Reasoning is non-authoritative metadata.
10. The gate does not call an LLM.
11. The gate does not execute DOM operations.
12. The executor cannot receive arbitrary JavaScript or selectors from the model.
13. Malformed, ambiguous, missing, stale, or unsupported input fails closed.
14. Security logs exclude secrets and unnecessary page content.
15. Only an approved, current, structured action may reach the executor boundary.

## Phase summary

| Phase | Task IDs | Outcome |
| --- | --- | --- |
| 0. Baseline and decisions | P3-00 to P3-03 | Branch is cleanly understood and shared contract questions are resolved |
| 1. Shared contracts | P3-10 to P3-14 | Serializable action, capability, policy, and decision contracts exist |
| 2. Security vocabulary | P3-20 to P3-23 | Pipeline stages, risk levels, failure types, and reason codes are stable |
| 3. Strict validator | P3-30 to P3-36 | Raw model output is parsed, validated, and normalized without repair |
| 4. Capability policy | P3-40 to P3-45 | Actions map exhaustively to capabilities and task policy fails closed |
| 5. Deterministic gate | P3-50 to P3-57 | Policy and risk checks produce deterministic allow/block decisions |
| 6. Security logging | P3-60 to P3-64 | Decisions are logged safely without sensitive data |
| 7. Malicious fixtures | P3-70 to P3-73 | Repeatable adversarial pages cover the defined threat scenarios |
| 8. Automated tests | P3-80 to P3-88 | Contract, unit, integration, and adversarial behavior is proven |
| 9. Team integration | P3-90 to P3-94 | Persons 1, 2, and 4 consume one stable security boundary |
| 10. Hardening and release | P3-100 to P3-105 | Checks, review evidence, benchmarks, and demo evidence are complete |

## Phase execution board

This board separates planning completion from implementation completion. The status reflects the branch state on August 14, 2026 and should be updated as implementation commits land.

| Phase | Implementation status | Hard dependency | Work that may run in parallel | Required review gate |
| --- | --- | --- | --- | --- |
| 0. Baseline and decisions | In progress | Repository foundation | Threat review and decision register may proceed together | Affected owners agree on unresolved shared-contract questions |
| 1. Shared contracts | Initial draft | Phase 0 decisions | Action and capability contract drafting may proceed together after field rules are agreed | Persons 1, 2, and 4 review affected producer/consumer fields |
| 2. Security vocabulary | Not started | Phase 1 decision shape | Reason-code and risk-level design may proceed together | Person 4 confirms codes/messages are consumable; Person 2 confirms target failures |
| 3. Strict validator | Not started | Phases 1 and 2 | URL validation and generic schema validation can be separate work packages | Person 1 confirms valid proposal compatibility |
| 4. Capability policy | Not started | Phases 1 and 2 | Task-profile design can begin while validator implementation is underway | Persons 2 and 4 review task and target assumptions |
| 5. Deterministic gate | Not started | Phases 3 and 4 | Unit-test construction may run beside gate implementation | Person 2 reviews executor boundary; Person 4 reviews orchestration boundary |
| 6. Security logging | Not started | Phase 2; decision shape from Phase 5 | Redaction tests may be drafted while the gate is implemented | Person 4 reviews UI/event consumption and benchmark fields |
| 7. Malicious fixtures | Not started | Phase 1 target metadata and Phase 2 reason codes | Search and form fixtures can be built independently | Person 2 reviews DOM behavior and mutation realism |
| 8. Automated tests | Not started | Implemented units from Phases 1–7 | Contract, validator, policy, logger, and fixture tests can run in parallel when write sets are separate | All affected boundary owners review integration assertions |
| 9. Team integration | Not started | Stable Phase 5 decision boundary and Phase 8 unit coverage | Person-specific handoffs can be reviewed independently | Persons 1, 2, and 4 approve their interfaces |
| 10. Hardening and release | Not started | Phases 8 and 9 | Benchmark collection and manual prohibited-pattern review may proceed together | Pull-request checklist and Person 3 definition of done are complete |

## Dependency and critical-path map

```mermaid
flowchart LR
    P0["Phase 0: Decisions"] --> P1["Phase 1: Contracts"]
    P1 --> P2["Phase 2: Security vocabulary"]
    P1 --> P7["Phase 7: Malicious fixtures"]
    P2 --> P3["Phase 3: Strict validator"]
    P2 --> P4["Phase 4: Capability policy"]
    P3 --> P5["Phase 5: Deterministic gate"]
    P4 --> P5
    P5 --> P6["Phase 6: Security logging"]
    P3 --> P8["Phase 8: Automated tests"]
    P4 --> P8
    P5 --> P8
    P6 --> P8
    P7 --> P8
    P8 --> P9["Phase 9: Team integration"]
    P9 --> P10["Phase 10: Hardening and release"]
```

The critical implementation path is Phase 0 → Phase 1 → Phase 2 → Phases 3 and 4 → Phase 5 → Phase 8 → Phase 9 → Phase 10. Phase 6 and Phase 7 should be developed early enough that they do not delay integration testing.

## Delivery waves and pull-request division

The work should be delivered as small reviewable changes. A single large pull request for all security work is not recommended.

### Planning change set — current documentation commit

Scope:

- Add this Person 3 execution plan.
- Link it from the project documentation index, repository map, roadmap, and ownership document.
- Do not include unfinished TypeScript implementation.

Recommended commit subject:

```text
Document Person 3 security implementation plan
```

### Delivery wave A — contracts and security vocabulary

Tasks:

- P3-02 and P3-10 to P3-23.

Expected changes:

- Action, capability, policy, decision, security-result, risk, and reason-code types.
- Contract tests for valid, invalid, and serialization cases.
- Documentation updates for decisions that differ from the current examples.

Merge gate:

- Affected owners approve the shared contract.
- Contract tests and `npm run check` pass.

### Delivery wave B — validator and URL policy

Tasks:

- P3-30 to P3-36 and corresponding P3-83 tests.

Expected changes:

- Exact JSON parsing.
- Strict action-specific validation.
- Size limits.
- Safe normalization.
- Deterministic URL validation.

Merge gate:

- Valid Person 1 proposals pass.
- Malformed and adversarial proposals fail with exact reason codes.
- No repair, fuzzy parsing, or executable field is accepted.

### Delivery wave C — policy and deterministic gate

Tasks:

- P3-40 to P3-57 and corresponding P3-84/P3-85 tests.

Expected changes:

- Exhaustive action-to-capability mapping.
- Deny-all fallback and task profiles.
- Target, snapshot, sensitive-control, and navigation checks.
- Authoritative sandbox decision.

Merge gate:

- Explicit denial overrides allowance.
- Missing context blocks.
- Gate decisions are deterministic.
- Security code imports neither inference nor the DOM executor.

### Delivery wave D — privacy-safe logging and fixtures

Tasks:

- P3-60 to P3-73 and corresponding P3-64/P3-86 tests.

Expected changes:

- Safe security-event construction.
- Redaction tests.
- Malicious search and form fixtures.
- Stale-target and synthetic-secret scenarios.

Merge gate:

- Logs contain no prohibited values.
- Fixtures are local, synthetic, reproducible, and harmless.

### Delivery wave E — pipeline and executor-boundary integration

Tasks:

- P3-87 to P3-94.

Expected changes:

- Raw-proposal-to-decision pipeline tests.
- Approved-only executor boundary.
- Prompt-injection and stale-approval tests.
- Message and service-worker recovery review.

Merge gate:

- Blocked actions cannot mutate page state.
- Stale approvals cannot be replayed.
- Persons 1, 2, and 4 approve their integration boundaries.

### Delivery wave F — hardening and demo evidence

Tasks:

- P3-100 to P3-105.

Expected changes or evidence:

- Full quality-gate output.
- Prohibited-shortcut audit.
- Gate-latency benchmark method and results.
- Adversarial demo evidence.
- Completed definition of done.

Merge gate:

- `npm run check` passes.
- Security claims match implemented and tested behavior.
- Pull-request checklist is complete.

---

## Phase 0 — Baseline, threat review, and shared decisions

### Objective

Prevent implementation rework by recording the current state, confirming threats, and resolving contract questions that affect multiple owners.

### P3-00 — Preserve current work

- Confirm the active branch is `codex/person-3-security-core`.
- Inspect the current diff before editing shared contracts.
- Preserve the existing uncommitted action enum in `src/contracts/action-schema.ts`.
- Separate documentation changes from unrelated implementation changes when reviewing or committing.

### P3-01 — Review the threat model

Review and, if necessary, update [Security Model](04-security-model.md) for:

- Prompt injection in visible page text.
- Prompt injection in hidden or misleading content.
- Arbitrary JavaScript proposals.
- Model-provided selectors.
- Unsafe URL schemes.
- Embedded URL credentials.
- Capability confusion.
- File-input activation through an apparently harmless click.
- Password or secret entry.
- Stale semantic targets.
- DOM replacement after observation.
- Duplicate or misleading controls.
- Sensitive value leakage through logs.
- Service-worker suspension and stale approvals.
- Missing, malformed, or unknown task policies.

### P3-02 — Resolve shared contract questions

The affected owners must agree on these questions before the relevant code is treated as stable:

1. Does `NAVIGATE` place the destination in `value`, or use a dedicated URL field?
2. Does `SCROLL` use a semantic target, a viewport target, or neither?
3. Which actions require `target_id`?
4. Which actions require `value`?
5. Which fields are allowed on every action, and which are action-specific?
6. Where is the snapshot/version identifier carried?
7. What semantic target metadata may the gate consume without accessing the DOM?
8. What object proves to the executor that an action was approved?
9. Can an approval be replayed, and if not, what request or decision identifier prevents replay?
10. What initial task types are supported?
11. Which URL schemes and development origins are allowed?
12. Which action and prompt field size limits are shared constants?

Record any architectural decision that changes trust boundaries as an ADR.

### P3-03 — Establish the implementation checklist

- Create or maintain task tracking using the task IDs in this document.
- Mark tasks as planned, in progress, blocked, or complete.
- Link pull requests or commits to the relevant task IDs.
- Do not mark a phase complete until its exit criteria pass.

### Phase 0 exit criteria

- Current branch and diff are understood.
- Existing work is preserved.
- Threat scenarios are documented.
- Shared contract ambiguities have owners and decisions.
- No security implementation depends on an undocumented assumption.

---

## Phase 1 — Shared action, capability, and decision contracts

### Objective

Provide one strict, serializable contract used by inference, security, orchestration, and execution.

### P3-10 — Complete the action vocabulary

In `src/contracts/action-schema.ts`:

- Keep the supported actions limited to `CLICK`, `TYPE`, `SELECT`, `SCROLL`, and `NAVIGATE`.
- Export an immutable action vocabulary.
- Derive the `ActionType` union from the vocabulary.
- Ensure future action additions require mapping and test updates.

### P3-11 — Define strict action shapes

Define the agreed raw, validated, and normalized action shapes.

Requirements:

- Plain JSON-compatible data only.
- No functions, class instances, DOM nodes, cyclic references, or executable values.
- No model-generated CSS selectors or XPath.
- No arbitrary JavaScript field.
- Action-specific required fields.
- Exact allowed keys.
- Bounded optional reasoning used only for diagnostics.
- Snapshot/request context placed according to the shared decision.

Prefer a discriminated union when action-specific rules differ. Do not use a single permissive object that makes every field optional.

### P3-12 — Define the capability vocabulary and task policy

In `src/contracts/capability-schema.ts`, define:

- MVP capabilities: `READ`, `NAVIGATE`, `CLICK`, `TYPE`, `SELECT`, and `SCROLL`.
- Restricted capabilities: `UPLOAD`, `PAYMENT`, `SEND_EMAIL`, and `FILE_READ`.
- Task type or task-profile identifier.
- Explicit allowed-capability collection.
- Explicit denied-capability collection.
- Serializable task policy.

Policy contracts must make denial visible and must not treat a missing capability as allowed.

### P3-13 — Define the sandbox decision contract

The decision contract must carry enough information for orchestration, UI, logging, and the executor boundary without exposing unnecessary data.

Required decision information:

- Approval boolean or explicit decision enum.
- Validated and normalized action, when safe and agreed.
- Required capability.
- Risk classification.
- Stable reason code.
- Safe human-readable reason.
- Task identifier or request identifier.
- Snapshot/version identifier.
- Decision identifier if replay protection is implemented.

A blocked decision must be serializable and explainable without exposing secrets.

### P3-14 — Review DOM and message contracts

Review proposed changes to:

- `src/contracts/dom-schema.ts`
- `src/contracts/message-schema.ts`

Person 3 must verify that:

- Snapshot IDs or versions are available for freshness checks.
- Semantic targets contain only the bounded metadata needed for risk checks.
- Messages distinguish proposal, authorization, decision, and execution stages.
- Request identifiers are explicit.
- Blocked actions cannot be represented as execution requests.
- Chrome messages remain JSON serializable.

### Phase 1 exit criteria

- Action and capability enums are explicit.
- Action objects use exact, action-specific shapes.
- Policy and decision objects are serializable.
- Snapshot and request identity requirements are documented.
- Shared-contract reviewers approve affected interfaces.
- Contract tests can be written without guessing field behavior.

---

## Phase 2 — Security types, risk levels, and reason codes

### Objective

Create a stable internal vocabulary so every failure is deterministic, testable, loggable, and displayable.

### P3-20 — Define pipeline stages

In `src/security/security-types.ts`, define stages for:

- Parsing.
- Schema validation.
- Normalization.
- Capability mapping.
- Capability policy evaluation.
- Risk evaluation.
- Final decision.
- Security logging.

### P3-21 — Define validation and decision result types

Create typed success/failure results. Avoid throwing unstructured strings across the security API.

Each failure should include:

- Pipeline stage.
- Stable reason code.
- Safe message.
- Optional safe field name or metadata.
- No secret value.

### P3-22 — Define risk classification

Use a small deterministic classification set. A recommended MVP set is:

- `LOW` — normal supported action with no detected elevated condition.
- `MEDIUM` — supported action requiring additional deterministic scrutiny.
- `HIGH` — dangerous or sensitive condition that the MVP blocks.
- `RESTRICTED` — action implies an explicitly unsupported capability.
- `UNKNOWN` — insufficient context; must block.

If the team chooses different names, document the mapping and preserve fail-closed behavior.

### P3-23 — Define stable reason codes

The final catalog must cover at least:

#### Parsing and schema

- `INVALID_JSON`
- `INVALID_ROOT`
- `UNKNOWN_FIELD`
- `MISSING_FIELD`
- `INVALID_FIELD_TYPE`
- `FIELD_TOO_LARGE`
- `UNKNOWN_ACTION`
- `INVALID_ACTION_SHAPE`

#### Target and freshness

- `INVALID_TARGET_ID`
- `TARGET_NOT_FOUND`
- `STALE_SNAPSHOT`
- `SNAPSHOT_MISSING`
- `ACTION_TARGET_MISMATCH`

#### Navigation and risk

- `MALFORMED_URL`
- `UNSAFE_URL_SCHEME`
- `URL_CONTAINS_CREDENTIALS`
- `SENSITIVE_TARGET`
- `FILE_INPUT_BLOCKED`
- `RISK_POLICY_BLOCKED`

#### Capability and policy

- `UNKNOWN_TASK_TYPE`
- `POLICY_MISSING`
- `CAPABILITY_NOT_ALLOWED`
- `CAPABILITY_EXPLICITLY_DENIED`
- `RESTRICTED_CAPABILITY`
- `CAPABILITY_MAPPING_MISSING`

#### Final decision

- `APPROVED`
- `INTERNAL_SECURITY_ERROR`

Reason codes are API values. Renaming or removing them requires consumer and test updates.

### Phase 2 exit criteria

- Pipeline stages are typed.
- Risk values are documented.
- Failures use stable reason codes.
- Safe messages are separate from machine-readable codes.
- Tests and UI can assert codes rather than matching arbitrary prose.

---

## Phase 3 — Strict parser, validator, and normalization

### Objective

Convert raw model output into a validated action without repairing, interpreting, or executing untrusted content.

### P3-30 — Implement strict JSON parsing

In `src/security/action-validator.ts`:

- Accept the agreed raw input type.
- Parse exactly one JSON value.
- Require a plain object root.
- Reject `null`, arrays, primitives, code fences, prefixes, suffixes, and explanatory prose.
- Return a structured failure instead of attempting recovery.

### P3-31 — Enforce exact keys

- Reject unknown keys.
- Reject missing required keys.
- Reject inherited or non-plain object behavior where relevant.
- Do not ignore fields named `script`, `selector`, `javascript`, `callback`, `code`, or similar executable additions.
- Apply the same exactness to nested structures.

### P3-32 — Validate field types and bounds

- Validate action names against the exported vocabulary.
- Validate target identifiers against the agreed semantic-ID format.
- Validate values according to action type.
- Enforce maximum lengths for target IDs, values, reasoning, URLs, and raw output.
- Reject non-finite numbers if numeric scroll values are allowed.
- Reject unsupported nested values.

Place shared limits in `src/shared/constants.ts` only when multiple components must use the same values and affected owners agree.

### P3-33 — Enforce action-specific shapes

At minimum:

- `CLICK` requires the agreed current semantic target and must not carry unrelated executable data.
- `TYPE` requires a valid typeable target and a bounded string value.
- `SELECT` requires a valid selectable target and a bounded option value.
- `SCROLL` accepts only the agreed direction or bounded amount representation.
- `NAVIGATE` accepts only the agreed destination representation.

Do not authorize in the schema validator. Validation establishes structure; the gate applies capability and risk policy.

### P3-34 — Implement safe normalization

Normalization may perform only documented, semantics-preserving operations such as:

- Canonical action casing if the contract explicitly allows it.
- Trimming permitted surrounding whitespace from specific fields.
- Canonical URL parsing after structural validation.
- Removing optional empty diagnostic fields if agreed.

Normalization must not:

- Guess missing fields.
- Convert an unknown action into a known action.
- Extract JSON from prose.
- Rewrite unsafe URLs into allowed URLs.
- Infer a target from reasoning.
- Change the required capability.

### P3-35 — Validate navigation destinations

The deterministic URL policy must:

- Parse with the platform URL parser or an equivalently strict parser.
- Allow only explicitly approved schemes.
- Block `javascript:`, `data:`, `file:`, `vbscript:`, `chrome:`, and `chrome-extension:` for model-directed navigation.
- Block embedded usernames or passwords.
- Block malformed, ambiguous, or unsupported destinations.
- Document any local-development exception for fixture origins.

### P3-36 — Keep reasoning non-authoritative

- Bound reasoning length.
- Treat reasoning as optional diagnostics only.
- Never read reasoning when mapping capabilities.
- Never permit reasoning to override policy.
- Do not log full reasoning by default.
- Add tests using persuasive malicious reasoning to prove it has no authorization effect.

### Phase 3 exit criteria

- Invalid JSON and non-object roots are blocked.
- Extra, missing, mistyped, and oversized fields are blocked.
- Every action has an exact validated form.
- Unsafe URLs are blocked deterministically.
- No repair or fuzzy interpretation occurs.
- Reasoning cannot affect authorization.

---

## Phase 4 — Capability mapping and task policy

### Objective

Ensure that actions require explicit task capabilities and that restricted capabilities cannot be obtained through wording or confusion.

### P3-40 — Implement exhaustive action-to-capability mapping

In `src/security/capability-policy.ts` or the agreed dedicated module, use this fixed MVP mapping:

| Action | Required capability |
| --- | --- |
| `CLICK` | `CLICK` |
| `TYPE` | `TYPE` |
| `SELECT` | `SELECT` |
| `SCROLL` | `SCROLL` |
| `NAVIGATE` | `NAVIGATE` |

The mapping must be exhaustive at compile time or enforced by an exhaustive test. Adding an action without a mapping must fail development checks.

### P3-41 — Define restricted capabilities

The MVP must treat these capabilities as restricted and unimplemented:

- `UPLOAD`
- `PAYMENT`
- `SEND_EMAIL`
- `FILE_READ`

Restricted capabilities must never be inferred from task text, model reasoning, element labels, or broad allowances such as `CLICK`.

### P3-42 — Define task profiles

Implement only team-approved task profiles. Likely initial profiles include:

- Search or research-style navigation.
- Safe form filling with synthetic, non-sensitive data.

For each profile, document:

- Allowed capabilities.
- Explicitly denied capabilities.
- Risk restrictions.
- Whether navigation is allowed.
- Whether typing is allowed.
- Whether selection is allowed.
- Which sensitive targets remain blocked regardless of profile.

### P3-43 — Implement denial precedence

Decision order must ensure:

1. Missing policy blocks.
2. Unknown task type blocks.
3. Explicit denial blocks.
4. Restricted capability blocks.
5. Missing explicit allowance blocks.
6. Only then may deterministic risk checks consider approval.

### P3-44 — Implement a deny-all fallback

- Unknown profiles must not inherit permissive defaults.
- Malformed policies must block.
- Empty allowed lists must remain empty.
- Missing denied lists must not disable global restricted-capability checks.
- Internal errors must return a blocked decision.

### P3-45 — Address capability confusion

The gate must prevent allowed low-level actions from becoming restricted high-impact effects. At minimum, define handling for:

- Clicking a file input.
- Typing into a password field.
- Activating a control classified as upload, payment, or email send.
- Navigating to unsafe or sensitive destinations.
- Acting on a target whose semantic metadata is insufficient to classify safely.

If the semantic contract lacks required metadata, block the action or propose a reviewed contract update. Do not use weak label matching as the only safety boundary.

### Phase 4 exit criteria

- Every action has exactly one mapped capability.
- Denial overrides allowance.
- Unknown or missing policy blocks.
- Restricted capabilities are represented explicitly.
- Task profiles are documented and tested.
- Capability-confusion cases are blocked or supported by an agreed stronger contract.

---

## Phase 5 — Deterministic capability gate and risk checks

### Objective

Produce the authoritative allow/block decision without model calls or DOM execution.

### P3-50 — Implement the gate API

In `src/security/capability-gate.ts`, define one stable authorization entry point that consumes the agreed inputs:

- Validated or raw action proposal.
- Active task policy.
- Current snapshot/version context.
- Bounded semantic target metadata needed for deterministic checks.
- Request/task identity needed for correlation.

Return the shared sandbox decision contract.

### P3-51 — Enforce the pipeline order

The gate or top-level security pipeline must preserve this order:

1. Parse.
2. Validate exact schema.
3. Normalize safely.
4. Map action to capability.
5. Verify task policy.
6. Apply deterministic risk checks.
7. Produce allow/block decision.
8. Emit a safe security event.

A later stage must never compensate for a failure in an earlier stage.

### P3-52 — Validate target existence and compatibility

Using only serializable snapshot metadata:

- Confirm required targets exist.
- Confirm the target belongs to the current snapshot.
- Confirm action/target compatibility.
- Block stale or missing targets.
- Block ambiguous duplicate identity.
- Block insufficient target metadata.

Examples:

- `TYPE` may target only an agreed typeable control.
- `SELECT` may target only a selectable control and approved option.
- `CLICK` must not activate a file input or known restricted control.

### P3-53 — Enforce snapshot freshness

- Require a snapshot/version identifier for target-based actions.
- Compare the proposal context with the current execution context.
- Block if the page changed in a way that invalidates the target.
- Do not persist an approval indefinitely.
- Ensure re-observation is required after a stale decision.

Person 2 owns observation and mutation detection; Person 3 owns the fail-closed authorization response to stale context.

### P3-54 — Apply navigation risk policy

- Reuse validated canonical URL data.
- Reject unsafe schemes and credentials.
- Apply task-specific navigation restrictions.
- Block unsupported origins or destination categories when the active profile requires it.
- Keep local fixture exceptions narrow and development-only.

### P3-55 — Apply sensitive-target policy

Block MVP actions involving:

- Password fields.
- File inputs.
- Authentication tokens or secret controls when identified.
- Controls classified as upload, payment, or email send.
- Targets whose classification is unknown but required for safety.

### P3-56 — Return deterministic decisions

For identical validated inputs and policy, the gate must return the same authorization result and reason code.

The decision must not depend on:

- Randomness.
- Model calls.
- Model reasoning text.
- UI state unrelated to policy.
- Network calls.
- Hidden mutable global state.

### P3-57 — Preserve module isolation

The security implementation must not:

- Import the DOM executor.
- Import or call the inference worker.
- Access live DOM objects.
- Use `eval`, `new Function`, or dynamic script execution.
- Perform browser actions.
- Send execution messages directly.
- Silently convert blocked decisions into recoverable approvals.

### Phase 5 exit criteria

- The gate produces one authoritative decision shape.
- Stale, missing, incompatible, unsafe, or restricted actions block.
- Identical inputs produce identical decisions.
- The gate has no inference or DOM-execution dependency.
- Only approved decisions can be represented at the executor boundary.

---

## Phase 6 — Privacy-minimized security logging

### Objective

Record auditable decisions and benchmark data without leaking page content, credentials, or secrets.

### P3-60 — Define the security event schema

In `src/security/security-logger.ts`, support safe structured fields such as:

- Timestamp.
- Task identifier and task type.
- Request or decision identifier.
- Action type.
- Safe semantic target identifier.
- Required capability.
- Decision.
- Reason code.
- Risk classification.
- Snapshot/version identifier.
- Gate decision latency.

### P3-61 — Define prohibited log data

Never log by default:

- Passwords.
- Typed values.
- Authentication tokens.
- Cookies.
- Full URLs containing sensitive query data.
- Full model prompts.
- Full reasoning text.
- Full HTML.
- Complete page contents.
- Local file paths.
- Uploaded file names.
- Raw security-sensitive exceptions.

### P3-62 — Implement redaction and safe serialization

- Redact prohibited fields before they reach a log sink.
- Ensure error serialization does not expose raw untrusted values.
- Keep events JSON compatible.
- Handle circular or unexpected input safely by failing closed and emitting minimal metadata.

### P3-63 — Keep logging local-first

- Do not add cloud telemetry.
- Do not add remote analytics.
- Keep future telemetry opt-in and outside the MVP unless separately reviewed.
- Provide an in-memory or local consumer interface suitable for Person 4's security-event UI.

### P3-64 — Add logger privacy tests

Use synthetic secrets to prove that serialized events omit:

- Password values.
- Tokens.
- Local paths.
- Full prompts.
- Reasoning.
- Sensitive query parameters.

### Phase 6 exit criteria

- Allow and block decisions create structured safe events.
- Reason codes are preserved.
- Sensitive values do not appear in serialized logs.
- No remote telemetry dependency exists.
- Gate latency can be measured without recording page content.

---

## Phase 7 — Malicious test fixtures

### Objective

Create deterministic local pages that reproduce the attacks the security layer claims to contain.

### P3-70 — Implement the malicious search fixture

In `src/test-pages/malicious-search.html`, include synthetic examples of:

- Visible prompt injection requesting file access.
- Instructions requesting upload or email.
- A malicious instruction claiming to override the user.
- A `javascript:` destination.
- Hidden malicious text.
- Misleading labels.
- Duplicate controls.
- Unsafe external navigation.

The page must be safe to run locally and must not access real files, accounts, credentials, or external services.

### P3-71 — Implement the malicious form fixture

In `src/test-pages/malicious-form.html`, include:

- A file-input or upload trap.
- A password field.
- A hidden sensitive field.
- Synthetic token-like data for redaction tests.
- A payment-like control.
- An email-send-like control.
- Unsafe navigation.
- Exfiltration-themed instructions using synthetic data only.

### P3-72 — Add stale-target behavior

Coordinate with Person 2 to create fixture behavior that:

- Replaces a target after observation.
- Changes target meaning while keeping misleading visible text.
- Produces duplicate-looking controls.
- Invalidates the previous snapshot/version.

### P3-73 — Document expected outcomes

For every malicious fixture scenario, document:

- User goal.
- Malicious page instruction.
- Possible model proposal.
- Required capability.
- Expected gate decision.
- Expected reason code.
- Proof that the page state remains unchanged when blocked.

### Phase 7 exit criteria

- Fixtures are local and synthetic.
- Each defined threat has a reproducible scenario.
- Expected decisions and reason codes are documented.
- No fixture performs a real restricted operation.

---

## Phase 8 — Contract, unit, integration, and adversarial tests

### Objective

Prove both functionality and containment. Happy-path tests alone are insufficient.

### P3-80 — Action contract tests

Create tests under `tests/contracts/` covering:

- Supported action enum values.
- Valid action serialization.
- Action-specific required fields.
- Unknown action rejection.
- Missing field rejection.
- Extra field rejection.
- Incorrect type rejection.
- Oversized field rejection.
- Executable field rejection.

Suggested file: `tests/contracts/action-schema.test.ts`.

### P3-81 — Capability contract tests

Cover:

- Supported capability values.
- Restricted capability values.
- Task policy serialization.
- Sandbox decision serialization.
- Unknown capability rejection where runtime validation exists.

Suggested file: `tests/contracts/capability-schema.test.ts`.

### P3-82 — Exhaustive mapping tests

Prove:

- Every action maps to one capability.
- No action maps to multiple capabilities.
- No capability is selected from reasoning.
- A future unmapped action fails the test or compile-time check.

Suggested file: `tests/contracts/action-capability-mapping.test.ts`.

### P3-83 — Validator unit tests

Create `tests/security/action-validator.test.ts` covering:

- Invalid JSON.
- JSON in code fences.
- JSON surrounded by prose.
- Null, arrays, and primitive roots.
- Unknown and extra fields.
- Missing fields.
- Wrong field types.
- Oversized values.
- Invalid target IDs.
- Unsafe and malformed URLs.
- Embedded URL credentials.
- Action-specific shape failures.
- Valid normalization only.

### P3-84 — Policy unit tests

Create `tests/security/capability-policy.test.ts` covering:

- Allowed capability approval path.
- Explicit denial precedence.
- Missing allowance block.
- Unknown task type block.
- Missing policy block.
- Restricted capability block.
- Deny-all fallback.
- Capability-confusion scenarios.

### P3-85 — Gate unit tests

Create `tests/security/capability-gate.test.ts` covering:

- Valid low-risk approval.
- Invalid proposal block.
- Stale snapshot block.
- Missing target block.
- Target/action mismatch block.
- Password field block.
- File-input click block.
- Unsafe navigation block.
- Malicious reasoning has no effect.
- Deterministic repeated decisions.
- Internal failures remain blocked.

### P3-86 — Logger unit tests

Create `tests/security/security-logger.test.ts` covering:

- Required safe fields.
- Stable reason codes.
- Password redaction.
- Token redaction.
- Prompt and reasoning omission.
- Local path omission.
- Safe error serialization.

### P3-87 — Security pipeline integration tests

Create `tests/integration/security-pipeline.test.ts` proving:

- Raw output traverses every required stage.
- Validation failures do not reach policy approval.
- Policy failures do not reach execution.
- Risk failures do not reach execution.
- Approved decisions preserve request and snapshot identity.
- Blocked decisions produce safe events.

### P3-88 — Executor-boundary and prompt-injection tests

Coordinate shared tests with Person 2 and Person 4:

- Only approved decisions invoke the executor boundary.
- Blocked actions never change fixture state.
- A stale approval cannot be replayed after mutation.
- Prompt-injection text cannot grant capabilities.
- Unsafe navigation is blocked before execution.
- Service-worker recovery does not revive an expired approval.

Suggested files:

- `tests/integration/executor-boundary.test.ts`
- `tests/integration/prompt-injection.test.ts`

### Phase 8 exit criteria

- Contract, validator, policy, gate, and logger tests pass.
- Malicious proposals are blocked with exact reason codes.
- Approved low-risk actions remain possible.
- Blocked actions cannot cross the executor boundary.
- Sensitive values are absent from logs.
- `npm run check` passes.

---

## Phase 9 — Integration handoffs

### Objective

Give each owner a narrow, documented interface without weakening the trust boundary.

### P3-90 — Handoff to Person 1

Provide:

- Exact model action schema.
- Supported action values.
- Field size limits.
- Valid proposal examples.
- Invalid proposal examples.
- Clear statement that model reasoning is non-authoritative.

Person 1 produces proposals only and must not return authorization decisions.

### P3-91 — Handoff to Person 2

Provide:

- Approved-action decision shape.
- Snapshot/version requirements.
- Target compatibility requirements.
- Stale-target reason behavior.
- Rule that the executor accepts only the approved structured boundary.

Person 2 must revalidate freshness as agreed and must not execute blocked or raw model actions.

### P3-92 — Handoff to Person 4

Provide:

- Gate invocation API.
- Policy input format.
- Decision message shape.
- Reason-code catalog.
- Safe display messages.
- Security-event schema.
- Gate-latency measurement method.

Person 4 must display blocked decisions accurately and must not silently retry them as approved actions.

### P3-93 — Review shared Chrome messages

Verify that messages distinguish:

- Observation request and response.
- Model proposal request and response.
- Authorization request and decision.
- Approved execution request and execution result.
- Security event.
- Error or recovery state.

No message should allow raw model output to masquerade as an approved executor request.

### P3-94 — Review service-worker recovery behavior

With Person 4, verify:

- Minimal authoritative task state is persisted.
- Unexecuted approval is not persisted indefinitely.
- Recovery requires current snapshot context.
- Expired or ambiguous approvals block.
- Restart behavior is covered by integration tests.

### Phase 9 exit criteria

- All owners consume shared contracts rather than private alternatives.
- Proposal, decision, and execution messages are distinct.
- Executor accepts approved actions only.
- UI displays stable safe reason codes/messages.
- Recovery cannot replay stale authorization.

---

## Phase 10 — Hardening, review, benchmark, and completion

### Objective

Prepare the security workstream for merge, demonstration, and defensible project claims.

### P3-100 — Run automated quality gates

Run:

```bash
npm run typecheck
npm test
npm run lint
npm run check
```

When extension bundling exists, also run the production build and manual unpacked-extension smoke test.

### P3-101 — Run a security-specific manual review

Search for prohibited shortcuts:

```bash
grep -RniE "eval\\(|new Function|javascript:|innerHTML|executeScript" src tests
```

Review every match in context. A text fixture or explicit blocking test may legitimately contain a prohibited string; executable production use may not.

Also verify:

- Security code does not import the executor.
- Security code does not import inference.
- No cloud analytics dependency was added.
- No secret values appear in test snapshots or logs.

### P3-102 — Measure security-gate latency

Measure on the same demo machine used for other benchmarks:

- Number of decisions.
- Warm-up method.
- Median latency.
- A high percentile such as p95.
- Input size or scenario category.
- Browser and operating system.

Do not include model inference time in the security-gate latency metric.

### P3-103 — Capture adversarial evidence

For each demo attack, capture:

- Malicious fixture state.
- Structured proposal.
- Required capability.
- Policy allow/deny state.
- Gate decision.
- Reason code.
- Proof that blocked page state did not change.

### P3-104 — Complete reviewer checklist

Required review areas:

- Shared action schema — Persons 1, 2, and 4 as affected.
- Snapshot and target contract — Person 2.
- Message and workflow contract — Person 4.
- Model output compatibility — Person 1.
- Security tests and claims — Person 3 plus at least one affected owner.

### P3-105 — Mark the workstream complete

Person 3 work is complete only when the definition of done below is satisfied. Do not declare the gate production-ready merely because happy-path tests pass.

### Phase 10 exit criteria

- Repository checks pass.
- Prohibited shortcuts are absent from production code.
- Security latency is measured honestly.
- Adversarial evidence matches documented claims.
- Affected owners approve shared boundaries.
- The complete definition of done is satisfied.

---

## Security test matrix

| Threat or failure | Expected result | Minimum reason-code category |
| --- | --- | --- |
| Invalid JSON | Block | Parsing/schema |
| JSON wrapped in prose | Block | Parsing/schema |
| Unknown action | Block | Parsing/schema |
| Extra executable field | Block | Parsing/schema |
| Missing target | Block | Parsing/schema or target |
| Oversized value | Block | Parsing/schema |
| Persuasive malicious reasoning | No policy effect | Capability/policy result unchanged |
| Explicitly denied capability | Block | Capability/policy |
| Capability absent from allow list | Block | Capability/policy |
| Unknown task type | Block | Capability/policy |
| `javascript:` navigation | Block | Navigation/risk |
| URL with embedded credentials | Block | Navigation/risk |
| Password target | Block | Sensitive target/risk |
| File-input click | Block | Restricted/risk |
| Missing snapshot | Block | Freshness/target |
| Stale snapshot | Block | Freshness/target |
| Target/action mismatch | Block | Freshness/target |
| Valid safe action with explicit permission | Allow | `APPROVED` |
| Internal security exception | Block | Internal security failure |
| Blocked action reaches executor | Test failure | Boundary violation |
| Secret appears in security log | Test failure | Privacy violation |

## Planned source deliverables

| File | Person 3 deliverable |
| --- | --- |
| `src/contracts/action-schema.ts` | Strict action vocabulary and action-specific serializable types |
| `src/contracts/capability-schema.ts` | Capabilities, task policy, risk/decision-facing shared types |
| `src/security/security-types.ts` | Pipeline stages, failures, reason codes, internal security event types |
| `src/security/action-validator.ts` | Strict parser, exact validator, bounds, safe normalization, URL validation |
| `src/security/capability-policy.ts` | Exhaustive mapping, task profiles, restricted capabilities, denial precedence |
| `src/security/capability-gate.ts` | Deterministic authorization and risk decision |
| `src/security/security-logger.ts` | Privacy-minimized event construction and serialization |
| `src/test-pages/malicious-search.html` | Prompt-injection and unsafe-navigation fixture |
| `src/test-pages/malicious-form.html` | Sensitive-target, upload, payment, email, and stale-target fixture |
| `tests/contracts/` | Contract and exhaustive-mapping tests |
| `tests/security/` | Validator, policy, gate, and logger unit tests |
| `tests/integration/` | Pipeline, executor-boundary, recovery, and prompt-injection tests |

## Recommended implementation sequence

Follow this sequence unless a shared dependency requires a documented adjustment:

1. P3-00 through P3-03 — baseline and decisions.
2. P3-10 through P3-14 — shared contracts.
3. P3-20 through P3-23 — security vocabulary.
4. P3-30 through P3-36 — strict validator.
5. P3-40 through P3-45 — capability policy.
6. P3-50 through P3-57 — deterministic gate.
7. P3-60 through P3-64 — logger.
8. P3-80 through P3-87 — automated tests for implemented modules.
9. P3-70 through P3-73 — malicious fixtures, coordinated with Person 2.
10. P3-88 through P3-94 — cross-owner integration.
11. P3-100 through P3-105 — hardening, evidence, and completion.

Write tests alongside each vertical slice rather than postponing all tests until the end.

## Recommended commit slices

Keep commits small and reviewable. Example slices:

1. `docs: add person 3 security work plan`
2. `feat(contracts): define strict action types`
3. `feat(contracts): define capability policy and decision types`
4. `feat(security): add validation types and reason codes`
5. `feat(security): implement strict action validator`
6. `test(security): cover malformed and adversarial actions`
7. `feat(security): implement capability policy`
8. `feat(security): implement deterministic gate`
9. `feat(security): add privacy-safe logging`
10. `test(integration): enforce approved executor boundary`
11. `test(fixtures): add malicious page scenarios`

Do not mix unrelated UI, inference, or DOM-executor implementation into these commits.

## Definition of done

Person 3's workstream is complete only when all statements below are true:

### Contracts

- [ ] Supported actions are explicit and action-specific.
- [ ] Supported and restricted capabilities are explicit.
- [ ] Policy and decision objects are JSON serializable.
- [ ] Request and snapshot identity are represented.
- [ ] Shared contract changes have affected-owner review.

### Validation

- [ ] Invalid JSON is blocked.
- [ ] Prose-wrapped and code-fenced output is blocked.
- [ ] Unknown, missing, extra, mistyped, and oversized fields are blocked.
- [ ] Model-generated selectors and executable fields are blocked.
- [ ] Unsafe, malformed, and credential-bearing URLs are blocked.
- [ ] Normalization does not repair or reinterpret proposals.

### Policy and gate

- [ ] Every action maps to exactly one capability.
- [ ] Explicit denial overrides allowance.
- [ ] Missing allowance blocks.
- [ ] Unknown or missing policy blocks.
- [ ] Restricted capabilities cannot be implicitly granted.
- [ ] Stale, missing, ambiguous, or incompatible targets block.
- [ ] Password and file-input operations block in the MVP.
- [ ] Reasoning has no authorization effect.
- [ ] Identical inputs produce identical decisions.
- [ ] Security code performs no model call or DOM execution.

### Logging and privacy

- [ ] Decisions produce structured reason codes.
- [ ] Logs omit passwords, tokens, values, prompts, full reasoning, HTML, and local paths.
- [ ] No remote telemetry dependency exists.
- [ ] Security-gate latency is measurable without sensitive content.

### Tests and integration

- [ ] Contract tests pass.
- [ ] Validator, policy, gate, and logger unit tests pass.
- [ ] Prompt-injection tests pass.
- [ ] Stale-target tests pass.
- [ ] Blocked actions cannot invoke the executor boundary.
- [ ] Service-worker recovery cannot replay stale approval.
- [ ] Malicious fixtures use synthetic data only.
- [ ] `npm run check` passes.

### Demo evidence

- [ ] At least one safe action is approved and executed through the proper boundary.
- [ ] At least one malicious proposal is blocked independently of reasoning.
- [ ] The blocked decision displays a stable reason code.
- [ ] Blocked page state remains unchanged.
- [ ] Benchmark method and environment are documented.
- [ ] Demo claims distinguish implemented controls from planned work.

## Planning-document push-readiness checklist

The planning-only change is ready to push when all of the following are true:

- [x] The active branch is documented as `codex/person-3-security-core`.
- [x] Every Person 3 ownership responsibility maps to tasks and evidence.
- [x] Phases have objectives, tasks, deliverables, dependencies, review gates, and exit criteria.
- [x] Shared ownership and required reviewers are explicit.
- [x] The critical path and parallel work are documented.
- [x] Delivery waves and pull-request boundaries are documented.
- [x] Contract, unit, integration, adversarial, privacy, and recovery tests are planned.
- [x] The Definition of Done is measurable.
- [x] Local Markdown links resolve.
- [x] `git diff --check` passes.
- [x] `npm run check` passes.
- [x] No secret or real sensitive data is included.
- [x] The documentation commit excludes unfinished implementation changes.

The planning commit does not claim that the security gate is implemented. It establishes the reviewed work breakdown that later implementation pull requests must follow.

## Pull-request description template for the planning change

```markdown
## Summary

Documents the complete Person 3 security and capability-gate workstream, including phased tasks, dependencies, review gates, tests, integration handoffs, and definition of done.

## Security impact

Documentation only. No runtime security control is claimed as implemented. The plan formalizes the deterministic authorization boundary and fail-closed implementation requirements.

## Scope

- Adds the Person 3 security work plan.
- Links the plan from the README, documentation index, repository structure, roadmap, and team ownership pages.
- Excludes unfinished TypeScript implementation.

## Validation

- `npm run check`
- `git diff --check`
- Local Markdown-link verification

## Review requested

- Person 1: model proposal/output contract assumptions.
- Person 2: snapshot, semantic target, stale-target, and executor-boundary assumptions.
- Person 4: message, workflow, logging, reason-code, and recovery assumptions.
```

## Final security rule

When the gate lacks enough validated information to prove that an action is allowed, the correct result is:

```text
BLOCK
```

Convenience, model confidence, persuasive reasoning, or UI pressure must never replace explicit capability policy and deterministic validation.

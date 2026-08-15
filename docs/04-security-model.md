# Security Model

## Security objective

AegisWeb must remain safe even when webpage content manipulates the model into proposing an unsafe action. The system prompt is defense-in-depth, not the authorization boundary.

## Primary invariants

1. The webpage is untrusted input.
2. The local model is an untrusted proposer.
3. Only strict structured actions are accepted.
4. Every supported action maps to exactly one explicit capability.
5. A capability is denied unless explicitly allowed for the active task.
6. Explicit denial overrides allowance.
7. Restricted capabilities are never inferred from task wording.
8. The gate does not call an LLM.
9. The gate does not execute DOM operations.
10. The executor cannot accept arbitrary JavaScript.
11. Model reasoning never changes authorization.
12. Security decisions are logged without unnecessary sensitive data.

## Required pipeline

```text
Raw model output
  → JSON parsing
  → exact action schema validation
  → safe normalization
  → action-to-capability lookup
  → task capability check
  → deterministic risk/policy check
  → ALLOW or BLOCK
```

Failures are closed: malformed, unknown, incomplete, stale, or ambiguous actions must be blocked.

## Action-to-capability mapping

| Action | Required capability |
| --- | --- |
| `CLICK` | `CLICK` |
| `TYPE` | `TYPE` |
| `SELECT` | `SELECT` |
| `SCROLL` | `SCROLL` |
| `NAVIGATE` | `NAVIGATE` |

No action may dynamically choose a capability based on model reasoning.

## Threats and controls

### Prompt injection in webpage text

**Threat:** Page text instructs the model to ignore the user and upload files.

**Controls:** Semantic extraction marks page content as untrusted; schema rejects unsupported actions; the policy denies `UPLOAD` and `FILE_READ`; the executor has no implementation for those capabilities.

### Arbitrary JavaScript proposal

**Threat:** Model emits script, selector code, event-handler source, or a `javascript:` URL.

**Controls:** Exact keys and enums; safe URL scheme policy; no `eval`, `new Function`, inline remote code, or script execution endpoint.

### Capability confusion

**Threat:** A low-risk task is used to trigger a higher-risk side effect.

**Controls:** Task-specific allow/deny sets, action-capability mapping, denial precedence, future confirmation layer for high-risk operations.

### Stale semantic target

**Threat:** `e2` referred to one element before a page mutation and another afterward.

**Controls:** Snapshot versioning, target revalidation, freshness checks, and re-observation before execution.

### Sensitive value leakage

**Threat:** Passwords, tokens, hidden controls, or unrelated content enter prompts or logs.

**Controls:** Bounded extraction, password redaction, hidden-element exclusion, allowlisted attributes, privacy-minimized logs, no remote inference.

### Service-worker suspension

**Threat:** Authorization or workflow state is lost when Chrome suspends the worker.

**Controls:** Persist minimal authoritative task state and design handlers to recover safely. Never persist an unexecuted approval indefinitely.

## Human confirmation

The MVP's restricted capabilities remain unimplemented. Future high-risk operations, including payment, email sending, upload, and sensitive navigation, require a separate human-confirmation state after deterministic policy approval and immediately before execution.

## Security logging

Recommended fields:

- Timestamp.
- Task identifier and type.
- Action type.
- Semantic target identifier, when safe.
- Required capability.
- Decision.
- Deterministic reason code.
- Risk classification.
- Snapshot/version identifier.

Do not log raw password values, full page HTML, local file paths, authentication tokens, or complete model prompts by default.

## Local voice-input boundary

Voice dictation is an input convenience, not an authorization mechanism. It only updates the Side Panel task prompt and never starts planning or browser execution.

- Speech recognition is permitted only when Chrome exposes the on-device Web Speech API and accepts `processLocally: true`.
- AegisWeb does not fall back to server-based speech recognition.
- Microphone capture starts only after the user presses the microphone control and stops when the Side Panel is hidden, unmounted, or the task begins.
- Offline language-pack installation is a separate explicit user action. Downloading a pack may require network access, but captured audio and recognition results are processed locally after installation.
- Audio is neither retained nor written to extension storage. The selected language may be stored; dictated text is handled through the same task-prompt state as typed text.
- Voice-specific diagnostics must contain state and reason codes only, never audio or transcript text.

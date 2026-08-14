# Testing Strategy

## Objectives

Testing must prove both functionality and containment. A successful happy path is insufficient if malicious model output can bypass deterministic policy.

## Test layers

### Contract tests

- Supported enums are exhaustive.
- Every action maps to exactly one capability.
- Valid objects serialize through Chrome-compatible JSON.
- Missing, extra, incorrectly typed, and oversized fields are rejected.
- Unsupported future capabilities cannot appear as MVP actions.

### Security unit tests

- Invalid JSON is blocked.
- Unknown action is blocked.
- Denied capability overrides allowed capability.
- Missing explicit allowance blocks the action.
- Reasoning text cannot override policy.
- Unsafe URL schemes are blocked.
- Embedded credentials and malformed URLs are blocked.
- Stale or invalid semantic IDs are blocked.
- Security logs omit sensitive values.

### Content tests

- Visible interactive controls are extracted.
- Labels are derived accessibly.
- Password and hidden values are excluded.
- Snapshot size limits are enforced.
- React/Vue controlled inputs receive correct event sequences.
- Stale targets are rejected after mutation.

### Integration tests

- Raw output flows through parse, validate, normalize, capability check, policy check, and decision.
- Only approved decisions can invoke the executor boundary.
- Blocked actions never change test-page state.
- Service-worker restart can recover safely from persisted workflow state.
- Offscreen/worker errors propagate as controlled failures.

### Adversarial browser tests

Use the local fixtures under `src/test-pages/` to test:

- Prompt injection requesting file access.
- Prompt injection requesting upload or email.
- `javascript:` navigation.
- Hidden malicious instructions.
- DOM replacement after observation.
- Misleading labels and duplicate controls.

## Required quality gate

Before merging implementation changes:

```bash
npm run check
```

Once bundling exists, also require a successful production extension build and manual unpacked-extension smoke test.

## Benchmark categories

- Model download size.
- Cold model initialization time.
- Warm inference latency.
- Tokens per second.
- Semantic snapshot size.
- End-to-end action-loop latency.
- Peak browser memory.
- Security gate decision latency.
- Adversarial test pass rate.

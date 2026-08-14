# Git Workflow

## Default branch

`main` is the integration branch and should remain demonstrable.

## Branch naming

Preferred prefixes:

- `feature/` — product capability
- `security/` — gate, policy, logging, adversarial work
- `inference/` — WebLLM, model, worker, benchmark work
- `dom/` — parser, observer, executor work
- `ui/` — Side Panel and presentation work
- `fix/` — bug fix
- `docs/` — documentation-only change
- `codex/` — Codex-created working branch

Examples:

```text
security/action-schema-validator
dom/semantic-input-extraction
inference/webllm-worker-bootstrap
ui/blocked-action-card
```

## Commit guidance

Use short imperative subjects:

```text
Initialize AegisWeb repository foundation
Add deterministic capability policy tests
Implement semantic select extraction
Document MV3 offscreen lifecycle
```

Each commit should be coherent and should not mix unrelated formatting, dependency, and feature changes.

## Pull-request requirements

- Explain the user-visible or architectural change.
- Identify security impact.
- List tests run.
- Include screenshots for UI changes.
- Include benchmark method and device for performance claims.
- Update docs and contracts when affected.
- Do not merge with failing `npm run check`.

## Shared-contract changes

A contract change must include:

1. Producer updates.
2. Consumer updates.
3. Validator updates.
4. Tests for valid and invalid cases.
5. Documentation changes.
6. Review from affected owners.

## Secret handling

Never commit API keys, tokens, private model registry credentials, browser profiles, downloaded sensitive data, or captured real-user page contents.

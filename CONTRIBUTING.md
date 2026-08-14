# Contributing to AegisWeb

## Before starting

1. Read the project overview, architecture, security model, and shared contracts in `docs/`.
2. Confirm the workstream owner and affected shared interfaces.
3. Start from the latest `main` branch.
4. Create a focused branch using the conventions in `docs/10-git-workflow.md`.

## Development requirements

- Keep TypeScript strict.
- Prefer small pure functions.
- Avoid implicit global mutable state.
- Do not add `eval`, `new Function`, remote script loading, or runtime-downloaded executable JavaScript.
- Do not add a cloud LLM fallback.
- Keep model proposal, security decision, and DOM execution separate.
- Add tests for every security-sensitive branch.
- Update docs when architecture, contracts, permissions, or workflow behavior changes.

## Quality gate

Run before opening a pull request:

```bash
npm run check
```

Once extension bundling exists, also run the production build and unpacked-extension smoke test.

## Pull-request checklist

- [ ] Scope is focused.
- [ ] Tests cover the change.
- [ ] Security impact is explained.
- [ ] Shared contracts are updated consistently.
- [ ] Documentation is updated.
- [ ] No secrets or real sensitive page data are included.
- [ ] `npm run check` passes.

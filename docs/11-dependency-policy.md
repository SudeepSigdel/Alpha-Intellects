# Dependency and Version Policy

## Principle

Use the newest stable, mutually compatible toolchain rather than forcing individually latest packages into an invalid peer-dependency graph.

As of August 14, 2026, the repository uses current releases for the selected stack except where compatibility requires a supported version. TypeScript 7.0.2 is available, but the current `typescript-eslint` release supports TypeScript versions below 6.1, so this repository uses TypeScript 6.0.3 until the lint toolchain adds support.

## Rules

- Commit `package-lock.json`.
- Use `npm ci` in CI.
- Review `npm outdated` before planned upgrades.
- Run `npm audit` and inspect the actual affected dependency path.
- Do not use `--force` or `--legacy-peer-deps` to hide incompatibilities in committed setup.
- Prefer platform APIs over dependencies for small tasks.
- Keep runtime dependencies minimal because extension code is security-sensitive.
- Bundle extension code locally; never download executable JavaScript at runtime.
- Pin and review model identifiers separately from npm dependencies.

## Prohibited MVP dependencies

Do not add cloud inference SDKs or remote model clients, including:

- OpenAI API clients
- Anthropic API clients
- Gemini API clients
- Remote inference-server SDKs

WebLLM will be added only when the inference milestone begins.

## Upgrade checklist

1. Read release and migration notes.
2. Confirm Node and browser requirements.
3. Confirm peer-dependency compatibility.
4. Update configuration for breaking changes.
5. Regenerate the lockfile.
6. Run `npm run check`.
7. Run the production extension build when available.
8. Smoke-test the unpacked extension.
9. Document important compatibility choices.

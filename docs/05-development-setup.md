# Development Setup

## Supported environment

- macOS, Linux, or Windows
- Node.js 24 recommended
- Node.js 22.12 or newer required by the modern Vite toolchain
- npm 11 or newer
- Current stable Chrome
- Git

The repository contains `.nvmrc` with the recommended Node major version.

## Install

```bash
nvm use
npm install
```

Use `npm ci` in CI and whenever a clean lockfile-reproducible installation is required.

## Scripts

```bash
npm run dev
npm run typecheck
npm run build
npm test
npm run test:watch
npm run lint
npm run check
```

### Current scaffold behavior

The source files are placeholders and the manifest has metadata only. Therefore:

- `build` currently validates TypeScript rather than emitting an extension bundle.
- `test` permits zero tests during repository initialization.
- `dev` starts the Vite foundation, but a complete Side Panel HTML entry is not implemented.

These temporary conditions must be removed by the foundation implementation milestone.

## Expected implementation workflow

1. Pull the latest `main`.
2. Create a focused `codex/...`, `feature/...`, `security/...`, `fix/...`, or `docs/...` branch.
3. Implement one coherent change.
4. Add or update tests.
5. Update contracts and documentation when affected.
6. Run `npm run check`.
7. Build and load the unpacked extension once extension bundling exists.
8. Open a pull request with risks, test evidence, and screenshots where relevant.

## Future Chrome loading workflow

When the MV3 bundle exists:

1. Run `npm run build`.
2. Open `chrome://extensions`.
3. Enable **Developer mode**.
4. Select **Load unpacked**.
5. Choose the generated `dist/` directory.
6. Inspect the service worker for startup errors.
7. Open a permitted HTTP/HTTPS page.
8. Click the extension action to open the Side Panel.

Do not load the repository root as an unpacked extension; load the generated bundle.

## Environment variables

The MVP should not require API keys. In particular, do not add:

- `OPENAI_API_KEY`
- `ANTHROPIC_API_KEY`
- `GEMINI_API_KEY`
- Remote model endpoint credentials

If future non-sensitive build flags are needed, document them and expose only values safe for a browser extension bundle.

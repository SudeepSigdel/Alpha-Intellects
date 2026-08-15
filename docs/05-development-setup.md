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

## Testing local voice input

On-device task dictation requires a Chrome version that implements local Web Speech recognition (Chrome 139 or newer). Manual task entry remains available when the API or selected language is unsupported.

1. Build and load `dist/` as an unpacked extension.
2. Open the Side Panel and select a voice language.
3. If prompted, explicitly download that language's offline speech pack.
4. Press the microphone button and grant browser/system microphone access.
5. Speak a task, stop recognition, review the inserted transcript, and manually press **Analyze prompt and run**.

AegisWeb always sets `processLocally: true` and does not use cloud speech recognition. Denied microphone permission can be changed in Chrome's extension/site permission settings; reload the Side Panel after changing it.


### Recovering from denied microphone permission on macOS

If the Side Panel reports **Microphone permission was denied**, check both permission layers:

1. In Chrome, open `chrome://settings/content/microphone`.
2. Select the intended microphone and enable **Sites can ask to use your microphone**.
3. In the extension details page, use **Site settings** and remove any microphone block for the AegisWeb extension origin if one is listed.
4. Open macOS **System Settings → Privacy & Security → Microphone** and enable **Google Chrome**.
5. If Chrome was previously disabled at the macOS layer, fully quit Chrome with **Chrome → Quit Google Chrome** and reopen it; closing one window is not sufficient.
6. Return to `chrome://extensions`, reload AegisWeb, reopen the Side Panel, and press **Retry microphone**.

The Side Panel now performs an explicit `getUserMedia({ audio: true })` permission preflight from the user's microphone click, immediately stops the temporary audio track, and starts local speech recognition only after access is granted. No `audioCapture` or extra host permission is required for this user-initiated microphone request.

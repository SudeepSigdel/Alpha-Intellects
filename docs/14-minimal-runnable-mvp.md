# Minimal Runnable MVP Report

## Purpose

This document defines the **smallest amount of work required to run and manually test AegisWeb as a Chrome extension shell**.

The complete project roadmap remains unchanged. This is only the first implementation slice and is intentionally smaller than the security, inference, and end-to-end workflow milestones.

## Current state

At the start of this slice:

- dependencies are installed;
- `npm run check` passes;
- runtime source files are empty;
- the manifest contains metadata only;
- `npm run build` only runs TypeScript checking;
- no loadable extension is produced yet.

Therefore, the immediate task is only to prove that the extension can build, load, open its Side Panel, and communicate with a test webpage.

## Minimum result

Stop after the following flow works:

```text
Build extension
    -> Load dist/ in Chrome
    -> Open local test page
    -> Open AegisWeb Side Panel
    -> Press "Check connection"
    -> Side Panel shows:
       Service worker: healthy
       Content script: healthy
```

This first runnable shell does not perform AI inference or browser automation.

## Only work on these files

### 1. Extension manifest

File:

```text
public/manifest.json
```

Add only what is necessary for:

- a Manifest V3 service worker;
- a Chrome Side Panel;
- an extension action used to open the panel;
- a content script on local test pages;
- `sidePanel` and `activeTab` permissions;
- localhost host permission for development.

Do not add broad production permissions yet.

### 2. Build configuration

Files:

```text
vite.config.ts
package.json
```

Make `npm run build` create a real `dist/` directory containing at least:

```text
dist/
├── manifest.json
├── sidepanel.html
├── sidepanel.js
├── service-worker.js
└── content-script.js
```

The exact hashed asset names may differ, but every path referenced by the manifest and Side Panel HTML must exist.

### 3. Side Panel bootstrap

Files:

```text
src/sidepanel/sidepanel.html
src/sidepanel/main.tsx
src/sidepanel/App.tsx
```

The Side Panel needs only:

- the title `AegisWeb`;
- one `Check connection` button;
- one status area;
- basic loading, success, and error text.

Do not create a component library, settings screen, workflow history, or polished design.

### 4. Service-worker health response

File:

```text
src/background/service-worker.ts
```

Implement only:

- service-worker startup;
- opening the Side Panel when the extension action is clicked;
- a `HEALTH_CHECK` message response such as:

```json
{
  "context": "service-worker",
  "healthy": true
}
```

Do not implement task orchestration, capability policy, model loading, or persistence.

### 5. Content-script health response

File:

```text
src/content/content-script.ts
```

Implement only a `HEALTH_CHECK` listener that responds with:

```json
{
  "context": "content-script",
  "healthy": true,
  "url": "current page URL"
}
```

Do not parse the DOM and do not execute browser actions yet.

### 6. One local test page

File:

```text
src/test-pages/safe-form.html
```

Create a simple page containing:

- a heading;
- one label;
- one text input;
- a short message explaining that the page is for the extension health test.

The input does not need automation in this slice. It only confirms that the content script can be injected into a normal local page.

## Minimum message flow

When the user presses `Check connection`:

1. The Side Panel sends `HEALTH_CHECK` to the service worker.
2. The service worker returns `healthy: true`.
3. The Side Panel finds the active browser tab.
4. The Side Panel sends `HEALTH_CHECK` to the active tab.
5. The content script returns `healthy: true`.
6. The Side Panel displays both results.

Recommended message names:

```ts
type HealthCheckMessage = {
  type: "HEALTH_CHECK";
};
```

No additional message contracts are required for this slice.

## Commands to run

### 1. Confirm the Node version

```bash
node --version
npm --version
```

The repository expects Node.js 22.12 or newer and npm 11 or newer.

### 2. Install dependencies

Run this only when dependencies are missing or `package-lock.json` changed:

```bash
npm install
```

### 3. Run repository checks

```bash
npm run check
```

This must complete without TypeScript, test, or lint errors.

### 4. Build the extension

```bash
npm run build
```

Confirm that `dist/manifest.json` and the JavaScript files referenced by it exist.

### 5. Start the local fixture server

```bash
npm run dev
```

Open the safe test page using the localhost URL printed by Vite. Depending on the final Vite configuration, the path should resemble:

```text
http://localhost:5173/src/test-pages/safe-form.html
```

### 6. Load the extension in Chrome

1. Open `chrome://extensions`.
2. Enable **Developer mode**.
3. Select **Load unpacked**.
4. Select the repository's `dist/` directory.
5. Confirm that Chrome reports no manifest or service-worker error.
6. Pin AegisWeb if needed.
7. Open the local safe test page.
8. Click the AegisWeb extension action to open the Side Panel.
9. Press `Check connection`.

## Required manual result

The Side Panel should show something equivalent to:

```text
AegisWeb

Service worker: healthy
Content script: healthy
Page: http://localhost:5173/...
```

The exact visual style does not matter.

## Minimum automated tests

For this runnable-shell slice, add at most two small tests:

```text
tests/contracts/message-schema.test.ts
tests/integration/health-check.test.ts
```

Test only:

1. A valid `HEALTH_CHECK` message is recognized.
2. An unknown message type is rejected or ignored safely.

If extracting a message validator would add unnecessary complexity, the integration test can be deferred until the next slice. Manual Chrome verification is mandatory because Vitest alone cannot prove that the unpacked extension loads correctly.

## Explicitly out of scope

Do not implement any of the following now:

- WebLLM or another language model;
- WebGPU;
- offscreen documents;
- inference workers;
- model downloads or caching;
- semantic DOM snapshots;
- action proposals;
- action validation;
- capability policy or capability gate;
- DOM typing or clicking;
- navigation;
- prompt-injection fixtures;
- workflow persistence;
- security logs;
- multiple tabs;
- Tailwind design work;
- benchmarks;
- production host permissions.

These remain in the existing roadmap and begin only after the runnable shell is verified.

## Definition of done

This minimal runnable slice is complete when every checked item below is true:

- [ ] `npm run check` passes.
- [ ] `npm run build` creates `dist/`.
- [ ] Chrome loads `dist/` as an unpacked extension.
- [ ] Chrome shows no manifest error.
- [ ] Chrome shows no service-worker startup error.
- [ ] Clicking the extension action opens the Side Panel.
- [ ] The Side Panel renders without an error.
- [ ] The local safe test page opens.
- [ ] The service worker answers the health check.
- [ ] The content script answers the health check.
- [ ] The Side Panel displays both health results.
- [ ] No cloud API or external model is used.
- [ ] No browser action or DOM automation is implemented.

## Stop point

After all definition-of-done items pass, stop this slice.

The next separate slice will add one semantic DOM snapshot, one safe `TYPE` action, and one deterministic capability decision. Do not combine that work with this first runnable-shell task.

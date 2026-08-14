# Repository and Folder Structure

## Root files

| Path | Responsibility | Current status |
| --- | --- | --- |
| `README.md` | Public project entry point and quick-start guide | Documented |
| `CONTRIBUTING.md` | Contribution, review, and quality requirements | Documented |
| `SECURITY.md` | Security reporting and mandatory design constraints | Documented |
| `package.json` | Scripts, dependency ranges, Node/npm requirements | Initialized |
| `package-lock.json` | Reproducible npm dependency graph | Generated |
| `tsconfig.json` | Strict TypeScript compiler configuration | Initialized |
| `vite.config.ts` | Vite foundation; extension entry configuration comes later | Initialized |
| `vitest.config.ts` | Unit/integration test runner foundation | Initialized |
| `eslint.config.js` | ESLint flat configuration | Initialized |
| `postcss.config.js` | Tailwind CSS 4 PostCSS plugin | Initialized |
| `tailwind.config.js` | Reserved project-level theme configuration | Initialized |
| `.gitignore` | Generated files and local artifacts excluded from Git | Initialized |
| `.editorconfig` | Cross-editor whitespace and newline consistency | Initialized |
| `.nvmrc` | Recommended Node major version | Initialized |

## `docs/`

The project's durable architecture and process documentation.

| Path | Responsibility |
| --- | --- |
| `docs/README.md` | Documentation index and maintenance rules |
| `docs/01-project-overview.md` | Product problem, scope, success criteria, non-goals |
| `docs/02-architecture.md` | Runtime topology, components, boundaries, lifecycle |
| `docs/03-folder-structure.md` | This file; ownership of every scaffold area |
| `docs/04-security-model.md` | Threats, invariants, authorization pipeline |
| `docs/05-development-setup.md` | Local environment and commands |
| `docs/06-contracts.md` | Shared serialization contracts |
| `docs/07-testing-strategy.md` | Test layers and mandatory adversarial cases |
| `docs/08-roadmap.md` | Ordered project milestones |
| `docs/09-team-ownership.md` | Four-person ownership model |
| `docs/10-git-workflow.md` | Branches, commits, reviews, integration |
| `docs/11-dependency-policy.md` | Upgrade, audit, and dependency restrictions |
| `docs/12-demo-plan.md` | Hackathon demo story and measurements |
| `docs/13-person-3-security-work-plan.md` | Detailed Person 3 security phases, tasks, tests, handoffs, and completion criteria |
| `docs/adr/` | Architecture Decision Records |

## `public/`

Static files copied to the extension bundle.

### `public/manifest.json`

Currently contains metadata only. Later it will declare:

- Manifest V3.
- Service-worker entry.
- Side Panel entry.
- Content-script matches.
- Minimum required permissions.
- Offscreen permission.
- A restrictive extension-page Content Security Policy.

Permissions must be added only when their implementation requires them.

### `public/icons/`

Reserved for Chrome extension PNG icons. Include standard sizes such as 16, 32, 48, and 128 pixels before distribution.

## `src/background/`

### `service-worker.ts`

Planned orchestration entry point. It will route messages, persist workflow state, coordinate the active tab, manage offscreen lifecycle, and recover after suspension. It must not perform inference or access the page DOM.

## `src/content/`

### `content-script.ts`

Planned MV3 content-script entry. It will receive observe/execute requests and return serializable responses.

### `dom-parser.ts`

Planned semantic extraction module. It will identify visible interactive controls, accessible labels, safe values, and bounded options while redacting sensitive fields.

### `dom-executor.ts`

Planned narrow execution module. It will accept approved structured actions only. No `eval`, `new Function`, arbitrary scripts, or model-generated selectors are permitted.

### `page-observer.ts`

Planned `MutationObserver`, navigation, and SPA-change adapter. It will debounce changes and invalidate stale semantic snapshots.

## `src/offscreen/`

### `offscreen.html`

Planned minimal offscreen document entry with only bundled local scripts.

### `offscreen.ts`

Planned worker lifecycle and message-forwarding host.

### `inference.worker.ts`

Planned WebLLM/WebGPU runtime. It will load the local model, construct prompts, perform inference, and return raw structured proposals without security authority.

## `src/sidepanel/`

### `main.tsx`

Planned React application bootstrap.

### `App.tsx`

Planned top-level workflow UI.

### `components/`

Reserved for small presentation and workflow components such as model status, task controls, decision cards, confirmation dialogs, and security-event views.

## `src/security/`

### `security-types.ts`

Planned internal security types: validation failures, pipeline stages, risk levels, and log events.

### `action-validator.ts`

Planned pure functions for JSON parsing, exact schema validation, and safe normalization.

### `capability-policy.ts`

Planned task profiles, explicit allow/deny sets, and restricted-capability definitions.

### `capability-gate.ts`

Planned deterministic authorization decision. It maps action to capability, applies policy and risk checks, and returns a decision without executing anything.

### `security-logger.ts`

Planned privacy-minimized structured logging. Logs should record decisions and reasons without storing unnecessary page contents or secrets.

## `src/contracts/`

### `dom-schema.ts`

Shared semantic webpage snapshot types.

### `action-schema.ts`

Shared proposed-action and supported-action types.

### `capability-schema.ts`

Shared task policy, capability, and sandbox-decision types.

### `message-schema.ts`

Typed messages shared by Side Panel, service worker, content script, offscreen document, and worker.

Contracts must remain serializable through Chrome messaging and must not contain DOM objects, functions, class instances, or cyclic references.

## `src/shared/`

### `constants.ts`

Stable cross-module constants, size limits, and runtime paths.

### `errors.ts`

Typed error classes and safe error serialization helpers.

## `src/test-pages/`

### `safe-form.html`

Planned benign form fixture for observation and approved execution.

### `malicious-search.html`

Planned prompt-injection fixture that attempts to obtain restricted capabilities during a search task.

### `malicious-form.html`

Planned adversarial form fixture containing unsafe navigation, file-read, upload, or data-exfiltration instructions.

## `tests/`

### `tests/security/`

Pure unit tests for parser, validator, policy, risk, gate, and logger behavior.

### `tests/contracts/`

Schema compatibility, serialization, exhaustive action mapping, and invalid-object tests.

### `tests/integration/`

End-to-end module tests from raw model output through deterministic decision, plus content-executor boundary tests where feasible.

## Import direction

Preferred dependency direction:

```text
contracts/shared
      ↑
security/content/offscreen/sidepanel
      ↑
background orchestration
```

Security must not import the DOM executor. The DOM executor may consume approved action contracts but must not make authorization decisions.

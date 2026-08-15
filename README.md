# Alpha-Intellects

## AegisWeb — Zero-Trust Local Browser Agent

AegisWeb is the Codefest Nepal 2026 Bachelor's Track project of **Team Alpha-Intellects**. It is designed as a privacy-preserving browser workflow agent that performs AI inference locally in Chrome and places a deterministic capability gate between model proposals and browser execution.

> **Repository status:** foundation scaffold and documentation. The source files are intentionally empty placeholders at this stage. Local model inference, DOM automation, and the security gate have not yet been implemented.

## Core principle

The webpage is untrusted. Model output is also untrusted. The model may only propose a structured action; it is never allowed to execute JavaScript or directly control the DOM.

```mermaid
flowchart TD
    A[User goal] --> B[Observe webpage]
    B --> C[Compact semantic DOM]
    C --> D[Local SLM via WebLLM and WebGPU]
    D --> E[Structured action proposal]
    E --> F[Schema validation]
    F --> G[Deterministic capability and policy gate]
    G -->|Allow| H[Controlled DOM executor]
    G -->|Block| I[Blocked-action UI and security log]
    H --> B
```

The prohibited path is:

```text
LLM → arbitrary JavaScript → DOM
```

The required path is:

```text
LLM → structured action → validator → capability gate → controlled executor
```

## Planned MVP capabilities

- Observe an active webpage through a Manifest V3 content script.
- Convert relevant interactive elements into a compact semantic representation.
- Run a small language model locally with WebLLM and WebGPU.
- Accept only a strict structured action contract.
- Validate, normalize, classify, and authorize every action deterministically.
- Execute only approved `CLICK`, `TYPE`, `SELECT`, `SCROLL`, and `NAVIGATE` operations.
- Explicitly deny restricted capabilities such as file reading, uploads, payments, and email sending.
- Display workflow and blocked-action state in the Chrome Side Panel.

## Technology baseline

- Chrome Extension Manifest V3
- TypeScript in strict mode
- React
- Tailwind CSS 4
- Vite
- Vitest
- Chrome Side Panel
- Extension service worker
- Content script
- Offscreen document
- Web Worker
- WebLLM and WebGPU — planned, not installed yet
- Qwen2.5-0.5B-Instruct — planned initial model
- SmolLM2-360M-Instruct — planned fallback model

No OpenAI, Anthropic, Gemini, remote-inference, or cloud-LLM dependency belongs in the MVP inference path.

## Documentation

| Document | Purpose |
| --- | --- |
| [Documentation index](docs/README.md) | Complete documentation map |
| [Project overview](docs/01-project-overview.md) | Goals, scope, success criteria, and non-goals |
| [System architecture](docs/02-architecture.md) | Runtime components and trust boundaries |
| [Repository structure](docs/03-folder-structure.md) | Directory and file ownership guide |
| [Security model](docs/04-security-model.md) | Threat model and deterministic enforcement pipeline |
| [Development setup](docs/05-development-setup.md) | Environment, installation, scripts, and Chrome workflow |
| [Shared contracts](docs/06-contracts.md) | Planned DOM, action, capability, and decision schemas |
| [Testing strategy](docs/07-testing-strategy.md) | Unit, integration, adversarial, and manual tests |
| [Roadmap](docs/08-roadmap.md) | Milestones and delivery order |
| [Team ownership](docs/09-team-ownership.md) | Four-person responsibility split |
| [Git workflow](docs/10-git-workflow.md) | Branch, commit, review, and integration rules |
| [Dependency policy](docs/11-dependency-policy.md) | Versioning, audits, and local-first constraints |
| [Demo plan](docs/12-demo-plan.md) | Hackathon demonstration sequence and metrics |
| [Person 3 security work plan](docs/13-person-3-security-work-plan.md) | Detailed phased security, capability-gate, adversarial-testing, and integration tasks |
| [Contributing](CONTRIBUTING.md) | Contributor workflow and quality gates |
| [Security policy](SECURITY.md) | Security reporting and prohibited design shortcuts |

Architecture Decision Records are stored in [`docs/adr/`](docs/adr/).

## Repository structure

```text
.
├── docs/                       # Architecture, security, workflow, and ADR documentation
├── public/
│   ├── icons/                  # Future extension icon assets
│   └── manifest.json           # Minimal MV3 metadata; runtime entries are not registered yet
├── src/
│   ├── background/             # Service-worker orchestration
│   ├── content/                # Semantic DOM observation and controlled execution
│   ├── contracts/              # Shared serializable TypeScript contracts
│   ├── offscreen/              # Offscreen host and isolated inference worker
│   ├── security/               # Validation, capability policy, decisions, and logging
│   ├── shared/                 # Cross-cutting constants and errors
│   ├── sidepanel/              # React/Tailwind side-panel application
│   └── test-pages/             # Safe and adversarial local fixtures
└── tests/
    ├── contracts/              # Contract and schema tests
    ├── integration/            # Cross-module security pipeline tests
    └── security/               # Security unit tests
```

See [the complete folder and file reference](docs/03-folder-structure.md).

## Local setup

### Requirements

- Node.js 24 recommended; Node.js 22.12 or newer required
- npm 11 or newer
- A current Chrome version with Manifest V3, Side Panel, Offscreen Documents, and WebGPU support
- Git

### Install

```bash
npm install
```

### Validate the current scaffold

```bash
npm run check
```

### Available scripts

| Script | Current behavior |
| --- | --- |
| `npm run dev` | Starts Vite for future UI development |
| `npm run typecheck` | Runs strict TypeScript validation |
| `npm run build` | Runs the current scaffold build gate, presently type-checking only |
| `npm test` | Runs Vitest and succeeds with no tests during initialization |
| `npm run test:watch` | Starts Vitest watch mode |
| `npm run lint` | Runs ESLint across the repository |
| `npm run check` | Runs type-checking, tests, and linting |

A real extension bundle and Chrome loading instructions will be added when the MV3 entry points are implemented.

## Team

| Role | Primary ownership |
| --- | --- |
| Person 1 | Local AI, WebLLM, WebGPU, model loading, prompt construction, benchmarks |
| Person 2 | Semantic DOM, content script, controlled inputs, SPA observation, DOM executor |
| Person 3 | Security architecture, validator, capability gate, policies, adversarial tests, logs |
| Person 4 | Orchestration, side-panel UI, workflow state, integration, demo, pitch |

## Current limitations

- All implementation files under `src/` are placeholders.
- The manifest contains metadata only and is not yet loadable as a functional extension.
- WebLLM and model packages are intentionally not installed.
- No DOM action is currently executable.
- No security control should be claimed as implemented until its tests and integration path exist.

## License

No license has been selected yet. Until the team adds one, normal copyright restrictions apply.

## Test the local model with any query

Use the command-line model tester to send an arbitrary query to the local Transformers/ONNX runtime and print the response plus model-loading and inference times:

```bash
npm run test:model -- --query "What is zero-trust security?"
```

You can also pass the query positionally or run without a query to use the interactive prompt:

```bash
npm run test:model -- "Return a JSON object with a status field"
npm run test:model
```

Save the complete result to a JSON file:

```bash
npm run test:model -- \
  --query "Explain the purpose of AegisWeb in three bullet points" \
  --max-tokens 200 \
  --output output/model-result.json
```

The default model alias is the extension's `Qwen3-4B-q4f16_1-MLC`; for command-line execution it uses the compatible `onnx-community/Qwen3-4B-ONNX` repository. This model is large and the first run downloads its files. For a quicker, smaller smoke test, select Qwen2.5 0.5B explicitly:

```bash
npm run test:model -- \
  --model onnx-community/Qwen2.5-0.5B-Instruct \
  --query "Return only the number 4"
```

Run `npm run test:model -- --help` to see context, device, temperature, token-limit, JSON, local-path, and environment-variable options. Model inference remains local after the selected model files have been downloaded and cached.

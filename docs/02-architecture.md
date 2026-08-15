# System Architecture

## Runtime topology

```mermaid
flowchart TB
    subgraph Chrome
        SP[Side Panel\nReact + Tailwind]
        SW[Service Worker\nOrchestration and routing]
        CS[Content Script\nObserve and controlled execute]
        OD[Offscreen Document\nWorker host]
        WW[Web Worker\nWebLLM runtime]
        GPU[WebGPU\nPhysical GPU]

        SP <--> SW
        SW <--> CS
        SW <--> OD
        OD <--> WW
        WW --> GPU
    end
```

## Component responsibilities

### Side Panel

- Collects the user's goal.
- Displays model-loading and workflow state.
- Shows proposed, approved, blocked, and completed actions.
- Presents future human-confirmation prompts for high-risk operations.
- Does not directly execute page actions.

### Service Worker

- Routes messages among extension contexts.
- Owns workflow orchestration and lifecycle recovery.
- Persists important state because MV3 may suspend it at any time.
- Creates the offscreen document only when required.
- Does not host the model and has no page DOM access.

### Content Script

- Reads a bounded, relevant subset of the active page.
- Creates semantic IDs such as `e1`, `e2`, and `e3`.
- Observes mutations and SPA state changes.
- Resolves approved semantic targets to current DOM elements.
- Executes only a fixed set of predefined operations.
- Never evaluates model-provided code or selectors as executable code.

### Offscreen Document

- Provides the supported document context needed to host the inference worker.
- Manages worker startup and message forwarding.
- Is not a replacement for the service worker.
- Contains no workflow authorization logic.

### Web Worker

- Loads and caches the local model through WebLLM.
- Performs prompt construction and inference away from the offscreen main thread.
- Produces structured action proposals.
- Has no authority to approve or execute actions.

### Security modules

- Parse raw model output.
- Validate exact action schemas.
- Normalize values without changing user intent.
- Map each action to one explicit capability.
- Apply task capability and deterministic risk policies.
- Return an allow/block decision.
- Produce structured, privacy-aware security logs.

## Trust boundaries

```mermaid
flowchart LR
    U[User goal\ntrusted intent] --> O[Orchestrator]
    P[Webpage content\nuntrusted] --> M[Local model\nuntrusted proposer]
    O --> M
    M --> V[Schema validator\ntrusted deterministic code]
    V --> G[Capability gate\ntrusted deterministic code]
    G -->|approved only| E[Controlled executor\ntrusted narrow API]
    G -->|blocked| L[UI and security log]
```

The model's reasoning field is for debugging only. It must never modify authorization results.

## Lifecycle rules

- Assume the service worker can stop between messages.
- Persist active task state needed for recovery.
- Make message handlers idempotent where practical.
- Avoid global mutable state shared implicitly across tasks.
- Explicitly create, discover, and close the offscreen document.
- Keep model state inside the worker/offscreen runtime, not the service worker.

## Data minimization

The semantic snapshot should include only information necessary for the current task. Password values, hidden controls, secrets, full HTML, scripts, styles, and unrelated page text should not be included by default.

## DOM-grounded agent workflow

Form and mail tasks use a two-stage local-model workflow:

```mermaid
flowchart TD
    G[User instruction] --> O[Active-page semantic snapshot]
    O --> C[Deterministic page capabilities]
    C --> P[Local SLM task plan]
    P --> V[Schema and page-compatibility validation]
    V -->|repairable mismatch| R[One focused SLM repair]
    V -->|valid| X[Execution adapter]
    R --> RV{Repaired plan compatible?}
    RV -->|yes| X
    RV -->|no| D[Deterministic DOM-grounded recovery]
    D --> DV{Recovery safe and non-empty?}
    DV -->|yes| X
    DV -->|no| B[Block without browser execution]
    X -->|generated field| T[Local SLM content generation]
    T --> Q[Content validation]
    Q --> E[Controlled field executor]
    E --> F[Fresh snapshot verification]
    F --> S[Optional readiness check and confirmed commit]
```

The page mode is authoritative. Email-like words in a user instruction cannot route a normal website contact form to the Gmail adapter. Requested field work runs before submission readiness is evaluated, allowing a task to finish partially when unrelated required fields are missing.

A deterministic recovery plan is not a free-form replacement for the SLM. It may recover only a DOM-grounded operation and target (or an exact value explicitly supplied by the user), and it executes only after the same compatibility, security, authorization, and verification checks as an SLM plan. Generated prose still requires the local SLM.

Every side-panel run also owns a privacy-safe local trace. The trace records ordered workflow stages and reason codes in the side-panel DevTools console, while omitting raw prompts, DOM snapshots, typed/generated values, credentials, and sensitive URL components. The trace is diagnostic only and cannot change authorization or execution decisions.

# Prompt-to-SLM Runtime Flow

**Status:** implemented behavior audit, August 15, 2026.

This document explains exactly where a Side Panel task prompt goes, which code converts it into a task, when the local SLM is used, and where deterministic security code takes control.

## Important distinction

AegisWeb uses the local SLM as an **untrusted planner and content generator**. The SLM does not directly click, type, submit, access Chrome APIs, or execute JavaScript.

The required control path is:

```text
user prompt
  -> semantic page observation
  -> local SLM structured task plan
  -> deterministic schema/page validation
  -> deterministic capability gate
  -> narrow browser executor
  -> fresh-page verification
```

The forbidden path is:

```text
user prompt -> SLM-generated JavaScript/selectors -> webpage
```

## End-to-end flow

```mermaid
flowchart TD
    U["User enters one task prompt"] --> R{"Local SLM ready?"}
    R -->|No| RS["Block run and request model setup"]
    R -->|Yes| B["Bind run to active tab"]
    B --> O["Extract minimized semantic DOM snapshot"]
    O --> C["Detect page capabilities and page mode"]
    C --> P["Build strict browser-task-plan prompt"]
    P --> LM["Local WebLLM / Qwen SLM inference"]
    LM --> J["Parse strict JSON task plan"]
    J --> V{"Schema and live-page compatibility valid?"}
    V -->|No, repairable| RP["Send one focused repair prompt to SLM"]
    RP --> RV{"Repaired plan valid?"}
    V -->|Yes| M["Materialize plan steps"]
    RV -->|Yes| M
    RV -->|No| DF["Validate deterministic DOM-grounded recovery plan"]
    LM -->|Inference error| DF
    DF -->|Safe and non-empty| M
    DF -->|Unsafe, empty, or ambiguous| X["Block without execution"]
    M --> G{"Generated text requested?"}
    G -->|Yes| CP["Build field-specific content prompt"]
    CP --> CG["Second local SLM inference"]
    CG --> CV{"Final text validation passes?"}
    CV -->|No| CR["One focused content repair prompt"]
    CR --> CV2{"Repair passes?"}
    CV2 -->|No| X
    CV -->|Yes| E
    CV2 -->|Yes| E["Resolve fresh semantic target"]
    G -->|No| E
    E --> SG["Schema validator + capability gate"]
    SG -->|Denied| X
    SG -->|Allowed| EX["Controlled CLICK / TYPE / SELECT / SCROLL / NAVIGATE"]
    EX --> F["Extract fresh snapshot and verify retained result"]
    F --> Q{"Explicit submit/send requested and page ready?"}
    Q -->|No| DONE["Finish without commit"]
    Q -->|Yes| COMMIT["Gate and execute explicit commit"]
    COMMIT --> CONFIRM["Confirm page accepted commit"]
```

## Concrete code path

### 1. Side Panel input

- `src/sidepanel/App.tsx`
- The prompt is held in `goal`.
- Run calls `run({ goal })`.
- Run is disabled until the local model state is `ready`.

### 2. Workflow orchestration

- `src/sidepanel/useAgentActions.ts`
- Binds the workflow to the active tab.
- Extracts the first semantic snapshot.
- Calls `analyzeBrowserTask(...)` when the caller did not provide an already-structured field list.
- Displays the raw SLM prompt, validated plan, plan source, and current execution stage.
- A deterministic recovery plan may execute only after it passes the same semantic compatibility, capability, and verification checks as an SLM plan. Generated text still requires the local SLM.

### 3. Page observation

- `src/sidepanel/ExtensionController.ts`
- Sends `EXTRACT_DOM` to the extension service worker.
- `src/background/service-worker.ts` routes extraction to the content script.
- `src/content/dom-parser.ts` produces a minimized `DOMSnapshot`; editable values are not copied into the model context.

### 4. SLM task creation

- `src/slm/browser-task-planner.ts`
- `detectPageCapabilities(...)` classifies the live page as `MAIL_COMPOSER`, `CONTACT_FORM`, `GENERAL_FORM`, or `GENERAL_PAGE`.
- `buildBrowserTaskPlanPrompt(...)` combines the user instruction with allowed live field labels and commit controls.
- `LocalModelManager.inferTaskPlan(...)` submits a `task_plan` inference request.
- The expected model output is a strict `BrowserTaskPlan` JSON object.

### 5. Local model transport

- `src/model/local-model-manager.ts` owns setup/readiness state.
- `src/model/WebLLMModel.ts` requests structured inference.
- `src/offscreen/offscreen.ts` creates and communicates with `src/offscreen/inference.worker.ts`.
- The worker uses WebLLM and the bundled JSON grammar to constrain model output.

### 6. Deterministic validation

- `validateBrowserTaskPlan(...)` validates the JSON shape.
- `validateTaskPlanCompatibility(...)` verifies page mode, exact visible fields, sensitive-field restrictions, and explicit commit authorization.
- One SLM repair is allowed when the first plan conflicts with live page capabilities.
- If inference or repair fails, a deterministic DOM-grounded plan may be executed only when it passes compatibility validation and contains safe requested work. Generated content is never synthesized deterministically.

### 7. Optional second SLM call

A `GENERATE_AND_TYPE` plan step does not contain final text. It contains a writing instruction. `generateTaskFieldContent(...)` sends a second field-specific prompt to the local SLM and validates the returned final text before it can be typed.

### 8. Execution and verification

- `src/slm/form-workflow.ts` resolves requested fields against fresh snapshots.
- `src/slm/execution.ts` converts the operation into an action proposal and invokes deterministic validation/capability authorization.
- `ExtensionController` sends approved narrow operations through the service worker to controlled page functions.
- A fresh snapshot verifies that the page retained the complete value.
- Submit/send occurs only when explicitly requested and only after readiness checks.

## Runtime boundary audit

The current implementation has a naming/topology mismatch:

- The architecture document describes a long-lived Chrome Offscreen Document managed by the service worker.
- The current `WebLLMModel` imports `createOffscreenInferenceHost(...)` directly, so the worker host is created from the Side Panel bundle. The helper is named “offscreen,” but the service worker does not currently create or manage a Chrome offscreen document for normal Side Panel inference.

This does not change the structured-output security gate, but it affects lifecycle behavior: closing/reloading the Side Panel can recreate the worker and model host. A future lifecycle hardening change should make the service worker explicitly create/discover the offscreen document and route inference through it.

## Expected visible output

For every run, the Side Panel now exposes:

1. current pipeline stage;
2. whether the plan came from the SLM, an SLM repair, or validated deterministic recovery;
3. a user-readable execution-plan summary;
4. developer details containing the exact SLM prompt and validated JSON plan;
5. activity entries for each approved, partial, or blocked operation;
6. a final completed or blocked state.

If both SLM planning attempts fail, deterministic recovery is visible and may execute only after the same semantic, capability, and verification checks pass. Unsafe or empty recovery remains visibly blocked.


## Privacy-safe console tracing

Every run emits ordered local console events with one run identifier and sequence numbers. The trace covers page observation, DOM extraction, capability detection, SLM planning and repair, deterministic recovery, content generation, target resolution, authorization, browser execution, verification, readiness, commit, and completion.

Console events include only allowlisted metadata such as request/snapshot identifiers, page mode, target identifiers, field labels, action types, reason codes, timings, counts, and retained lengths. Typed values, generated messages, raw prompts, raw model output, full DOM content, credentials, sensitive URL components, and local paths are redacted or omitted. No remote telemetry is added.

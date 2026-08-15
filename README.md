# Alpha-Intellects

## AegisWeb - Zero-Trust Local Browser Agent

AegisWeb is the Alpha-Intellects browser agent. It runs locally in Chrome, keeps page understanding and browser authority separate, and only allows browser actions after deterministic validation and authorization.

## Architecture

```mermaid
flowchart TD
    U[User request] --> R[Task router]
    R -->|CONTENT_ONLY| C1[Page content pipeline]
    R -->|BROWSER_ACTION| A1[Interactive DOM pipeline]
    R -->|MIXED| C1
    C1 --> C2[PageContentSnapshot]
    C2 --> C3[Retrieve / evidence / answer]
    C3 --> C4[Validated summary / find / answer]
    A1 --> A2[DOMSnapshot]
    A2 --> A3[Plan action]
    A3 --> A4[ActionProposal]
    A4 --> A5[validateAction()]
    A5 --> A6[authorizeAction()]
    A6 --> A7[executeProposalSafely()]
    A7 --> A8[Re-observe]
    A8 --> A3
    C4 --> M[MIXED decision]
    M --> A1
```

## Trust Boundaries

- `DOMSnapshot` is the authority for actionable controls, browser actions, authorization, and execution.
- `PageContentSnapshot` is the authority for summarization, find, answers, evidence, and highlighting.
- Content block IDs never authorize browser actions.
- The model never provides selectors, XPath, JavaScript, or DOM handles as authority.
- Security stays outside the model. Model output is always validated before authorization.

## Runtime Flow

### Interactive DOM / Browser Action Pipeline

1. Observe the active page through `ExtensionController.extractDOMSnapshot()`.
2. Build a DOM-grounded plan.
3. Convert the model output into a `ModelAction`.
4. Wrap it in `ActionProposal`.
5. Run `validateAction()`.
6. Run `authorizeAction()` against the current DOM-derived authorization context.
7. Execute only the approved action through `executeProposalSafely()`.
8. Re-observe after successful actions.
9. Stop on bounded loop limits, repeated actions, blocked actions, or failure.

### Page Content Understanding Pipeline

1. Observe the active page through `ExtensionController.extractPageContentSnapshot()`.
2. Run deterministic retrieval through `ContentUnderstandingService`.
3. Use `ContentRetriever`, `LexicalContentRetriever`, `EmbeddingContentRetriever`, or `HybridContentRetriever`.
4. Select evidence through `ContentEvidenceSelector`.
5. Produce validated `PageSummary`, `ContentFindResult`, or `PageAnswer`.
6. Highlight only validated block IDs on the current snapshot.
7. Reject stale snapshot highlighting.

### Agent Loop / Orchestration

1. Route the task deterministically into `CONTENT_ONLY`, `BROWSER_ACTION`, or `MIXED`.
2. Run content preflight when the task needs page understanding.
3. Run DOM observation when browser action authority is needed.
4. Plan, validate, authorize, execute, and re-observe in bounded cycles.
5. Stop with a structured terminal state such as `COMPLETED`, `PARTIAL`, `BLOCKED`, `FAILED`, `TASK_BUDGET_EXCEEDED`, or `INSUFFICIENT_EVIDENCE`.

## Mixed Tasks

Mixed requests use both pipelines, but never share authority.

Example:

`Find the refund policy and open the refund form.`

Flow:

1. Read page content.
2. Retrieve evidence.
3. Interpret the evidence.
4. Obtain a fresh `DOMSnapshot`.
5. Plan the browser action against the DOM.
6. Validate the model action.
7. Authorize it against the current DOM-derived policy.
8. Execute it.
9. Re-observe the page.
10. Continue or complete.

## Content Experience

The sidepanel content tools support:

- Summarize this page.
- Find content on this page.
- Ask a question about this page.
- Jump to source.
- Highlight source blocks.

The content status view reports:

- Preparing semantic search
- Semantic search active
- Keyword fallback
- Semantic search unavailable

The task status view reports:

- Observing
- Understanding
- Planning
- Waiting for authorization
- Executing
- Re-checking page
- Completed
- Partial
- Blocked

## Snapshot Freshness

- A proposal is always validated against the snapshot it was built for, and the executor re-reads the live DOM to reject stale proposals before authorization.
- Stale `PageContentSnapshot` results cannot be highlighted against a new page.
- If the page changes before browser execution, the run re-observes and re-runs the content preflight when required.
- Successful browser actions invalidate stale content display results in the main sidepanel flow.

## Retrieval

The retrieval stack is fixed and local:

- `ContentRetriever`
- `LexicalContentRetriever`
- `EmbeddingContentRetriever`
- `HybridContentRetriever`
- `ContentEvidenceSelector`

The system keeps lexical fallback in place when embeddings are unavailable. Retrieval evaluation is part of the regression gate.

## Security Model

- The model is untrusted.
- Structured model output is validated before use.
- Authorization is independent of model reasoning text.
- Unsupported actions are denied.
- Unknown evidence IDs are rejected.
- Stale action proposals cannot silently execute on a changed page.
- Navigation and commit actions remain governed by policy.

## Validation

Required checks:

```bash
npm run typecheck
npm test
npm run lint
npm run check
npm run build
npm run evaluate:retrieval
RUN_EMBEDDING_INTEGRATION=1 npm run evaluate:retrieval
```

The retrieval evaluation command reports lexical, semantic, and hybrid performance, and it fails clearly if the requested embedding integration cannot initialize.

## Local Development

```bash
npm install
npm run dev
npm run check
npm run build
npm run evaluate:retrieval
```

On Windows, use `cmd /c` if PowerShell execution policy blocks npm scripts.

## Documentation

| Document | Purpose |
| --- | --- |
| [Documentation index](docs/README.md) | Complete documentation map |
| [Project overview](docs/01-project-overview.md) | Goals, scope, success criteria, and non-goals |
| [System architecture](docs/02-architecture.md) | Runtime components and trust boundaries |
| [Repository structure](docs/03-folder-structure.md) | Directory and file ownership guide |
| [Security model](docs/04-security-model.md) | Threat model and deterministic enforcement pipeline |
| [Development setup](docs/05-development-setup.md) | Environment, installation, scripts, and Chrome workflow |
| [Shared contracts](docs/06-contracts.md) | Shared DOM, action, capability, and decision schemas |
| [Testing strategy](docs/07-testing-strategy.md) | Unit, integration, adversarial, and manual tests |
| [Roadmap](docs/08-roadmap.md) | Milestones and delivery order |

## Current Limitations

- The embedding runtime depends on the local browser and model environment.
- Very long browser tasks remain bounded by loop limits instead of running forever.
- The agent favors conservative failure over speculative completion when evidence or authorization is insufficient.

## License

No license has been selected yet. Until the team adds one, normal copyright restrictions apply.

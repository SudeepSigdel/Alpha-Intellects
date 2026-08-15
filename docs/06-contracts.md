# Shared Contracts

Contracts are team-owned APIs. Do not create alternate formats in individual modules without agreement and migration updates.

## Semantic DOM snapshot

```json
{
  "elements": [
    {
      "id": "e1",
      "type": "input",
      "label": "Email",
      "input_type": "email",
      "value": ""
    },
    {
      "id": "e2",
      "type": "button",
      "label": "Apply Now"
    },
    {
      "id": "e3",
      "type": "select",
      "label": "Experience",
      "options": ["0-1 years", "2-5 years", "5+ years"]
    }
  ],
  "page_title": "Example",
  "page_url": "https://example.test/form"
}
```

Requirements:

- IDs are semantic snapshot identifiers, not arbitrary selectors.
- Snapshot size must be bounded.
- Hidden and irrelevant elements should be excluded.
- Password values must be redacted or omitted.
- Every snapshot should eventually carry a freshness/version identifier.

## Proposed action

```json
{
  "action": "CLICK",
  "target_id": "e2",
  "value": "optional",
  "reasoning": "Short debugging explanation"
}
```

Allowed action values:

- `CLICK`
- `TYPE`
- `SELECT`
- `SCROLL`
- `NAVIGATE`

The reasoning field is non-authoritative and must not influence capability decisions.

## Capability policy

```json
{
  "task_type": "search",
  "allowed_capabilities": ["READ", "NAVIGATE", "CLICK", "TYPE", "SELECT"],
  "denied_capabilities": ["FILE_READ", "UPLOAD", "PAYMENT", "SEND_EMAIL"]
}
```

Capability vocabulary:

- `READ`
- `NAVIGATE`
- `CLICK`
- `TYPE`
- `SELECT`
- `SCROLL`
- `UPLOAD`
- `PAYMENT`
- `SEND_EMAIL`
- `FILE_READ`

## Sandbox decision

```json
{
  "approved": false,
  "action": {
    "action": "TYPE",
    "target_id": "e1",
    "value": "example"
  },
  "reason": "TYPE is not allowed for this task"
}
```

## Contract rules

- Objects must be JSON-serializable.
- Validation must reject unknown action names and unexpected executable fields.
- Contract changes require tests and updates to all producers and consumers.
- Security code consumes validated contracts; it does not repair arbitrary malformed output.
- Chrome messages should include explicit message types and request identifiers.
- Future versions should add contract versioning before backward-incompatible changes.

## DOM-grounded browser task plan

Before model planning, deterministic code classifies the active page as `MAIL_COMPOSER`, `CONTACT_FORM`, `GENERAL_FORM`, or `GENERAL_PAGE` and supplies only editable fields and commit controls to the model.

```json
{
  "pageMode": "CONTACT_FORM",
  "steps": [
    {
      "operation": "GENERATE_AND_TYPE",
      "targetField": "Message",
      "instruction": "Write a professional invitation."
    }
  ],
  "commit": "SUBMIT",
  "unresolved": [],
  "reason": "Fill the contact message and submit the form."
}
```

Plan operations are `TYPE_EXACT`, `GENERATE_AND_TYPE`, `SELECT`, and `SET_CHECKED`. `SEND` is valid only for a detected mail composer; ordinary forms use `SUBMIT`. Every target must resolve to exactly one editable field in the current semantic DOM before execution.

Generated field text uses a separate fixed-shape response:

```json
{ "text": "Final content to type into the field." }
```

The generated text is validated for length and prompt/planning residue before it is typed.

## Planning-attempt diagnostics

Browser-task analysis preserves safe metadata for each planning stage:

```ts
interface TaskPlanAttemptDiagnostic {
  attempt: 'initial-slm' | 'slm-repair' | 'deterministic-recovery';
  outcome: 'accepted' | 'rejected' | 'error';
  pageMode?: PageMode;
  stepCount?: number;
  commit?: 'NONE' | 'SUBMIT' | 'SEND';
  errors: string[];
}
```

Diagnostics may explain why a plan was rejected, but they never authorize execution. A deterministic recovery attempt is executable only when it is non-empty (except for a valid general-page action task), targets an unambiguous visible editable field, contains no invented sensitive value, and passes the normal semantic compatibility checks.

## Local agent trace

Each side-panel run emits ordered, local-only diagnostic events:

```ts
interface AgentTraceEvent {
  runId: string;
  sequence: number;
  timestamp: string;
  level: 'DEBUG' | 'INFO' | 'WARN' | 'ERROR';
  phase:
    | 'RUN'
    | 'PAGE_OBSERVATION'
    | 'DOM_EXTRACTION'
    | 'CAPABILITY_DETECTION'
    | 'SLM_PLANNING'
    | 'PLAN_VALIDATION'
    | 'PLAN_REPAIR'
    | 'PLAN_RECOVERY'
    | 'CONTENT_GENERATION'
    | 'TARGET_RESOLUTION'
    | 'AUTHORIZATION'
    | 'BROWSER_EXECUTION'
    | 'FIELD_VERIFICATION'
    | 'SUBMISSION_READINESS'
    | 'COMMIT'
    | 'COMPLETE';
  event: string;
  message: string;
  requestId?: string;
  snapshotId?: string;
  pageMode?: PageMode;
  targetId?: string;
  targetLabel?: string;
  actionType?: string;
  reasonCode?: string;
  durationMs?: number;
  details?: Record<string, string | number | boolean | null>;
}
```

Trace metadata is allowlisted. Raw prompts, raw model responses, complete DOM snapshots, field values, generated messages, passwords, OTPs, payment data, cookies, credentials, query strings, fragments, and local filesystem paths must not be logged. Errors use a bounded, redacted cause-chain serializer, and tracing failures must never interrupt browser execution.

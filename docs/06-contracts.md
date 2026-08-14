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

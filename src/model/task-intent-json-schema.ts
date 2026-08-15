export const TASK_INTENT_JSON_SCHEMA = {
  type: 'object',
  properties: {
    kind: { type: 'string', enum: ['EMAIL', 'FORM', 'ACTION', 'BLOCKED'] },
    recipients: { type: 'string', maxLength: 4000 },
    subject: { type: 'string', maxLength: 4000 },
    message: { type: 'string', maxLength: 4000 },
    fields: {
      type: 'array',
      maxItems: 50,
      items: {
        type: 'object',
        properties: {
          field: { type: 'string', minLength: 1, maxLength: 500 },
          value: { type: 'string', maxLength: 4000 },
        },
        required: ['field', 'value'],
        additionalProperties: false,
      },
    },
    submit: { type: 'boolean' },
    reason: { type: 'string', maxLength: 4000 },
  },
  required: ['kind', 'recipients', 'subject', 'message', 'fields', 'submit', 'reason'],
  additionalProperties: false,
} as const;

export const TASK_INTENT_JSON_SCHEMA_STRING = JSON.stringify(TASK_INTENT_JSON_SCHEMA);

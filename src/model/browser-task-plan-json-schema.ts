const TYPE_EXACT_STEP = {
  type: 'object',
  properties: {
    operation: { const: 'TYPE_EXACT' },
    targetField: { type: 'string', minLength: 1, maxLength: 500 },
    value: { type: 'string', minLength: 1, maxLength: 8000 },
  },
  required: ['operation', 'targetField', 'value'],
  additionalProperties: false,
} as const;

const GENERATE_AND_TYPE_STEP = {
  type: 'object',
  properties: {
    operation: { const: 'GENERATE_AND_TYPE' },
    targetField: { type: 'string', minLength: 1, maxLength: 500 },
    instruction: { type: 'string', minLength: 1, maxLength: 8000 },
  },
  required: ['operation', 'targetField', 'instruction'],
  additionalProperties: false,
} as const;

const SELECT_STEP = {
  type: 'object',
  properties: {
    operation: { const: 'SELECT' },
    targetField: { type: 'string', minLength: 1, maxLength: 500 },
    value: { type: 'string', minLength: 1, maxLength: 8000 },
  },
  required: ['operation', 'targetField', 'value'],
  additionalProperties: false,
} as const;

const SET_CHECKED_STEP = {
  type: 'object',
  properties: {
    operation: { const: 'SET_CHECKED' },
    targetField: { type: 'string', minLength: 1, maxLength: 500 },
    checked: { type: 'boolean' },
  },
  required: ['operation', 'targetField', 'checked'],
  additionalProperties: false,
} as const;

export const BROWSER_TASK_PLAN_JSON_SCHEMA = {
  type: 'object',
  properties: {
    pageMode: { type: 'string', enum: ['MAIL_COMPOSER', 'CONTACT_FORM', 'GENERAL_FORM', 'GENERAL_PAGE'] },
    steps: {
      type: 'array',
      maxItems: 50,
      items: { oneOf: [TYPE_EXACT_STEP, GENERATE_AND_TYPE_STEP, SELECT_STEP, SET_CHECKED_STEP] },
    },
    commit: { type: 'string', enum: ['NONE', 'SUBMIT', 'SEND'] },
    unresolved: {
      type: 'array', maxItems: 50, items: {
        type: 'object',
        properties: {
          code: { type: 'string', enum: ['MISSING_VALUE', 'MISSING_REQUIRED_FIELD', 'UNSUPPORTED_OPERATION', 'AMBIGUOUS_FIELD'] },
          field: { type: 'string', maxLength: 500 },
          message: { type: 'string', maxLength: 2000 },
        },
        required: ['code', 'field', 'message'],
        additionalProperties: false,
      },
    },
    reason: { type: 'string', maxLength: 4000 },
  },
  required: ['pageMode', 'steps', 'commit', 'unresolved', 'reason'],
  additionalProperties: false,
} as const;

export const BROWSER_TASK_PLAN_JSON_SCHEMA_STRING = JSON.stringify(BROWSER_TASK_PLAN_JSON_SCHEMA);

export const GENERATED_FIELD_CONTENT_JSON_SCHEMA = {
  type: 'object',
  properties: { text: { type: 'string', minLength: 1, maxLength: 8000 } },
  required: ['text'],
  additionalProperties: false,
} as const;

export const GENERATED_FIELD_CONTENT_JSON_SCHEMA_STRING = JSON.stringify(GENERATED_FIELD_CONTENT_JSON_SCHEMA);

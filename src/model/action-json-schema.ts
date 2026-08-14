/**
 * WebLLM 0.2.84 requires response_format.schema to be a JSON-encoded string
 * whenever response_format.type is "json_object". Passing only the type makes
 * XGrammar call CompileJSONSchema(undefined), which throws a BindingError.
 */
export const MODEL_ACTION_JSON_SCHEMA = {
  type: 'object',
  oneOf: [
    {
      properties: {
        type: { const: 'CLICK' },
        targetId: { type: 'string', minLength: 1 },
      },
      required: ['type', 'targetId'],
      additionalProperties: false,
    },
    {
      properties: {
        type: { const: 'TYPE' },
        targetId: { type: 'string', minLength: 1 },
        value: { type: 'string', minLength: 1, maxLength: 500 },
      },
      required: ['type', 'targetId', 'value'],
      additionalProperties: false,
    },
    {
      properties: {
        type: { const: 'SELECT' },
        targetId: { type: 'string', minLength: 1 },
        value: { type: 'string', minLength: 1, maxLength: 500 },
      },
      required: ['type', 'targetId', 'value'],
      additionalProperties: false,
    },
    {
      properties: {
        type: { const: 'SCROLL' },
        value: { type: 'string', minLength: 1, maxLength: 500 },
      },
      required: ['type', 'value'],
      additionalProperties: false,
    },
    {
      properties: {
        type: { const: 'NAVIGATE' },
        url: { type: 'string', minLength: 1 },
      },
      required: ['type', 'url'],
      additionalProperties: false,
    },
  ],
} as const;

export const MODEL_ACTION_JSON_SCHEMA_STRING = JSON.stringify(MODEL_ACTION_JSON_SCHEMA);

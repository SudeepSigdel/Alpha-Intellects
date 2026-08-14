import { expect, test } from 'vitest';

import {
  MODEL_ACTION_JSON_SCHEMA,
  MODEL_ACTION_JSON_SCHEMA_STRING,
} from '../../src/model/action-json-schema';

test('provides WebLLM with a JSON-encoded schema string', () => {
  expect(typeof MODEL_ACTION_JSON_SCHEMA_STRING).toBe('string');
  expect(MODEL_ACTION_JSON_SCHEMA_STRING.length).toBeGreaterThan(0);
  expect(JSON.parse(MODEL_ACTION_JSON_SCHEMA_STRING)).toEqual(MODEL_ACTION_JSON_SCHEMA);
});

test('describes all supported browser action variants', () => {
  const variants = MODEL_ACTION_JSON_SCHEMA.oneOf.map((variant) => variant.properties.type.const);
  expect(variants).toEqual(['CLICK', 'TYPE', 'SELECT', 'SCROLL', 'NAVIGATE']);
});

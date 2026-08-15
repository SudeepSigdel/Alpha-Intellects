import { describe, expect, test } from 'vitest';

import { normalizeHttpUrl, parseSuppliedFormFields } from '../../src/slm/form-input';

describe('supplied form input parser', () => {
  test('parses line-oriented field data without changing values', () => {
    expect(parseSuppliedFormFields('Name = Bipin Paudel\nEmail: bipin@example.com')).toEqual({
      fields: [
        { field: 'Name', value: 'Bipin Paudel' },
        { field: 'Email', value: 'bipin@example.com' },
      ],
      errors: [],
      submit: false,
    });
  });

  test('parses JSON strings, numbers, and booleans', () => {
    expect(parseSuppliedFormFields('{"Age": 28, "Terms": true, "Country": "Nepal"}')).toEqual({
      fields: [
        { field: 'Age', value: '28' },
        { field: 'Terms', value: 'true' },
        { field: 'Country', value: 'Nepal' },
      ],
      errors: [],
      submit: false,
    });
  });


  test('accepts an explicit submit directive without treating it as a form field', () => {
    expect(parseSuppliedFormFields('Name = Bipin\n@submit = true')).toEqual({
      fields: [{ field: 'Name', value: 'Bipin' }],
      errors: [],
      submit: true,
    });
  });


  test('accepts @send and send aliases as explicit send directives', () => {
    expect(parseSuppliedFormFields('recipients = person@example.com\n@send = true')).toEqual({
      fields: [{ field: 'recipients', value: 'person@example.com' }],
      errors: [],
      submit: true,
    });
    expect(parseSuppliedFormFields('{"to":"person@example.com","send":true}')).toEqual({
      fields: [{ field: 'to', value: 'person@example.com' }],
      errors: [],
      submit: true,
    });
  });

  test('reports malformed lines and duplicate fields', () => {
    const parsed = parseSuppliedFormFields('Name = One\ninvalid line\nname = Two');
    expect(parsed.fields).toEqual([{ field: 'Name', value: 'One' }]);
    expect(parsed.errors).toHaveLength(2);
  });

  test('normalizes safe URLs and rejects unsafe schemes or credentials', () => {
    expect(normalizeHttpUrl('example.com/form')).toBe('https://example.com/form');
    expect(() => normalizeHttpUrl('javascript:alert(1)')).toThrow(/http or https/i);
    expect(() => normalizeHttpUrl('https://user:pass@example.com')).toThrow(/credentials/i);
  });
});

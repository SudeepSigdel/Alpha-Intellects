import type { ParsedFormFields, SuppliedFormField } from '../contracts/form-task-schema';

function normalizeFieldKey(value: string): string {
  return value.trim().toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

function validateFields(entries: readonly SuppliedFormField[]): ParsedFormFields {
  const fields: SuppliedFormField[] = [];
  const errors: string[] = [];
  const seen = new Set<string>();

  for (const [index, entry] of entries.entries()) {
    const field = entry.field.trim();
    const value = entry.value;
    if (!field) {
      errors.push(`Field entry ${index + 1} has no field name.`);
      continue;
    }

    const key = normalizeFieldKey(field);
    if (seen.has(key)) {
      errors.push(`Field "${field}" was supplied more than once.`);
      continue;
    }

    seen.add(key);
    fields.push({ field, value });
  }

  return { fields, errors };
}

function parseJsonObject(value: string): ParsedFormFields | null {
  if (!value.trim().startsWith('{')) return null;

  try {
    const parsed = JSON.parse(value) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { fields: [], errors: ['Form data JSON must be an object of field names to values.'] };
    }

    const entries: SuppliedFormField[] = [];
    let submit = false;
    for (const [field, rawValue] of Object.entries(parsed)) {
      if (typeof rawValue !== 'string' && typeof rawValue !== 'number' && typeof rawValue !== 'boolean') {
        return {
          fields: [],
          errors: [`Field "${field}" must have a string, number, or boolean value.`],
          submit: false,
        };
      }
      if (/^@?(?:submit|send)$/i.test(field.trim())) {
        if (typeof rawValue === 'boolean') submit = rawValue;
        else if (/^(?:1|true|yes|on)$/i.test(String(rawValue).trim())) submit = true;
        else if (!/^(?:0|false|no|off)$/i.test(String(rawValue).trim())) {
          return { fields: [], errors: [`Directive "${field}" must be true/false, yes/no, on/off, or 1/0.`], submit: false };
        }
        continue;
      }
      entries.push({ field, value: String(rawValue) });
    }
    const validated = validateFields(entries);
    return { ...validated, submit };
  } catch (error) {
    return {
      fields: [],
      errors: [`Form data is not valid JSON: ${error instanceof Error ? error.message : String(error)}`],
    };
  }
}

export function parseSuppliedFormFields(value: string): ParsedFormFields {
  const trimmed = value.trim();
  if (!trimmed) return { fields: [], errors: [], submit: false };

  const jsonResult = parseJsonObject(trimmed);
  if (jsonResult) return jsonResult;

  const fields: SuppliedFormField[] = [];
  const errors: string[] = [];
  let submit = false;
  for (const [index, rawLine] of value.split(/\r?\n/).entries()) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;

    const separator = line.includes('=') ? '=' : line.includes(':') ? ':' : null;
    if (!separator) {
      errors.push(`Line ${index + 1} must use "Field = Value" or "Field: Value".`);
      continue;
    }

    const separatorIndex = line.indexOf(separator);
    const field = line.slice(0, separatorIndex).trim();
    const fieldValue = line.slice(separatorIndex + 1).trim();
    if (/^@?(?:submit|send)$/i.test(field)) {
      if (/^(?:1|true|yes|on)$/i.test(fieldValue)) submit = true;
      else if (!/^(?:0|false|no|off)$/i.test(fieldValue)) errors.push(`Line ${index + 1} has an invalid send/submit directive value.`);
      continue;
    }
    if (!field) {
      errors.push(`Line ${index + 1} has no field name.`);
      continue;
    }
    fields.push({ field, value: fieldValue });
  }

  const validated = validateFields(fields);
  return { fields: validated.fields, errors: [...errors, ...validated.errors], submit };
}

export function normalizeHttpUrl(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return '';

  const withProtocol = /^[a-z][a-z\d+.-]*:/i.test(trimmed) ? trimmed : `https://${trimmed}`;
  const parsed = new URL(withProtocol);
  if ((parsed.protocol !== 'http:' && parsed.protocol !== 'https:') || parsed.username || parsed.password) {
    throw new Error('Website URL must use http or https and cannot contain embedded credentials.');
  }
  return parsed.href;
}

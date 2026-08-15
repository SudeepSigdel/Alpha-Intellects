import type { ModelAction } from '../contracts/action-schema';
import type { DOMElement, DOMOption, DOMSnapshot } from '../contracts/dom-schema';
import type { SuppliedFormField } from '../contracts/form-task-schema';

const TEXT_INPUT_TYPES = new Set([
  'color', 'date', 'datetime-local', 'email', 'month', 'number', 'range',
  'search', 'tel', 'text', 'time', 'url', 'week',
]);
const TRUE_VALUES = new Set(['1', 'true', 'yes', 'on', 'check', 'checked', 'select', 'selected']);
const FALSE_VALUES = new Set(['0', 'false', 'no', 'off', 'uncheck', 'unchecked', 'clear']);

export interface ExplicitFormActionResolution {
  field: SuppliedFormField;
  fieldKey: string;
  status: 'action' | 'satisfied' | 'blocked' | 'unmatched';
  action?: ModelAction;
  targetId?: string;
  reason: string;
}

function normalize(value: string | undefined): string {
  return (value ?? '').toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

function fieldKey(field: SuppliedFormField, index: number): string {
  return `${index}:${normalize(field.field)}`;
}

function descriptors(element: DOMElement): string[] {
  return [element.label, element.ariaLabel, element.groupLabel, element.name, element.id, element.htmlId, element.title, element.placeholder, element.autocomplete, element.text]
    .map(normalize)
    .filter(Boolean);
}

function isSensitiveField(element: DOMElement): boolean {
  if (element.type === 'password' || element.type === 'file') return true;
  const description = descriptors(element).join(' ');
  return /\b(?:password|passcode|pin|otp|one time|credit card|debit card|bank|routing|ssn|social security|passport|license|secret|token|api key|file upload)\b/.test(description);
}

type FieldIntent = 'recipient' | 'subject' | 'message' | 'generic';

function getFieldIntent(requestedField: string): FieldIntent {
  const requested = normalize(requestedField);
  if (/^(?:to|recipient|recipients|email recipient|email recipients|send to)$/.test(requested)) return 'recipient';
  if (/^(?:subject|email subject|mail subject)$/.test(requested)) return 'subject';
  if (/^(?:message|message body|body|email body|mail body|content)$/.test(requested)) return 'message';
  return 'generic';
}

function matchesFieldIntent(element: DOMElement, intent: FieldIntent): boolean {
  if (intent === 'generic') return true;
  const description = descriptors(element).join(' ');
  if (intent === 'recipient') {
    return element.tag === 'input' && (
      /^(?:to|cc|bcc)$/i.test(element.name ?? '')
      || /(?:to )?recipients?/.test(description)
    );
  }
  if (intent === 'subject') {
    return element.tag === 'input' && (
      /subject/.test(normalize(element.name))
      || /subject/.test(description)
    );
  }
  return element.type === 'contenteditable'
    || (element.role === 'textbox' && element.tag !== 'input')
    || /message body|email body|mail body/.test(description);
}

function scoreElement(element: DOMElement, requestedField: string): number {
  const requested = normalize(requestedField);
  if (!requested) return 0;
  const intent = getFieldIntent(requestedField);
  if (!matchesFieldIntent(element, intent)) return 0;

  const radio = element.type === 'radio';
  const scoredDescriptors: Array<[string | undefined, number]> = [
    // A radio label usually identifies an option (for example "Email"),
    // while the group name identifies the field (for example "Contact method").
    [element.label, radio ? 45 : 120],
    [element.ariaLabel, 115],
    [element.groupLabel, 112],
    [element.name, 110],
    [element.id, 109],
    [element.htmlId, 108],
    [element.title, 106],
    [element.autocomplete, 105],
    [element.placeholder, 100],
    [element.text, radio ? 40 : 90],
  ];

  let best = 0;
  for (const [descriptor, exactScore] of scoredDescriptors) {
    const normalized = normalize(descriptor);
    if (!normalized) continue;
    if (normalized === requested) best = Math.max(best, exactScore);
    else if (normalized.includes(requested) || requested.includes(normalized)) best = Math.max(best, 65);
    else {
      const requestedTokens = new Set(requested.split(' '));
      const descriptorTokens = normalized.split(' ');
      const matchingTokens = descriptorTokens.filter((token) => requestedTokens.has(token)).length;
      if (matchingTokens > 0) {
        best = Math.max(best, 30 + Math.round((matchingTokens / Math.max(requestedTokens.size, descriptorTokens.length)) * 30));
      }
    }
  }
  if (intent !== 'generic') best = Math.max(best, 150);
  return best;
}

function parseBoolean(value: string): boolean | null {
  const normalized = normalize(value);
  if (TRUE_VALUES.has(normalized)) return true;
  if (FALSE_VALUES.has(normalized)) return false;
  return null;
}

function resolveOption(options: readonly DOMOption[] | undefined, suppliedValue: string): DOMOption | undefined {
  const wanted = normalize(suppliedValue);
  return options?.find((option) => !option.disabled && normalize(option.value) === wanted)
    ?? options?.find((option) => !option.disabled && normalize(option.text) === wanted);
}

function compatibleElements(snapshot: DOMSnapshot): DOMElement[] {
  return snapshot.elements.filter((element) => {
    if (element.disabled || element.readOnly) return false;
    if (element.tag === 'textarea' || element.tag === 'select' || element.type === 'contenteditable') return true;
    if (element.tag === 'input') {
      const type = element.type?.toLowerCase() ?? 'text';
      return TEXT_INPUT_TYPES.has(type) || type === 'checkbox' || type === 'radio' || type === 'password' || type === 'file';
    }
    return element.role === 'radio' || element.role === 'checkbox' || element.role === 'listbox' || element.role === 'combobox';
  });
}

function chooseElement(snapshot: DOMSnapshot, field: SuppliedFormField): { element?: DOMElement; ambiguous?: boolean } {
  const ranked = compatibleElements(snapshot)
    .map((element) => ({ element, score: scoreElement(element, field.field) }))
    .filter(({ score }) => score >= 55)
    .sort((a, b) => b.score - a.score);

  if (ranked.length === 0) {
    const genericSelection = /\b(?:select|selection|option|choice|radio)\b/i.test(field.field);
    if (genericSelection) {
      const wanted = normalize(field.value);
      const matchingRadios = compatibleElements(snapshot).filter((element) =>
        (element.type === 'radio' || element.role === 'radio')
        && descriptors(element).some((descriptor) => descriptor === wanted || descriptor.includes(wanted)),
      );
      if (matchingRadios.length === 1) return { element: matchingRadios[0] };
      if (matchingRadios.length > 1) return { ambiguous: true };
    }
    return {};
  }
  if (ranked.length > 1 && ranked[0].score === ranked[1].score) {
    // Radio groups intentionally share a name. They are disambiguated using the supplied value below.
    const allRadio = ranked.filter(({ score }) => score === ranked[0].score)
      .every(({ element }) => element.type === 'radio');
    if (!allRadio) return { ambiguous: true };
  }
  return { element: ranked[0].element };
}

function resolveRadio(snapshot: DOMSnapshot, seed: DOMElement, suppliedValue: string): DOMElement | undefined {
  const group = snapshot.elements.filter((element) =>
    (element.tag === 'input' || element.role === 'radio')
    && (element.type === 'radio' || element.role === 'radio')
    && ((seed.name && element.name === seed.name) || element.id === seed.id),
  );
  const wanted = normalize(suppliedValue);
  return group.find((element) => descriptors(element).some((descriptor) => descriptor === wanted))
    ?? group.find((element) => descriptors(element).some((descriptor) => descriptor.includes(wanted)));
}

export function resolveSuppliedFormField(
  snapshot: DOMSnapshot,
  field: SuppliedFormField,
  index: number,
): ExplicitFormActionResolution {
  const key = fieldKey(field, index);
  const choice = chooseElement(snapshot, field);
  if (choice.ambiguous) {
    return { field, fieldKey: key, status: 'unmatched', reason: `Field "${field.field}" matches multiple controls. Use its exact label or name.` };
  }
  if (!choice.element) {
    return { field, fieldKey: key, status: 'unmatched', reason: `No editable control matches "${field.field}".` };
  }

  let element = choice.element;
  if (isSensitiveField(element)) {
    return {
      field,
      fieldKey: key,
      targetId: element.id,
      status: 'blocked',
      reason: `Sensitive field "${field.field}" is not sent to the model or typed automatically.`,
    };
  }

  if (element.tag === 'select' || element.role === 'listbox' || (element.role === 'combobox' && element.tag !== 'input')) {
    const option = resolveOption(element.options, field.value);
    if (!option) {
      return {
        field, fieldKey: key, targetId: element.id, status: 'unmatched',
        reason: `Value "${field.value}" is not an available option for "${field.field}".`,
      };
    }
    if (option.selected) {
      return { field, fieldKey: key, targetId: element.id, status: 'satisfied', reason: 'The requested option is already selected.' };
    }
    return { field, fieldKey: key, targetId: element.id, status: 'action', action: { type: 'SELECT', targetId: element.id, value: option.value }, reason: 'Matched supplied value to a select option.' };
  }

  const type = element.type?.toLowerCase() ?? element.role?.toLowerCase() ?? (element.tag === 'textarea' ? 'textarea' : 'text');
  if (type === 'checkbox') {
    const desired = parseBoolean(field.value);
    if (desired === null) {
      return { field, fieldKey: key, targetId: element.id, status: 'unmatched', reason: `Checkbox "${field.field}" requires true/false, yes/no, checked/unchecked, or on/off.` };
    }
    if (element.checked === desired) {
      return { field, fieldKey: key, targetId: element.id, status: 'satisfied', reason: 'The checkbox already has the requested state.' };
    }
    return { field, fieldKey: key, targetId: element.id, status: 'action', action: { type: 'CLICK', targetId: element.id }, reason: 'Matched an explicitly supplied checkbox state.' };
  }

  if (type === 'radio') {
    const selected = resolveRadio(snapshot, element, field.value);
    if (!selected) {
      return { field, fieldKey: key, targetId: element.id, status: 'unmatched', reason: `Radio option "${field.value}" was not found for "${field.field}".` };
    }
    if (selected.checked) {
      return { field, fieldKey: key, targetId: selected.id, status: 'satisfied', reason: 'The requested radio option is already selected.' };
    }
    element = selected;
    return { field, fieldKey: key, targetId: element.id, status: 'action', action: { type: 'CLICK', targetId: element.id }, reason: 'Matched the supplied radio option.' };
  }

  return {
    field,
    fieldKey: key,
    targetId: element.id,
    status: 'action',
    action: { type: 'TYPE', targetId: element.id, value: field.value },
    reason: 'Matched the field and preserved the exact user-supplied value.',
  };
}

/**
 * Verifies that an editable control retained the complete supplied value without
 * exposing that value in the semantic DOM snapshot. `valueLength` catches the
 * common partial-write/reversion case that a boolean `hasValue` cannot detect.
 */
export function isSuppliedFormFieldRetained(
  snapshot: DOMSnapshot,
  field: SuppliedFormField,
): boolean {
  const resolution = resolveSuppliedFormField(snapshot, field, 0);
  if (resolution.status === 'satisfied') return true;
  if (!resolution.targetId) return false;
  const element = snapshot.elements.find((candidate) => candidate.id === resolution.targetId);
  if (!element) return false;

  const type = element.type?.toLowerCase() ?? element.role?.toLowerCase();
  if (type === 'checkbox' || type === 'radio') {
    return element.checked === /^(?:true|yes|on|checked|1)$/i.test(field.value);
  }
  if (element.tag === 'select' || element.role === 'listbox' || element.role === 'combobox') {
    return element.options?.some((option) => option.selected
      && [option.value, option.text].some((value) => normalize(value) === normalize(field.value))) === true;
  }

  if (typeof element.valueLength === 'number') {
    const expectedLength = element.type === 'contenteditable' ? field.value.trim().length : field.value.length;
    return element.hasValue === true && element.valueLength === expectedLength;
  }
  return element.hasValue === true;
}

export function resolveNextSuppliedFormField(
  snapshot: DOMSnapshot,
  fields: readonly SuppliedFormField[],
  completedFieldKeys: ReadonlySet<string>,
): ExplicitFormActionResolution | null {
  for (const [index, field] of fields.entries()) {
    const key = fieldKey(field, index);
    if (!completedFieldKeys.has(key)) return resolveSuppliedFormField(snapshot, field, index);
  }
  return null;
}

export function resolveExplicitSubmitAction(snapshot: DOMSnapshot): ModelAction | null {
  const commitPattern = /\b(?:submit|send|continue|next|save|register|sign up|apply|confirm|finish)\b/i;
  const element = snapshot.elements.find((candidate) => {
    if (candidate.disabled) return false;
    if (candidate.tag === 'button' || candidate.role === 'button') {
      return commitPattern.test([candidate.text, candidate.label, candidate.ariaLabel, candidate.title].filter(Boolean).join(' '));
    }
    return candidate.tag === 'input'
      && (candidate.type === 'submit' || candidate.type === 'image')
      && commitPattern.test([candidate.text, candidate.label, candidate.ariaLabel, candidate.name].filter(Boolean).join(' '));
  });
  return element ? { type: 'CLICK', targetId: element.id } : null;
}

export function hasExplicitFormFields(fields: readonly SuppliedFormField[] | undefined): boolean {
  return Boolean(fields && fields.length > 0);
}


export interface FormSubmissionReadiness {
  ready: boolean;
  blockers: readonly string[];
}

function controlIsComplete(element: DOMElement): boolean {
  if (element.hasValue) return true;
  const type = element.type?.toLowerCase() ?? element.role?.toLowerCase();
  if (type === 'checkbox' || type === 'radio') return element.checked === true;
  if (element.tag === 'select' || element.role === 'listbox' || element.role === 'combobox') {
    return element.options?.some((option) => option.selected && normalize(option.value || option.text).length > 0) === true;
  }
  return false;
}

function radioGroupKey(element: DOMElement): string {
  return normalize(element.groupLabel) || normalize(element.name) || element.id;
}

function radioGroupIsComplete(snapshot: DOMSnapshot, element: DOMElement): boolean {
  const key = radioGroupKey(element);
  return snapshot.elements.some((candidate) => {
    const type = candidate.type?.toLowerCase() ?? candidate.role?.toLowerCase();
    return type === 'radio' && radioGroupKey(candidate) === key && candidate.checked === true;
  });
}

/**
 * Prevents a commit attempt when the live page still has required controls that
 * are empty, sensitive, ambiguous, or absent from the prompt-derived mapping.
 */
export function analyzeFormSubmissionReadiness(
  snapshot: DOMSnapshot,
  fields: readonly SuppliedFormField[],
): FormSubmissionReadiness {
  const coveredTargetIds = new Set<string>();
  for (const field of fields) {
    const choice = chooseElement(snapshot, field);
    if (choice.element) coveredTargetIds.add(choice.element.id);
    if (choice.element && (choice.element.type === 'radio' || choice.element.role === 'radio')) {
      const selected = resolveRadio(snapshot, choice.element, field.value);
      if (selected) coveredTargetIds.add(selected.id);
    }
  }

  const blockers: string[] = [];
  const processedRequiredRadioGroups = new Set<string>();
  for (const element of snapshot.elements) {
    if (element.disabled || element.readOnly) continue;
    const label = descriptors(element)[0] || element.id;
    if (element.valid === false && controlIsComplete(element)) {
      blockers.push(`Field "${label}" contains a value that the page reports as invalid.`);
      continue;
    }

    const type = element.type?.toLowerCase() ?? element.role?.toLowerCase();
    if (element.required && type === 'radio') {
      const groupKey = radioGroupKey(element);
      if (processedRequiredRadioGroups.has(groupKey)) continue;
      processedRequiredRadioGroups.add(groupKey);
      if (radioGroupIsComplete(snapshot, element)) continue;

      const groupCovered = snapshot.elements.some((candidate) => {
        const candidateType = candidate.type?.toLowerCase() ?? candidate.role?.toLowerCase();
        return candidateType === 'radio'
          && radioGroupKey(candidate) === groupKey
          && coveredTargetIds.has(candidate.id);
      });
      if (!groupCovered) blockers.push(`Required field "${element.groupLabel ?? element.name ?? label}" has no safe value in the task prompt.`);
      else blockers.push(`Required field "${element.groupLabel ?? element.name ?? label}" is not selected on the page.`);
      continue;
    }

    if (!element.required || controlIsComplete(element)) continue;
    if (isSensitiveField(element)) {
      blockers.push(`Required sensitive field "${label}" cannot be filled automatically.`);
      continue;
    }
    if (!coveredTargetIds.has(element.id)) {
      blockers.push(`Required field "${label}" has no safe value in the task prompt.`);
    } else {
      blockers.push(`Required field "${label}" is still empty on the page.`);
    }
  }

  return { ready: blockers.length === 0, blockers };
}

import type { ModelAction } from '../contracts/action-schema';
import type { DOMElement, DOMOption, DOMSnapshot } from '../contracts/dom-schema';

const FORM_GOAL_PATTERN = /(?:fill|complete|populate|enter).*form|form.*(?:fill|complete|populate|enter)/i;
const SENSITIVE_FIELD_PATTERN = /\b(?:password|passcode|pin|cvv|cvc|security code|credit card|debit card|card number|bank account|routing number|social security|ssn|passport|tax id)\b/i;
const CONSENT_FIELD_PATTERN = /\b(?:accept|agree|consent|terms|privacy|subscribe|newsletter|marketing|remember me)\b/i;
const NON_TEXT_INPUT_TYPES = new Set([
  'button',
  'checkbox',
  'file',
  'hidden',
  'image',
  'password',
  'radio',
  'reset',
  'submit',
]);

export interface FormActionResolution {
  action: ModelAction | null;
  source: 'model' | 'fallback' | 'complete';
  reason: string;
}

function fieldDescription(element: DOMElement): string {
  return [element.label, element.ariaLabel, element.name, element.placeholder]
    .filter((value): value is string => typeof value === 'string' && value.length > 0)
    .join(' ');
}

function isSensitiveField(element: DOMElement): boolean {
  return element.type === 'password' || element.type === 'file' || SENSITIVE_FIELD_PATTERN.test(fieldDescription(element));
}

function isConsentField(element: DOMElement): boolean {
  return CONSENT_FIELD_PATTERN.test(fieldDescription(element));
}

function hasValue(element: DOMElement): boolean {
  return element.hasValue === true;
}

function selectedUsableOption(element: DOMElement): DOMOption | undefined {
  return element.options?.find((option) => option.selected && option.value.trim().length > 0);
}

function firstUsableOption(element: DOMElement): DOMOption | undefined {
  return element.options?.find((option) => !option.disabled && option.value.trim().length > 0);
}

function defaultTextValue(element: DOMElement): string {
  const description = fieldDescription(element).toLowerCase();
  const type = element.type?.toLowerCase() ?? 'text';

  if (type === 'email' || /\be-?mail\b/.test(description)) return 'alex.morgan@example.com';
  if (type === 'tel' || /\b(phone|mobile|telephone)\b/.test(description)) return '2025550147';
  if (type === 'url' || /\b(website|url|portfolio|linkedin)\b/.test(description)) return 'https://example.com';
  if (type === 'number' || type === 'range' || /\b(quantity|amount|count|age|years?)\b/.test(description)) {
    return element.min && Number.isFinite(Number(element.min)) ? element.min : '1';
  }
  if (type === 'date') return '2000-01-01';
  if (type === 'month') return '2000-01';
  if (type === 'week') return '2000-W01';
  if (type === 'time') return '09:00';
  if (type === 'datetime-local') return '2000-01-01T09:00';
  if (type === 'color') return '#3366cc';
  if (/\b(first name|given name)\b/.test(description)) return 'Alex';
  if (/\b(last name|surname|family name)\b/.test(description)) return 'Morgan';
  if (/\b(full name|your name|name)\b/.test(description)) return 'Alex Morgan';
  if (/\b(user ?name|login)\b/.test(description)) return 'alex.morgan';
  if (/\b(company|organisation|organization|employer)\b/.test(description)) return 'Example Company';
  if (/\b(job title|occupation|role)\b/.test(description)) return 'Software Engineer';
  if (/\b(address|street)\b/.test(description)) return '123 Main Street';
  if (/\b(city|town)\b/.test(description)) return 'New York';
  if (/\b(state|province|region)\b/.test(description)) return 'New York';
  if (/\b(zip|postal)\b/.test(description)) return '10001';
  if (/\b(note|message|comment|description|details)\b/.test(description) || element.tag === 'textarea') {
    return 'This is a sample note.';
  }
  if (type === 'search') return 'example';

  return 'Sample value';
}

function formCandidates(snapshot: DOMSnapshot, completedTargetIds: ReadonlySet<string>): ModelAction[] {
  const actions: ModelAction[] = [];
  const seenRadioGroups = new Set<string>();

  for (const element of snapshot.elements) {
    if (element.disabled || element.readOnly || completedTargetIds.has(element.id) || isSensitiveField(element)) {
      continue;
    }

    if (element.tag === 'textarea') {
      if (!hasValue(element)) {
        actions.push({ type: 'TYPE', targetId: element.id, value: defaultTextValue(element) });
      }
      continue;
    }

    if (element.tag === 'select') {
      if (!selectedUsableOption(element)) {
        const option = firstUsableOption(element);
        if (option) actions.push({ type: 'SELECT', targetId: element.id, value: option.value });
      }
      continue;
    }

    if (element.tag !== 'input') continue;

    const type = element.type?.toLowerCase() ?? 'text';
    if (type === 'checkbox') {
      // Checking terms, subscriptions, and other consent controls is a user
      // decision, not ordinary form population.
      if (!element.checked && !isConsentField(element)) {
        actions.push({ type: 'CLICK', targetId: element.id });
      }
      continue;
    }

    if (type === 'radio') {
      const group = element.name ?? element.id;
      if (!element.checked && !seenRadioGroups.has(group) && !isConsentField(element)) {
        actions.push({ type: 'CLICK', targetId: element.id });
        seenRadioGroups.add(group);
      }
      continue;
    }

    if (!NON_TEXT_INPUT_TYPES.has(type) && !hasValue(element)) {
      actions.push({ type: 'TYPE', targetId: element.id, value: defaultTextValue(element) });
    }
  }

  return actions;
}

function isValidModelCandidate(modelAction: ModelAction, candidates: readonly ModelAction[]): boolean {
  const candidate = candidates.find((item) => 'targetId' in item && 'targetId' in modelAction && item.targetId === modelAction.targetId);
  if (!candidate || candidate.type !== modelAction.type) return false;

  if (modelAction.type === 'SELECT') {
    return candidates.some((item) => item.type === 'SELECT' && item.targetId === modelAction.targetId && item.value === modelAction.value);
  }

  if (modelAction.type === 'TYPE') {
    return modelAction.value.trim().length > 0;
  }

  return modelAction.type === 'CLICK';
}

export function isFormFillingGoal(goal: string): boolean {
  return FORM_GOAL_PATTERN.test(goal);
}

export function getFormFillCandidates(
  snapshot: DOMSnapshot,
  completedTargetIds: ReadonlySet<string> = new Set(),
): readonly ModelAction[] {
  return formCandidates(snapshot, completedTargetIds);
}

export function resolveFormAction(
  modelAction: ModelAction,
  snapshot: DOMSnapshot,
  completedTargetIds: ReadonlySet<string> = new Set(),
): FormActionResolution {
  const candidates = formCandidates(snapshot, completedTargetIds);
  if (candidates.length === 0) {
    return {
      action: null,
      source: 'complete',
      reason: 'No unfilled, non-sensitive form controls remain.',
    };
  }

  if (isValidModelCandidate(modelAction, candidates)) {
    return {
      action: modelAction,
      source: 'model',
      reason: 'The model selected an unfilled, eligible form control.',
    };
  }

  return {
    action: candidates[0],
    source: 'fallback',
    reason: `Replaced non-progressing ${modelAction.type} proposal with the next eligible form control.`,
  };
}

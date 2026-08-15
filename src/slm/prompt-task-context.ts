import type { DOMElement, DOMSnapshot } from '../contracts/dom-schema';
import type { PromptTaskIntent } from '../contracts/task-intent-schema';
import type { SuppliedFormField } from '../contracts/form-task-schema';

function normalize(value: string | undefined): string {
  return (value ?? '').toLocaleLowerCase().replace(/[^\p{L}\p{N}@._+-]+/gu, ' ').trim();
}

function descriptor(element: DOMElement): string {
  return element.label
    ?? element.ariaLabel
    ?? element.groupLabel
    ?? element.name
    ?? element.placeholder
    ?? element.text
    ?? '';
}

function aliases(element: DOMElement): string[] {
  const values = [element.label, element.ariaLabel, element.groupLabel, element.name, element.placeholder]
    .map(normalize)
    .filter(Boolean);
  return [...new Set(values.flatMap((value) => [
    value,
    value.replace(/^(?:your|the|enter|input)\s+/, ''),
  ]).filter(Boolean))].sort((a, b) => b.length - a.length);
}

function isSensitive(element: DOMElement): boolean {
  const text = normalize([
    element.type,
    element.label,
    element.ariaLabel,
    element.name,
    element.placeholder,
    element.autocomplete,
  ].filter(Boolean).join(' '));
  return element.type === 'password'
    || element.type === 'file'
    || /\b(?:password|passcode|pin|otp|one time|credit card|debit card|bank|routing|ssn|social security|passport|license|secret|token|api key|file|upload)\b/.test(text);
}

function isEditableControl(element: DOMElement): boolean {
  if (element.disabled || element.readOnly || element.hasValue || isSensitive(element)) return false;
  if (element.tag === 'textarea' || element.tag === 'select' || element.type === 'contenteditable') return true;
  if (element.role === 'textbox' && element.tag !== 'input') return true;
  if (element.role === 'radio' || element.role === 'checkbox' || element.role === 'combobox' || element.role === 'listbox') return true;
  if (element.tag !== 'input') return false;
  return !['button', 'submit', 'reset', 'image', 'hidden', 'file', 'password'].includes(element.type?.toLowerCase() ?? 'text');
}

function hasNegativeCommit(goal: string): boolean {
  return /\b(?:do not|don['’]t|without|not)\s+(?:submit|send|save|continue|confirm|register|finish)\b/i.test(goal);
}

function wantsCommit(goal: string): boolean {
  return !hasNegativeCommit(goal)
    && /\b(?:submit|send|save|continue|confirm|register|finish)\b/i.test(goal);
}

function requestedSyntheticData(goal: string): boolean {
  return /\b(?:example|sample|fake|dummy|test|synthetic)\s+(?:data|values?|details?|information)\b/i.test(goal);
}

function extractClause(goal: string, pattern: RegExp): string | null {
  const match = goal.match(pattern)?.[1]?.trim();
  return match ? match : null;
}

function isAbsenceRequest(goal: string): boolean {
  const text = normalize(goal);
  const absenceCue = [
    'absence',
    'absent',
    'not going',
    'not being able to attend',
    "won't be going",
    'cannot attend',
    "can't attend",
    'unable to attend',
    'missing class',
    'miss class',
    'skip class',
    'skip college',
  ].some((cue) => text.includes(cue));
  const scheduleCue = ['college', 'school', 'class', 'lecture', 'campus', 'university', 'tomorrow', 'today', 'morning', 'afternoon']
    .some((cue) => text.includes(cue));
  return absenceCue && scheduleCue;
}

function buildDeterministicEmailDraft(goal: string): { subject: string; message: string } {
  const cleanTopic = (value: string): string => value.replace(/[.\s]+$/, '').trim();
  const explicitSubject = extractClause(goal, /\bsubject\s*(?:is|=|:)?\s*["']([^"']+)["']/i)
    ?? extractClause(goal, /\bsubject\s*(?:is|=|:)\s*([^,.;]+)/i);
  if (isAbsenceRequest(goal)) {
    return {
      subject: explicitSubject ?? 'Absence for tomorrow',
      message: 'Hello,\n\nI will be unable to attend college tomorrow. Please excuse my absence.\n\nRegards',
    };
  }
  const explicitMessage = extractClause(goal, /\b(?:message|body|content)\s*(?:is|=|:)?\s*["']([^"']+)["']/i)
    ?? extractClause(goal, /\b(?:message|body|content)\s*(?:is|=|:)\s*(.+?)(?=\s+and\s+(?:send|deliver)\b|$)/i)
    ?? extractClause(goal, /\b(?:saying|tell(?:ing)?)\s+(?:(?:him|her|them|the recipient)\s+)?(?:that\s+)?(.+?)(?:\s+and\s+(?:send|deliver)\b|$)/i)
    ?? extractClause(goal, /\b(?:about|regarding)\s+(.+?)(?:\s+and\s+(?:send|deliver)\b|$)/i);

  if (explicitMessage) {
    const topic = cleanTopic(explicitMessage);
    const subject = explicitSubject
      ?? topic.split(/\s+/).slice(0, 8).join(' ').replace(/^./, (character) => character.toUpperCase());
    return { subject, message: explicitMessage };
  }

  if (/\b(?:invite|invitation|inviting|ceremony|workshop|event|meeting)\b/i.test(goal)) {
    const topic = cleanTopic(
      extractClause(goal, /\b(?:for|about|to)\s+(.+?)(?:\s+and\s+(?:send|deliver)\b|$)/i)
      ?? extractClause(goal, /\b(?:invite|invitation)\s+(.+?)(?:\s+and\s+(?:send|deliver)\b|$)/i)
      ?? 'the event',
    );
    return {
      subject: explicitSubject ?? 'Invitation',
      message: `Hello,\n\nYou are warmly invited to ${topic}. We would be honored by your presence.\n\nRegards`,
    };
  }

  const topic = extractClause(goal, /\b(?:about|regarding|for)\s+(.+?)(?:\s+and\s+(?:send|deliver)\b|$)/i)
    ?? extractClause(goal, /\b(?:email|mail|message)\s*(?:about|regarding|for)?\s+(.+?)(?:\s+and\s+(?:send|deliver)\b|$)/i)
    ?? 'the requested update';
  return {
    subject: explicitSubject
      ?? topic.split(/\s+/).slice(0, 8).join(' ').replace(/^./, (character) => character.toUpperCase()),
    message: `Hello,\n\nI am writing regarding ${topic}.\n\nRegards`,
  };
}

function syntheticValue(element: DOMElement, index: number): string {
  const key = normalize(descriptor(element));
  const type = normalize(element.type);
  if (/\b(?:full )?name\b/.test(key)) return 'Test User';
  if (/\bage\b/.test(key) || type === 'number' || type === 'range') {
    const minimum = Number(element.min);
    const maximum = Number(element.max);
    const preferred = /\bage\b/.test(key) ? 22 : 1;
    const bounded = Number.isFinite(minimum) ? Math.max(preferred, minimum) : preferred;
    return String(Number.isFinite(maximum) ? Math.min(bounded, maximum) : bounded);
  }
  if (/\bemail\b/.test(key) || type === 'email') return 'test.user@example.com';
  if (/\b(?:phone|mobile|telephone)\b/.test(key) || type === 'tel') return '5550100200';
  if (/\bcar.*model|model.*number\b/.test(key)) return 'TEST-100';
  if (/\b(?:registration|plate).*number|vehicle.*number\b/.test(key)) return 'TEST-REG-001';
  if (/\baddress\b/.test(key)) return '123 Example Street';
  if (/\b(?:city|town)\b/.test(key)) return 'Example City';
  if (/\b(?:zip|postal)\b/.test(key)) return '10001';
  if (/\b(?:note|notes|message|description|comment|summary|about)\b/.test(key)) return 'Sample information for testing.';
  if (type === 'url') return 'https://example.com';
  if (type === 'date') return '2000-01-01';
  return `Example value ${index + 1}`;
}

function optionMentioned(goal: string, elements: readonly DOMElement[]): DOMElement | null {
  const normalizedGoal = normalize(goal);
  return elements.find((element) => {
    const option = normalize(element.ariaLabel ?? element.text ?? element.label);
    return option.length > 0 && normalizedGoal.includes(option);
  }) ?? null;
}

function cleanExtractedValue(value: string): string {
  return value
    .replace(/\s+(?:and\s+)?(?:then\s+)?(?:do not|don['’]t|without|not)\s+(?:submit|send|save|continue|confirm|register|finish)(?:\s+(?:it|the form))?[.!]?$/i, '')
    .replace(/\s+(?:and\s+)?(?:then\s+)?(?:submit|send|save|continue|confirm|register|finish)(?:\s+(?:it|the form))?[.!]?$/i, '')
    .replace(/\s+please[.!]?$/i, '')
    .trim()
    .replace(/^[=:\s]+|["'\s.,;]+$/g, '');
}

function extractExplicitValue(goal: string, element: DOMElement, allAliases: readonly string[]): string | null {
  for (const alias of aliases(element)) {
    const escaped = alias.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
    const nextLabels = allAliases
      .filter((candidate) => candidate !== alias)
      .map((candidate) => candidate.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+'))
      .join('|');
    const boundary = nextLabels
      ? `(?=\\s*(?:(?:,|;)\\s*|\\band\\b\\s+|then\\s+)?(?:${nextLabels})\\b|$)`
      : '(?=\\s*(?:,|;)|$)';
    const pattern = new RegExp(`\\b${escaped}\\b(?:\\s+(?:field|input|box|question))?\\s*(?:=|:|is\\b|with\\b|as\\b|to\\b)?\\s*["']?(.+?)["']?${boundary}`, 'i');
    const match = goal.match(pattern);
    let value = match?.[1] ? cleanExtractedValue(match[1]) : '';
    // Natural instructions commonly repeat the label after a connector, for
    // example “fill the age field with age 44”. The repeated label describes
    // the target and is not part of the value.
    if (value) {
      const repeatedAlias = new RegExp(`^${escaped}\\b\\s*(?:=|:|is\\b|with\\b|as\\b|to\\b)?\\s*`, 'i');
      value = cleanExtractedValue(value.replace(repeatedAlias, ''));
    }
    if (value) return value;
  }
  return null;
}

function deriveFormFields(goal: string, snapshot: DOMSnapshot): SuppliedFormField[] {
  const controls = snapshot.elements.filter(isEditableControl);
  const allAliases = controls.flatMap(aliases);
  const synthetic = requestedSyntheticData(goal);
  const fields: SuppliedFormField[] = [];
  const handledRadioGroups = new Set<string>();

  for (const [index, element] of controls.entries()) {
    const field = descriptor(element);
    if (!field) continue;

    if (element.role === 'radio' || element.type === 'radio') {
      const group = element.groupLabel ?? field;
      const groupKey = normalize(group);
      if (handledRadioGroups.has(groupKey)) continue;
      handledRadioGroups.add(groupKey);
      const groupElements = controls.filter((candidate) => normalize(candidate.groupLabel ?? descriptor(candidate)) === groupKey);
      const choice = optionMentioned(goal, groupElements) ?? (synthetic ? groupElements[0] : null);
      if (choice) fields.push({ field: group, value: choice.ariaLabel ?? choice.text ?? choice.label ?? field });
      continue;
    }

    if (element.tag === 'select' || element.role === 'listbox' || (element.role === 'combobox' && element.tag !== 'input')) {
      const mentioned = element.options?.find((option) => normalize(goal).includes(normalize(option.text)));
      const choice = mentioned ?? (synthetic ? element.options?.find((option) => !option.disabled && normalize(option.value)) : undefined);
      if (choice) fields.push({ field, value: choice.text || choice.value });
      continue;
    }

    if (element.role === 'checkbox' || element.type === 'checkbox') {
      const aliasPattern = aliases(element).map((alias) => alias.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+')).join('|');
      const explicitlyFalse = aliasPattern.length > 0
        && new RegExp(`(?:uncheck|disable|leave\\s+unchecked|do\\s+not\\s+(?:check|accept))[^.;,]*?(?:${aliasPattern})|(?:${aliasPattern})[^.;,]*?(?:false|no|off|unchecked)`, 'i').test(goal);
      const explicitlyTrue = aliasPattern.length > 0
        && new RegExp(`(?:check|enable|accept|agree\\s+to)[^.;,]*?(?:${aliasPattern})|(?:${aliasPattern})[^.;,]*?(?:true|yes|on|checked)`, 'i').test(goal);
      if (explicitlyFalse) fields.push({ field, value: 'false' });
      else if (explicitlyTrue) fields.push({ field, value: 'true' });
      continue;
    }

    const explicit = extractExplicitValue(goal, element, allAliases);
    if (explicit !== null) fields.push({ field, value: explicit });
    else if (synthetic) fields.push({ field, value: syntheticValue(element, index) });
  }

  return fields;
}

function deriveEmailIntent(goal: string): PromptTaskIntent | null {
  const recipients = [...new Set(goal.match(/[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9.-]+\.[a-z]{2,}/gi) ?? [])];
  const emailTask = recipients.length > 0 && (
    /\b(?:send|compose|draft|deliver|write)\b.*\b(?:email|mail|message)\b/i.test(goal)
    || /\b(?:email|mail)\b\s+(?:to\s+)?[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@/i.test(goal)
  );
  if (!emailTask) return null;
  const draft = buildDeterministicEmailDraft(goal);

  return {
    kind: 'EMAIL',
    recipients: recipients.join(', '),
    subject: draft.subject,
    message: draft.message,
    fields: [],
    submit: wantsCommit(goal) && /\b(?:send|deliver)\b/i.test(goal),
    reason: 'Derived email recipient and content directly from the user instruction; no separate task-context inference was required.',
  };
}

export function derivePromptTaskContext(goal: string, snapshot: DOMSnapshot): PromptTaskIntent {
  const email = deriveEmailIntent(goal);
  if (email) return email;

  if (/\b(?:send|compose|draft|deliver|write)\b.*\b(?:email|mail)\b/i.test(goal)) {
    return {
      kind: 'BLOCKED', recipients: '', subject: '', message: '', fields: [], submit: false,
      reason: 'An email task requires at least one recipient address in the prompt.',
    };
  }

  const formTask = /\b(?:fill|complete|populate|enter|answer|update|put|set|type)\b/i.test(goal)
    && (/\bform\b/i.test(goal) || snapshot.elements.some(isEditableControl));
  if (formTask) {
    const fields = deriveFormFields(goal, snapshot);
    if (fields.length === 0) {
      return {
        kind: 'BLOCKED', recipients: '', subject: '', message: '', fields: [], submit: false,
        reason: 'No safe field values could be derived. Supply exact values or explicitly request example data.',
      };
    }
    return {
      kind: 'FORM',
      recipients: '',
      subject: '',
      message: '',
      fields,
      submit: wantsCommit(goal),
      reason: requestedSyntheticData(goal)
        ? 'Generated clearly synthetic values for safe non-sensitive controls from the live DOM.'
        : 'Mapped exact values from the instruction to controls in the live DOM.',
    };
  }

  if (/\b(?:read|summarize|summarise|understand|explain|analy|list|what|who|when|where|why|how|about|tldr|key points|main points|overview|meaning|extract|compare)\b/i.test(goal)) {
    return {
      kind: 'READ', recipients: '', subject: '', message: '', fields: [], submit: false,
      reason: 'The instruction asks to read, summarize, or reason about page content; route to the semantic content extractor.',
    };
  }

  return {
    kind: 'ACTION', recipients: '', subject: '', message: '', fields: [], submit: false,
    reason: 'No deterministic email or form context was needed; continue with the guarded local SLM action planner.',
  };
}

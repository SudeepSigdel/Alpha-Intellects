import type { DOMElement, DOMOption, DOMSnapshot } from '../contracts/dom-schema';
import type { ModelRequest } from './types';

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function formatString(value: string): string {
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    return '""';
  }

  if (/[\s"\\]/.test(trimmed)) {
    return JSON.stringify(trimmed);
  }

  return trimmed;
}

function pushField(parts: string[], key: string, value: string | undefined): void {
  if (isNonEmptyString(value)) {
    parts.push(`${key}=${formatString(value)}`);
  }
}

function formatOption(option: DOMOption): string {
  const parts = ['  - option'];
  parts.push(`value=${formatString(option.value)}`);
  pushField(parts, 'text', option.text);
  if (option.selected) {
    parts.push('selected');
  }
  if (option.disabled) {
    parts.push('disabled');
  }

  return parts.join(' ');
}

function formatElement(element: DOMElement): string[] {
  const parts = [`[${element.id}]`, element.tag];

  pushField(parts, 'role', element.role);
  pushField(parts, 'text', element.text);
  pushField(parts, 'label', element.label);
  pushField(parts, 'placeholder', element.placeholder);
  pushField(parts, 'ariaLabel', element.ariaLabel);
  pushField(parts, 'type', element.type);
  pushField(parts, 'name', element.name);
  pushField(parts, 'htmlId', element.htmlId);
  pushField(parts, 'title', element.title);
  pushField(parts, 'groupLabel', element.groupLabel);
  pushField(parts, 'autocomplete', element.autocomplete);
  pushField(parts, 'min', element.min);
  pushField(parts, 'max', element.max);
  if (typeof element.maxLength === 'number') parts.push(`maxLength=${element.maxLength}`);

  if (element.hasValue && element.type !== 'password' && element.type !== 'file') {
    parts.push('filled');
  }

  if (element.required) {
    parts.push('required');
  }

  if (element.valid === false) {
    parts.push('invalid');
  }

  if (element.readOnly) {
    parts.push('readonly');
  }

  if (element.disabled) {
    parts.push('disabled');
  }

  if (element.checked) {
    parts.push('checked');
  }

  if (element.selected) {
    parts.push('selected');
  }

  const lines = [parts.join(' ')];
  if (element.options && element.options.length > 0) {
    lines.push(...element.options.map((option) => formatOption(option)));
  }

  return lines;
}

export function domSnapshotToContext(snapshot: DOMSnapshot): string {
  const lines = [
    'PAGE',
    `title: ${formatString(snapshot.title)}`,
    `url: ${formatString(snapshot.url)}`,
    '',
    'ELEMENTS',
  ];

  if (snapshot.elements.length === 0) {
    lines.push('(none)');
    return lines.join('\n');
  }

  for (const element of snapshot.elements) {
    lines.push(...formatElement(element));
  }

  return lines.join('\n');
}

export function buildModelRequest(task: string, snapshot: DOMSnapshot): ModelRequest {
  return {
    task,
    context: domSnapshotToContext(snapshot),
    snapshot,
  };
}

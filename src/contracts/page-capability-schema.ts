import type { DOMElement, DOMSnapshot } from './dom-schema';

export type PageMode = 'MAIL_COMPOSER' | 'CONTACT_FORM' | 'GENERAL_FORM' | 'GENERAL_PAGE';

export interface EditablePageField {
  id: string;
  label: string;
  type: string;
  required: boolean;
}

export interface PageCommitControl {
  id: string;
  text: string;
}

export interface PageCapabilities {
  mode: PageMode;
  editableFields: EditablePageField[];
  commitControls: PageCommitControl[];
  supportsExplicitRecipient: boolean;
  supportsSubject: boolean;
  supportsMessage: boolean;
}

function normalize(value: string | undefined): string {
  return (value ?? '').toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

export function elementDescriptor(element: DOMElement): string {
  return element.label
    ?? element.ariaLabel
    ?? element.groupLabel
    ?? element.name
    ?? element.placeholder
    ?? element.title
    ?? element.text
    ?? element.id;
}

export function isEditableElement(element: DOMElement): boolean {
  if (element.disabled || element.readOnly) return false;
  if (element.tag === 'textarea' || element.tag === 'select' || element.role === 'listbox') return true;
  if (element.role === 'textbox' || element.role === 'combobox' || element.role === 'checkbox' || element.role === 'radio') return true;
  return element.tag === 'input' && !['button', 'submit', 'reset', 'image', 'hidden', 'file', 'password'].includes(element.type ?? 'text');
}

function isCommitControl(element: DOMElement): boolean {
  if (element.disabled) return false;
  const role = element.role ?? '';
  if (element.tag !== 'button' && role !== 'button' && !(element.tag === 'input' && ['submit', 'image'].includes(element.type ?? ''))) return false;
  return /\b(?:send|submit|continue|save|register|apply|confirm|finish|next)\b/i.test(
    [element.text, element.label, element.ariaLabel, element.title].filter(Boolean).join(' '),
  );
}

export function detectPageCapabilities(snapshot: DOMSnapshot): PageCapabilities {
  const editable = snapshot.elements.filter(isEditableElement);
  const descriptors = editable.map((element) => normalize(elementDescriptor(element)));
  const supportsExplicitRecipient = descriptors.some((value) => /^(?:to|recipient|recipients|to recipients)$/.test(value));
  const supportsSubject = descriptors.some((value) => /\bsubject\b/.test(value));
  const supportsMessage = descriptors.some((value) => /\b(?:message|body|content|comment|notes?)\b/.test(value));
  const hasName = descriptors.some((value) => /^(?:name|your name|full name)$/.test(value));
  const hasSenderEmail = descriptors.some((value) => /^(?:email|your email|email address)$/.test(value));
  const commitControls = snapshot.elements.filter(isCommitControl).map((element) => ({
    id: element.id,
    text: element.text ?? element.label ?? element.ariaLabel ?? element.title ?? 'Submit',
  }));

  let mode: PageMode = 'GENERAL_PAGE';
  const hostname = (() => {
    try { return new URL(snapshot.url).hostname; } catch { return ''; }
  })();
  const gmail = /(?:^|\.)mail\.google\.com$/i.test(hostname);
  if (gmail || (supportsExplicitRecipient && supportsSubject && supportsMessage)) {
    mode = 'MAIL_COMPOSER';
  } else if (supportsMessage && (hasName || hasSenderEmail) && commitControls.length > 0) {
    mode = 'CONTACT_FORM';
  } else if (editable.length > 0) {
    mode = 'GENERAL_FORM';
  }

  const editableFields: EditablePageField[] = editable.map((element) => ({
    id: element.id,
    label: elementDescriptor(element),
    type: element.type ?? element.role ?? element.tag,
    required: element.required === true,
  }));
  if (gmail) {
    if (!supportsExplicitRecipient) editableFields.push({ id: 'virtual-mail-recipient', label: 'To recipients', type: 'email-recipient', required: true });
    if (!supportsSubject) editableFields.push({ id: 'virtual-mail-subject', label: 'Subject', type: 'text', required: true });
    if (!supportsMessage) editableFields.push({ id: 'virtual-mail-message', label: 'Message Body', type: 'contenteditable', required: true });
  }

  return {
    mode,
    editableFields,
    commitControls,
    supportsExplicitRecipient: gmail || supportsExplicitRecipient,
    supportsSubject: gmail || supportsSubject,
    supportsMessage: gmail || supportsMessage,
  };
}

import type { DOMElement, DOMOption, DOMSnapshot } from '../contracts/dom-schema';

interface DOMSnapshotExtractionOptions {
  attributeName?: string;
}

interface SnapshotWindow extends Window {
  __aegisSnapshotCounter?: number;
}

export function extractDOMSnapshot(options: DOMSnapshotExtractionOptions = {}): DOMSnapshot {
  if (typeof document === 'undefined' || typeof window === 'undefined') {
    throw new Error('extractDOMSnapshot must run in a browser context');
  }

  const attributeName = options.attributeName ?? 'data-browser-interactive-id';
  const snapshotWindow = window as SnapshotWindow;

  const normalizeText = (value: string | null | undefined): string | undefined => {
    const trimmed = value?.trim();
    return trimmed && trimmed.length > 0 ? trimmed : undefined;
  };

  const getVisibleText = (element: Element): string | undefined => {
    if (!(element instanceof HTMLElement)) {
      return undefined;
    }

    return normalizeText(element.innerText) ?? normalizeText(element.textContent);
  };

  const isVisible = (element: Element): boolean => {
    if (!(element instanceof HTMLElement)) {
      return false;
    }

    if (element.hidden || element.getAttribute('aria-hidden') === 'true') {
      return false;
    }

    const style = window.getComputedStyle(element);
    if (style.display === 'none' || style.visibility === 'hidden') {
      return false;
    }

    return element.getClientRects().length > 0;
  };

  const getRole = (element: HTMLElement): string | undefined => {
    const explicitRole = normalizeText(element.getAttribute('role'));
    if (explicitRole) {
      return explicitRole;
    }

    if (element instanceof HTMLButtonElement) {
      return 'button';
    }

    if (element instanceof HTMLTextAreaElement) {
      return 'textbox';
    }

    if (element instanceof HTMLSelectElement) {
      return 'combobox';
    }

    if (element instanceof HTMLAnchorElement) {
      return 'link';
    }

    if (element.isContentEditable) {
      return 'textbox';
    }

    if (element instanceof HTMLInputElement) {
      switch (element.type) {
        case 'checkbox':
          return 'checkbox';
        case 'radio':
          return 'radio';
        case 'button':
        case 'submit':
        case 'reset':
        case 'image':
        case 'file':
          return 'button';
        default:
          return 'textbox';
      }
    }

    return undefined;
  };

  const getLabel = (element: HTMLElement): string | undefined => {
    const labels = 'labels' in element
      ? Array.from((element as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement | HTMLButtonElement).labels ?? [])
      : [];

    for (const label of labels) {
      const text = getVisibleText(label);
      if (text) {
        return text;
      }
    }

    const wrappingLabel = element.closest('label');
    if (wrappingLabel) {
      const text = getVisibleText(wrappingLabel);
      if (text) {
        return text;
      }
    }

    const labelledBy = normalizeText(element.getAttribute('aria-labelledby'));
    if (labelledBy) {
      const parts = labelledBy
        .split(/\s+/)
        .map((id) => document.getElementById(id))
        .map((labelElement) => (labelElement ? getVisibleText(labelElement) : undefined))
        .filter((value): value is string => Boolean(value));

      if (parts.length > 0) {
        return parts.join(' ');
      }
    }

    return undefined;
  };

  const getAriaLabel = (element: HTMLElement): string | undefined => normalizeText(element.getAttribute('aria-label'));

  const getGroupLabel = (element: HTMLElement): string | undefined => {
    const role = getRole(element);
    if (role !== 'radio' && role !== 'checkbox' && role !== 'option') return undefined;

    const group = element.closest('[role="radiogroup"], [role="group"], [role="listbox"], fieldset');
    if (group instanceof HTMLElement) {
      const explicit = getAriaLabel(group) ?? getLabel(group);
      if (explicit) return explicit;
      const legend = group.querySelector('legend, [role="heading"]');
      if (legend) {
        const text = getVisibleText(legend);
        if (text) return text;
      }
    }

    // Google Forms places each question inside role=listitem and typically
    // renders the question text as a heading near the custom radio control.
    const question = element.closest('[role="listitem"]');
    const heading = question?.querySelector('[role="heading"], legend');
    return heading ? getVisibleText(heading) : undefined;
  };

  const getCommonFields = (element: HTMLElement): Partial<DOMElement> => {
    const fields: Partial<DOMElement> = {};

    const role = getRole(element);
    if (role) {
      fields.role = role;
    }

    const label = getLabel(element);
    if (label) {
      fields.label = label;
    }

    const ariaLabel = getAriaLabel(element);
    if (ariaLabel) {
      fields.ariaLabel = ariaLabel;
    }

    const groupLabel = getGroupLabel(element);
    if (groupLabel) fields.groupLabel = groupLabel;

    const name = normalizeText(element.getAttribute('name'));
    if (name) {
      fields.name = name;
    }

    const htmlId = normalizeText(element.id);
    if (htmlId) fields.htmlId = htmlId;

    const title = normalizeText(element.getAttribute('title'));
    if (title) fields.title = title;

    const placeholder = normalizeText(element.getAttribute('placeholder')) ?? normalizeText(element.getAttribute('aria-placeholder'));
    if (placeholder && (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement || element.isContentEditable)) {
      fields.placeholder = placeholder;
    }

    const nativeRequired = element instanceof HTMLInputElement
      || element instanceof HTMLTextAreaElement
      || element instanceof HTMLSelectElement
      ? element.required
      : false;
    const ariaRequired = element.getAttribute('aria-required') === 'true';
    const requiredGroup = element.closest('[role="radiogroup"][aria-required="true"], [role="group"][aria-required="true"], fieldset[aria-required="true"]');
    if (nativeRequired || ariaRequired || requiredGroup) {
      fields.required = true;
    }

    if (
      element instanceof HTMLInputElement
      || element instanceof HTMLTextAreaElement
      || element instanceof HTMLSelectElement
    ) {
      if (element.willValidate) fields.valid = element.checkValidity();
    }

    if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) {
      fields.readOnly = element.readOnly;
      if (element.maxLength >= 0) fields.maxLength = element.maxLength;
      const autocomplete = normalizeText(element.autocomplete);
      if (autocomplete && autocomplete !== 'off') fields.autocomplete = autocomplete;
    }

    if (element instanceof HTMLInputElement) {
      const min = normalizeText(element.min);
      const max = normalizeText(element.max);
      if (min) fields.min = min;
      if (max) fields.max = max;
    }

    if (
      element instanceof HTMLButtonElement
      || element instanceof HTMLAnchorElement
      || ['button', 'radio', 'checkbox', 'option'].includes(element.getAttribute('role') ?? '')
    ) {
      const text = getVisibleText(element);
      if (text) fields.text = text;
    }

    if (element instanceof HTMLInputElement && ['button', 'submit', 'reset', 'image'].includes(element.type)) {
      const text = normalizeText(element.value) ?? normalizeText(element.getAttribute('alt'));
      if (text) fields.text = text;
    }

    const disabled = element instanceof HTMLInputElement
      || element instanceof HTMLButtonElement
      || element instanceof HTMLSelectElement
      || element instanceof HTMLTextAreaElement
      ? element.disabled
      : undefined;

    const ariaDisabled = element.getAttribute('aria-disabled') === 'true';
    if (disabled !== undefined || ariaDisabled) {
      fields.disabled = disabled === true || ariaDisabled;
    }

    const selected = element instanceof HTMLSelectElement
      ? Array.from(element.options).some((option) => option.selected)
      : undefined;

    if (selected !== undefined) {
      fields.selected = selected;
    }

    return fields;
  };

  const supportedElements = Array.from(document.querySelectorAll('input, button, select, textarea, a[href], [role=button], [role=radio], [role=checkbox], [role=listbox], [role=combobox], [role=textbox], [contenteditable=true]')).filter(
    (element): element is HTMLElement => {
      if (!(element instanceof HTMLElement)) {
        return false;
      }

      if (!isVisible(element)) {
        return false;
      }

      if (element.tagName === 'INPUT' && element instanceof HTMLInputElement && element.type === 'hidden') {
        return false;
      }

      return true;
    },
  );

  document.querySelectorAll(`[${attributeName}]`).forEach((element) => {
    element.removeAttribute(attributeName);
  });

  const elements = supportedElements.map((element, index) => {
    const id = `e${index + 1}`;
    element.setAttribute(attributeName, id);

    const snapshotElement: DOMElement = {
      id,
      tag: element.tagName.toLowerCase(),
      ...getCommonFields(element),
    };

    if (element instanceof HTMLInputElement) {
      const inputType = normalizeText(element.type);
      if (inputType) {
        snapshotElement.type = inputType;
      }

      if (element.type === 'checkbox' || element.type === 'radio') {
        snapshotElement.checked = element.checked;
      } else if (['text', 'search', 'email', 'tel', 'url', 'number', 'range', 'date', 'month', 'week', 'time', 'datetime-local', 'color'].includes(element.type) && element.value.length > 0) {
        snapshotElement.hasValue = true;
        snapshotElement.valueLength = element.value.length;
      }
    }

    if (element instanceof HTMLTextAreaElement && element.value.length > 0) {
      snapshotElement.hasValue = true;
      snapshotElement.valueLength = element.value.length;
    }

    if (element instanceof HTMLSelectElement) {
      snapshotElement.options = Array.from(element.options).map((option): DOMOption => ({
        value: option.value,
        text: normalizeText(option.text) ?? '',
        selected: option.selected || undefined,
        disabled: option.disabled || undefined,
      }));
    }

    if (element.isContentEditable) {
      snapshotElement.type = 'contenteditable';
      const editableValue = (element.innerText ?? element.textContent ?? '').trim();
      if (editableValue.length > 0) {
        snapshotElement.hasValue = true;
        snapshotElement.valueLength = editableValue.length;
      }
    }

    const customRole = element.getAttribute('role');
    if (customRole === 'radio' || customRole === 'checkbox') {
      snapshotElement.type = customRole;
      snapshotElement.checked = element.getAttribute('aria-checked') === 'true';
    }

    if (customRole === 'listbox' || customRole === 'combobox') {
      snapshotElement.options = Array.from(element.querySelectorAll('[role="option"]')).map((option): DOMOption => ({
        value: option.getAttribute('data-value') ?? option.getAttribute('aria-label') ?? normalizeText(option.textContent) ?? '',
        text: normalizeText(option.textContent) ?? option.getAttribute('aria-label') ?? '',
        selected: option.getAttribute('aria-selected') === 'true' || undefined,
        disabled: option.getAttribute('aria-disabled') === 'true' || undefined,
      }));
    }

    return snapshotElement;
  });

  snapshotWindow.__aegisSnapshotCounter = (snapshotWindow.__aegisSnapshotCounter ?? 0) + 1;

  return {
    snapshotId: `s${snapshotWindow.__aegisSnapshotCounter}`,
    url: window.location.href,
    title: document.title,
    elements,
  };
}

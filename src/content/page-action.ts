export interface PageActionResult {
  ok: boolean;
  reason?: string;
  value?: string;
}

/** Self-contained because Chrome serializes this function into the target tab. */
export async function runTargetActionInPage(
  attributeName: string,
  targetValue: string,
  mode: 'CLICK' | 'TYPE' | 'SELECT',
  payload: string | null,
): Promise<PageActionResult> {
  const selector = `[${attributeName}="${targetValue}"]`;
  const element = document.querySelector(selector);
  if (!element) return { ok: false, reason: 'missing-target' };
  const wait = (milliseconds: number) => new Promise<void>((resolve) => setTimeout(resolve, milliseconds));

  if (mode === 'CLICK') {
    const clickable = element as HTMLElement;
    const description = [clickable.innerText, clickable.textContent, clickable.getAttribute('aria-label')]
      .filter(Boolean)
      .join(' ');
    const emailSendControl = /\bsend\b/i.test(description) && Boolean(clickable.closest('[role="dialog"]'));
    const composeDialog = emailSendControl ? clickable.closest('[role="dialog"]') : null;

    clickable.scrollIntoView({ block: 'center', inline: 'nearest' });
    clickable.focus({ preventScroll: true });
    clickable.click();

    if (emailSendControl) {
      const deadline = Date.now() + 1_000;
      while (Date.now() < deadline) {
        if (!clickable.isConnected || !composeDialog?.isConnected) return { ok: true };
        await wait(25);
      }
      return { ok: false, reason: 'send-not-confirmed' };
    }
    return { ok: true };
  }

  if (mode === 'TYPE') {
    const nextValue = payload ?? '';
    if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) {
      if (element.disabled || element.readOnly || element.type === 'password' || element.type === 'file') {
        return { ok: false, reason: 'not-editable' };
      }

      const prototype = element instanceof HTMLInputElement ? HTMLInputElement.prototype : HTMLTextAreaElement.prototype;
      const valueSetter = Object.getOwnPropertyDescriptor(prototype, 'value')?.set;
      const trackedElement = element as typeof element & { _valueTracker?: { setValue: (value: string) => void } };
      const applyValue = (useEditingCommand: boolean) => {
        const previousValue = element.value;
        element.scrollIntoView({ block: 'center', inline: 'nearest' });
        element.focus({ preventScroll: true });
        element.select();
        element.dispatchEvent(new InputEvent('beforeinput', {
          bubbles: true, composed: true, cancelable: true, inputType: 'insertReplacementText', data: nextValue,
        }));

        // Native prototype assignment is required for React and other frameworks
        // that install an instance-level value tracker. execCommand is retained as
        // a second-pass browser editing path for pages that ignore assignment.
        if (useEditingCommand && typeof document.execCommand === 'function') {
          document.execCommand('insertText', false, nextValue);
        }
        if (element.value !== nextValue) {
          if (valueSetter) valueSetter.call(element, nextValue);
          else element.value = nextValue;
        }

        trackedElement._valueTracker?.setValue(previousValue);
        element.dispatchEvent(new InputEvent('input', {
          bubbles: true, composed: true, inputType: 'insertReplacementText', data: nextValue,
        }));
        element.dispatchEvent(new Event('change', { bubbles: true, composed: true }));
      };

      applyValue(false);

      const recipientField = /^(?:to|cc|bcc)$/i.test(element.name)
        || /(?:recipients?|send to)/i.test(element.getAttribute('aria-label') ?? '');
      if (recipientField) {
        for (const eventName of ['keydown', 'keypress', 'keyup']) {
          element.dispatchEvent(new KeyboardEvent(eventName, {
            key: 'Enter', code: 'Enter', keyCode: 13, which: 13,
            bubbles: true, composed: true, cancelable: true,
          }));
        }
        await wait(150);
        element.blur();
        await wait(150);

        const composeContainer = element.closest('[role="dialog"]') ?? element.parentElement;
        const committedRecipient = composeContainer?.querySelector(
          `[email="${CSS.escape(nextValue)}"], [data-hovercard-id="${CSS.escape(nextValue)}"]`,
        );
        const visibleRecipient = composeContainer?.textContent?.includes(nextValue) === true;
        const retainedValue = element.value.trim().includes(nextValue);
        return {
          ok: Boolean(committedRecipient) || visibleRecipient || retainedValue,
          ...(retainedValue ? { value: element.value } : {}),
          ...(!committedRecipient && !visibleRecipient && !retainedValue ? { reason: 'recipient-not-committed' } : {}),
        };
      }

      element.blur();
      await wait(75);
      if (element.value !== nextValue) {
        applyValue(true);
        element.blur();
        await wait(100);
      }
      return {
        ok: element.value === nextValue,
        value: element.value,
        ...(element.value !== nextValue ? { reason: 'value-not-retained' } : {}),
      };
    }

    if (element instanceof HTMLElement && element.isContentEditable) {
      element.scrollIntoView({ block: 'center', inline: 'nearest' });
      element.focus({ preventScroll: true });
      document.getSelection()?.selectAllChildren(element);
      let inserted = false;
      if (typeof document.execCommand === 'function') {
        inserted = document.execCommand('insertText', false, nextValue);
      }
      if (!inserted || (element.innerText ?? element.textContent ?? '').trim() !== nextValue.trim()) {
        element.replaceChildren(document.createTextNode(nextValue));
      }
      element.dispatchEvent(new InputEvent('beforeinput', { bubbles: true, composed: true, inputType: 'insertText', data: nextValue }));
      element.dispatchEvent(new InputEvent('input', { bubbles: true, composed: true, inputType: 'insertText', data: nextValue }));
      element.dispatchEvent(new Event('change', { bubbles: true, composed: true }));
      element.blur();
      await wait(25);
      return { ok: (element.innerText ?? element.textContent ?? '').trim() === nextValue.trim() };
    }
    return { ok: false, reason: 'not-text-input' };
  }

  if (element instanceof HTMLSelectElement) {
    const selected = Array.from(element.options).find((option) => option.value === payload)
      ?? Array.from(element.options).find((option) => option.label === payload || option.text === payload);
    if (!selected) return { ok: false, reason: 'option-not-found' };
    element.value = selected.value;
    element.dispatchEvent(new Event('input', { bubbles: true }));
    element.dispatchEvent(new Event('change', { bubbles: true }));
    return { ok: true, value: selected.value };
  }

  if (element.getAttribute('role') === 'listbox' || element.getAttribute('role') === 'combobox') {
    (element as HTMLElement).click();
    const wanted = (payload ?? '').trim().toLocaleLowerCase();
    const option = Array.from(document.querySelectorAll('[role="option"]')).find((candidate) =>
      candidate.getAttribute('aria-disabled') !== 'true'
      && [candidate.getAttribute('data-value'), candidate.getAttribute('aria-label'), candidate.textContent]
        .some((value) => value?.trim().toLocaleLowerCase() === wanted),
    );
    if (!(option instanceof HTMLElement)) return { ok: false, reason: 'option-not-found' };
    option.scrollIntoView({ block: 'nearest' });
    option.click();
    return { ok: true };
  }
  return { ok: false, reason: 'not-select' };
}

/** Explicit email-send fallback for rich mail composers whose Send control is omitted from semantic snapshots. */
export async function clickComposeSendInPage(): Promise<PageActionResult> {
  const wait = (milliseconds: number) => new Promise<void>((resolve) => setTimeout(resolve, milliseconds));
  const isVisible = (element: HTMLElement): boolean => {
    const style = getComputedStyle(element);
    return !element.hidden
      && element.getAttribute('aria-hidden') !== 'true'
      && style.display !== 'none'
      && style.visibility !== 'hidden'
      && element.getClientRects().length > 0;
  };

  const dialogs = Array.from(document.querySelectorAll('[role="dialog"]')).filter(
    (element): element is HTMLElement => element instanceof HTMLElement && isVisible(element),
  );
  const composeDialog = dialogs.find((dialog) => {
    const description = [dialog.getAttribute('aria-label'), dialog.querySelector('[role="heading"]')?.textContent]
      .filter(Boolean)
      .join(' ');
    const hasEditableBody = dialog.querySelector('[contenteditable="true"], [role="textbox"]') !== null;
    return hasEditableBody && (!description || /new message|compose|message/i.test(description));
  }) ?? dialogs.find((dialog) => dialog.querySelector('[contenteditable="true"]'));

  if (!composeDialog) return { ok: false, reason: 'compose-dialog-not-found' };

  const candidates = Array.from(composeDialog.querySelectorAll('[role="button"], button, input[type="submit"], input[type="button"]'))
    .filter((element): element is HTMLElement => element instanceof HTMLElement && isVisible(element));
  const sendButton = candidates.find((element) => {
    if (element.getAttribute('aria-disabled') === 'true') return false;
    if ('disabled' in element && (element as HTMLButtonElement | HTMLInputElement).disabled) return false;
    const description = [
      element.getAttribute('aria-label'),
      element.getAttribute('data-tooltip'),
      element.getAttribute('title'),
      element instanceof HTMLInputElement ? element.value : undefined,
      element.innerText,
      element.textContent,
    ].filter(Boolean).join(' ').replace(/[\u200e\u200f\u202a-\u202e]/g, ' ').trim();
    return /^send(?:\b|\s|\()/i.test(description);
  });

  if (!sendButton) return { ok: false, reason: 'send-button-not-found' };

  sendButton.scrollIntoView({ block: 'center', inline: 'nearest' });
  sendButton.focus({ preventScroll: true });
  sendButton.click();

  const deadline = Date.now() + 5_000;
  while (Date.now() < deadline) {
    if (!sendButton.isConnected || !composeDialog.isConnected) return { ok: true };
    await wait(100);
  }
  return { ok: false, reason: 'send-not-confirmed' };
}

export interface EmailComposeInput {
  recipients: string;
  subject: string;
  message: string;
  send: boolean;
}

/**
 * Executes an email compose workflow atomically in the live page. Keeping the
 * fields in one page-context operation avoids stale element ids while Gmail
 * rerenders the compose dialog after recipient/subject/body updates.
 */
export async function runEmailComposeInPage(input: EmailComposeInput): Promise<PageActionResult> {
  const wait = (milliseconds: number) => new Promise<void>((resolve) => setTimeout(resolve, milliseconds));
  const isVisible = (element: Element | null): element is HTMLElement => {
    if (!(element instanceof HTMLElement)) return false;
    const style = getComputedStyle(element);
    return !element.hidden
      && element.getAttribute('aria-hidden') !== 'true'
      && style.display !== 'none'
      && style.visibility !== 'hidden'
      && element.getClientRects().length > 0;
  };
  const normalizedText = (value: string | null | undefined) => (value ?? '')
    .replace(/[\u200e\u200f\u202a-\u202e]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const description = (element: Element) => normalizedText([
    element.getAttribute('aria-label'),
    element.getAttribute('data-tooltip'),
    element.getAttribute('title'),
    element instanceof HTMLInputElement ? element.value : undefined,
    element.textContent,
  ].filter(Boolean).join(' '));
  const findComposeDialog = (): HTMLElement | null => {
    const dialogs = Array.from(document.querySelectorAll('[role="dialog"]')).filter(isVisible);
    const composeDialogs = dialogs.filter((dialog) =>
      dialog.querySelector('[contenteditable="true"], [aria-label*="Message Body" i]') !== null
      || /new message|compose/i.test(description(dialog)),
    );
    return composeDialogs.at(-1) ?? null;
  };
  const waitForComposeDialog = async (timeoutMs: number): Promise<HTMLElement | null> => {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const dialog = findComposeDialog();
      if (dialog) return dialog;
      await wait(50);
    }
    return null;
  };

  let dialog = findComposeDialog();
  if (!dialog) {
    const composeButton = Array.from(document.querySelectorAll('[role="button"], button'))
      .filter(isVisible)
      .find((element) => /^compose\b/i.test(description(element)));
    if (!(composeButton instanceof HTMLElement)) return { ok: false, reason: 'compose-button-not-found' };
    composeButton.click();
    dialog = await waitForComposeDialog(5_000);
  }
  if (!dialog) return { ok: false, reason: 'compose-dialog-not-found' };

  const setInputValue = (element: HTMLInputElement | HTMLTextAreaElement, value: string): void => {
    const previousValue = element.value;
    const prototype = element instanceof HTMLInputElement ? HTMLInputElement.prototype : HTMLTextAreaElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(prototype, 'value')?.set;
    element.focus();
    if (typeof document.execCommand === 'function') {
      element.select();
      document.execCommand('insertText', false, value);
    }
    if (element.value !== value) {
      if (setter) setter.call(element, value);
      else element.value = value;
    }
    const tracked = element as typeof element & { _valueTracker?: { setValue: (previous: string) => void } };
    tracked._valueTracker?.setValue(previousValue);
    element.dispatchEvent(new InputEvent('beforeinput', { bubbles: true, composed: true, inputType: 'insertText', data: value }));
    element.dispatchEvent(new InputEvent('input', { bubbles: true, composed: true, inputType: 'insertText', data: value }));
    element.dispatchEvent(new Event('change', { bubbles: true, composed: true }));
  };

  const findRecipientInput = (scope: HTMLElement): HTMLInputElement | null => Array.from(scope.querySelectorAll('input'))
    .filter(isVisible)
    .find((element) => /^(?:to|cc|bcc)$/i.test(element.name)
      || /(?:to )?recipients?|send to/i.test(element.getAttribute('aria-label') ?? ''))
    ?? null;

  if (!findRecipientInput(dialog)) return { ok: false, reason: 'recipient-field-not-found' };

  const recipients = input.recipients.split(/[;,\n]+/).map((value) => value.trim()).filter(Boolean);
  if (recipients.length === 0) return { ok: false, reason: 'recipient-required' };
  for (const recipient of recipients) {
    dialog = findComposeDialog() ?? dialog;
    const alreadyCommitted = dialog.querySelector(
      `[email="${CSS.escape(recipient)}"], [data-hovercard-id="${CSS.escape(recipient)}"]`,
    );
    if (alreadyCommitted) continue;

    const recipientInput = findRecipientInput(dialog);
    if (!recipientInput) return { ok: false, reason: 'recipient-field-not-found' };
    setInputValue(recipientInput, recipient);
    for (const eventName of ['keydown', 'keypress', 'keyup']) {
      recipientInput.dispatchEvent(new KeyboardEvent(eventName, {
        key: 'Enter', code: 'Enter', keyCode: 13, which: 13,
        bubbles: true, composed: true, cancelable: true,
      }));
    }
    await wait(100);

    dialog = findComposeDialog() ?? dialog;
    const committed = dialog.querySelector(
      `[email="${CSS.escape(recipient)}"], [data-hovercard-id="${CSS.escape(recipient)}"]`,
    );
    const visibleAddress = normalizedText(dialog.textContent).includes(recipient);
    if (!committed && !visibleAddress) return { ok: false, reason: 'recipient-not-committed' };
  }

  dialog = findComposeDialog() ?? dialog;
  const subjectInput = Array.from(dialog.querySelectorAll('input'))
    .filter(isVisible)
    .find((element) => /subject/i.test([
      element.name,
      element.getAttribute('aria-label'),
      element.getAttribute('placeholder'),
    ].filter(Boolean).join(' ')));
  if (!(subjectInput instanceof HTMLInputElement)) return { ok: false, reason: 'subject-field-not-found' };
  setInputValue(subjectInput, input.subject);
  subjectInput.blur();
  await wait(25);
  dialog = findComposeDialog() ?? dialog;
  const currentSubject = Array.from(dialog.querySelectorAll('input'))
    .filter(isVisible)
    .find((element) => /subject/i.test([
      element.name,
      element.getAttribute('aria-label'),
      element.getAttribute('placeholder'),
    ].filter(Boolean).join(' ')));
  if (!(currentSubject instanceof HTMLInputElement) || currentSubject.value !== input.subject) {
    return { ok: false, reason: 'subject-not-set' };
  }

  dialog = findComposeDialog() ?? dialog;
  const body = Array.from(dialog.querySelectorAll('[contenteditable="true"], [role="textbox"]'))
    .filter(isVisible)
    .find((element) => element.isContentEditable
      && /message body|body|message/i.test([
        element.getAttribute('aria-label'),
        element.getAttribute('data-placeholder'),
        element.getAttribute('aria-placeholder'),
      ].filter(Boolean).join(' ')))
    ?? Array.from(dialog.querySelectorAll('[contenteditable="true"]')).filter(isVisible).at(-1);
  if (!(body instanceof HTMLElement)) return { ok: false, reason: 'message-field-not-found' };

  body.focus({ preventScroll: true });
  document.getSelection()?.selectAllChildren(body);
  let inserted = false;
  if (typeof document.execCommand === 'function') inserted = document.execCommand('insertText', false, input.message);
  if (!inserted || normalizedText(body.innerText ?? body.textContent) !== normalizedText(input.message)) {
    body.replaceChildren(document.createTextNode(input.message));
  }
  body.dispatchEvent(new InputEvent('beforeinput', { bubbles: true, composed: true, inputType: 'insertText', data: input.message }));
  body.dispatchEvent(new InputEvent('input', { bubbles: true, composed: true, inputType: 'insertText', data: input.message }));
  body.dispatchEvent(new Event('change', { bubbles: true, composed: true }));
  body.blur();
  await wait(25);
  if (normalizedText(body.innerText ?? body.textContent) !== normalizedText(input.message)) {
    return { ok: false, reason: 'message-not-set' };
  }

  if (!input.send) return { ok: true };

  const findSendButton = (scope: HTMLElement): HTMLElement | null => Array.from(
    scope.querySelectorAll('[role="button"], button, input[type="submit"], input[type="button"]'),
  )
    .filter(isVisible)
    .find((element) => {
      if (element.getAttribute('aria-disabled') === 'true') return false;
      if ('disabled' in element && (element as HTMLButtonElement | HTMLInputElement).disabled) return false;
      return /^send(?:\b|\s|\()/i.test(description(element));
    }) as HTMLElement | undefined ?? null;

  let sendButton: HTMLElement | null = null;
  const sendReadyDeadline = Date.now() + 1_500;
  while (Date.now() < sendReadyDeadline) {
    dialog = findComposeDialog() ?? dialog;
    sendButton = findSendButton(dialog);
    if (sendButton) break;
    await wait(50);
  }
  if (!sendButton) return { ok: false, reason: 'send-button-not-found' };

  sendButton.scrollIntoView({ block: 'center', inline: 'nearest' });
  sendButton.focus({ preventScroll: true });
  sendButton.click();
  const deadline = Date.now() + 4_000;
  while (Date.now() < deadline) {
    if (!sendButton.isConnected || !dialog.isConnected) return { ok: true };
    await wait(50);
  }
  return { ok: false, reason: 'send-not-confirmed' };
}

/** Clicks a form commit control and confirms that the page accepted the commit. */
export async function runFormSubmitInPage(
  attributeName: string,
  targetValue: string,
): Promise<PageActionResult> {
  const selector = `[${attributeName}="${targetValue}"]`;
  const element = document.querySelector(selector);
  if (!(element instanceof HTMLElement)) return { ok: false, reason: 'missing-target' };
  if (element.getAttribute('aria-disabled') === 'true') return { ok: false, reason: 'not-editable' };
  if ('disabled' in element && (element as HTMLButtonElement | HTMLInputElement).disabled) {
    return { ok: false, reason: 'not-editable' };
  }

  const wait = (milliseconds: number) => new Promise<void>((resolve) => setTimeout(resolve, milliseconds));
  const initialUrl = window.location.href;
  const form = element.closest('form, [role="form"], [role="list"]');
  const initialText = (document.body.innerText ?? document.body.textContent ?? '').replace(/\s+/g, ' ').trim();
  const successPattern = /\b(?:response recorded|submitted successfully|submission received|thank you|thanks for submitting|successfully submitted|form submitted)\b/i;

  element.scrollIntoView({ block: 'center', inline: 'nearest' });
  element.focus({ preventScroll: true });
  element.click();

  const deadline = Date.now() + 4_000;
  while (Date.now() < deadline) {
    if (!element.isConnected || (form && !form.isConnected) || window.location.href !== initialUrl) {
      return { ok: true };
    }
    const currentText = (document.body.innerText ?? document.body.textContent ?? '').replace(/\s+/g, ' ').trim();
    if (currentText !== initialText && successPattern.test(currentText)) return { ok: true };
    await wait(50);
  }
  return { ok: false, reason: 'submission-not-confirmed' };
}

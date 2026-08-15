import type { PromptTaskIntent } from '../contracts/task-intent-schema';

function normalized(value: string): string {
  return value.toLocaleLowerCase().replace(/\s+/g, ' ').trim();
}

function blocked(reason: string): PromptTaskIntent {
  return {
    kind: 'BLOCKED',
    recipients: '',
    subject: '',
    message: '',
    fields: [],
    submit: false,
    reason,
  };
}

function emailsIn(value: string): Set<string> {
  return new Set((value.match(/[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+/gi) ?? [])
    .map((email) => email.toLocaleLowerCase()));
}

function allowsGeneratedEmailMessage(goal: string): boolean {
  return /\b(?:write|create|generate|draft|compose|make)\b.*\b(?:email|mail|message|content|text)\b/i.test(goal)
    || /\b(?:send|email)\b.*\b(?:message|update|congratulations?|wishes?|invitation|reminder|summary|apology|thank|notice)\b/i.test(goal)
    || /\b(?:saying|telling|about|regarding)\b/i.test(goal);
}

function allowsGeneratedFormValue(goal: string, field: string): boolean {
  const generativeInstruction = /\b(?:write|create|generate|draft|compose|make)\b/i.test(goal);
  const generativeField = /\b(?:message|note|description|content|comment|summary|bio|about|answer|cover letter)\b/i.test(field);
  const syntheticDataRequested = /\b(?:example|sample|fake|dummy|test|synthetic)\s+(?:data|values?|details?|information)\b/i.test(goal);
  const sensitiveField = /\b(?:password|passcode|pin|otp|one time|credit card|debit card|bank|routing|ssn|social security|passport|license|secret|token|api key)\b/i.test(field);
  return (generativeInstruction && generativeField) || (syntheticDataRequested && !sensitiveField);
}


function allowsCommit(goal: string, kind: PromptTaskIntent['kind']): boolean {
  const denied = /\b(?:do not|don['’]t|without|not)\s+(?:send|submit|save|continue|confirm|register|deliver)\b/i.test(goal);
  if (denied) return false;
  return kind === 'EMAIL'
    ? /\b(?:send|deliver|transmit)\b/i.test(goal)
    : /\b(?:submit|save|continue|confirm|register|send|finish)\b/i.test(goal);
}

/**
 * Treat model output as untrusted. This second layer prevents an SLM from
 * inventing recipients or personal form values and independently gates commit
 * operations from the original user instruction.
 */
export function guardPromptTaskIntent(goal: string, intent: PromptTaskIntent): PromptTaskIntent {
  if (intent.kind === 'EMAIL') {
    const goalEmails = emailsIn(goal);
    const recipients = intent.recipients.split(/[;,\n]+/).map((entry) => entry.trim()).filter(Boolean);
    if (recipients.length === 0) return blocked('No recipient email address was supplied in the instruction.');
    if (recipients.some((recipient) => !goalEmails.has(recipient.toLocaleLowerCase()))) {
      return blocked('The model proposed a recipient that was not present in the instruction.');
    }
    if (!intent.message.trim()) return blocked('The email message is empty. Supply text or ask the local model to generate it.');
    const goalText = normalized(goal);
    const messageWasSupplied = goalText.includes(normalized(intent.message));
    if (!messageWasSupplied && !allowsGeneratedEmailMessage(goal)) {
      return blocked('The model proposed email text that was neither supplied nor requested as generated content.');
    }
    return { ...intent, submit: intent.submit && allowsCommit(goal, 'EMAIL') };
  }

  if (intent.kind === 'FORM') {
    const goalText = normalized(goal);
    for (const entry of intent.fields) {
      const exactValueWasSupplied = entry.value === '' || goalText.includes(normalized(entry.value));
      if (!exactValueWasSupplied && !allowsGeneratedFormValue(goal, entry.field)) {
        return blocked(`The model proposed a value for "${entry.field}" that was not supplied in the instruction.`);
      }
    }
  }

  return intent.kind === 'FORM'
    ? { ...intent, submit: intent.submit && allowsCommit(goal, 'FORM') }
    : intent;
}

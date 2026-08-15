import { describe, expect, it, vi } from 'vitest';

import type { DOMSnapshot } from '../../src/contracts/dom-schema';
import { parsePromptTaskIntent, validatePromptTaskIntent } from '../../src/contracts/task-intent-schema';
import { buildTaskIntentPrompt } from '../../src/model/task-intent-prompt';
import { analyzePromptTask, reconcileTaskIntent } from '../../src/slm/task-intent';
import { guardPromptTaskIntent } from '../../src/slm/task-intent-policy';
import { derivePromptTaskContext } from '../../src/slm/prompt-task-context';

const snapshot: DOMSnapshot = {
  snapshotId: 's-email',
  url: 'https://mail.google.com/mail/u/0/#inbox',
  title: 'Inbox - Gmail',
  elements: [
    { id: 'e1', tag: 'input', name: 'to', ariaLabel: 'To recipients', type: 'text' },
    { id: 'e2', tag: 'input', name: 'subjectbox', ariaLabel: 'Subject', type: 'text' },
    { id: 'e3', tag: 'div', role: 'textbox', ariaLabel: 'Message Body', type: 'contenteditable' },
  ],
};

describe('prompt task context', () => {
  it('validates the fixed structured context contract', () => {
    expect(parsePromptTaskIntent(JSON.stringify({
      kind: 'EMAIL',
      recipients: 'person@example.com',
      subject: 'Release ready',
      message: 'The release is ready.',
      fields: [],
      submit: true,
      reason: 'The user explicitly requested an email send.',
    }))).toMatchObject({
      kind: 'EMAIL',
      recipients: 'person@example.com',
      submit: true,
    });
  });

  it('rejects extra keys so model output cannot smuggle another contract', () => {
    expect(() => validatePromptTaskIntent({
      kind: 'ACTION',
      recipients: '',
      subject: '',
      message: '',
      fields: [],
      submit: false,
      reason: '',
      action: { type: 'CLICK', targetId: 'e1' },
    })).toThrow(/exactly/);
  });

  it('builds an email/form extraction prompt from the user instruction and live DOM', () => {
    const prompt = buildTaskIntentPrompt({
      requestId: 'task-1',
      goal: 'Send a short release email to person@example.com',
      snapshot,
      responseKind: 'task_intent',
    });
    expect(prompt).toContain('EMAIL: the instruction is to compose, draft, or send email.');
    expect(prompt).toContain('Never invent an email address.');
    expect(prompt).toContain('Send a short release email to person@example.com');
    expect(prompt).toContain('To recipients');
    expect(prompt).toContain('Message Body');
  });

  it('blocks a model-invented email recipient', () => {
    const guarded = guardPromptTaskIntent('Send hello to real@example.com', {
      kind: 'EMAIL',
      recipients: 'invented@example.com',
      subject: 'Hello',
      message: 'hello',
      fields: [],
      submit: true,
      reason: 'Email task.',
    });
    expect(guarded.kind).toBe('BLOCKED');
    expect(guarded.reason).toContain('recipient');
  });

  it('allows requested generated email content but preserves the supplied recipient', () => {
    const guarded = guardPromptTaskIntent(
      'Send a short congratulations message to real@example.com',
      {
        kind: 'EMAIL',
        recipients: 'real@example.com',
        subject: 'Congratulations',
        message: 'Congratulations on your achievement!',
        fields: [],
        submit: true,
        reason: 'Generated requested message.',
      },
    );
    expect(guarded.kind).toBe('EMAIL');
  });

  it('removes model-invented submit authorization when the user did not request submission', () => {
    const guarded = guardPromptTaskIntent('Fill age with 44', {
      kind: 'FORM', recipients: '', subject: '', message: '',
      fields: [{ field: 'age', value: '44' }], submit: true, reason: 'Form task.',
    });
    expect(guarded).toMatchObject({ kind: 'FORM', submit: false });
  });

  it('allows synthetic ordinary form values when example data is explicitly requested', () => {
    const guarded = guardPromptTaskIntent('Fill this form with example data', {
      kind: 'FORM',
      recipients: '',
      subject: '',
      message: '',
      fields: [
        { field: 'Name', value: 'Test User' },
        { field: 'Age', value: '22' },
        { field: 'Car model', value: 'TEST-100' },
      ],
      submit: false,
      reason: 'Generated requested example data.',
    });
    expect(guarded.kind).toBe('FORM');
  });

  it('still blocks generated passwords even when example data is requested', () => {
    const guarded = guardPromptTaskIntent('Fill this form with example data', {
      kind: 'FORM',
      recipients: '',
      subject: '',
      message: '',
      fields: [{ field: 'Password', value: 'Example123!' }],
      submit: false,
      reason: 'Generated requested example data.',
    });
    expect(guarded.kind).toBe('BLOCKED');
    expect(guarded.reason).toContain('Password');
  });

  it('blocks invented personal form values that were not in the instruction', () => {
    const guarded = guardPromptTaskIntent('Fill the form with age 22', {
      kind: 'FORM',
      recipients: '',
      subject: '',
      message: '',
      fields: [
        { field: 'Age', value: '22' },
        { field: 'Name', value: 'Invented Person' },
      ],
      submit: false,
      reason: 'Mapped form fields.',
    });
    expect(guarded.kind).toBe('BLOCKED');
    expect(guarded.reason).toContain('Name');
  });

  it('derives safe example form context without invoking structured model inference', () => {
    const formSnapshot: DOMSnapshot = {
      snapshotId: 'form-snapshot',
      url: 'https://example.test/form',
      title: 'Test form',
      elements: [
        { id: 'e1', tag: 'input', label: 'your name', type: 'text' },
        { id: 'e2', tag: 'input', label: 'age', type: 'number' },
        { id: 'e3', tag: 'input', label: 'password', type: 'password' },
        { id: 'e4', tag: 'input', label: 'your car model number', type: 'text' },
        { id: 'e5', tag: 'div', role: 'radio', type: 'radio', groupLabel: 'select option', ariaLabel: 'Option 1' },
      ],
    };
    const intent = derivePromptTaskContext(
      'Fill this form using example data, select Option 1, and do not submit it.',
      formSnapshot,
    );
    expect(intent.kind).toBe('FORM');
    expect(intent.submit).toBe(false);
    expect(intent.fields).toEqual([
      { field: 'your name', value: 'Test User' },
      { field: 'age', value: '22' },
      { field: 'your car model number', value: 'TEST-100' },
      { field: 'select option', value: 'Option 1' },
    ]);
    expect(intent.fields.some((field) => /password/i.test(field.field))).toBe(false);
  });

  it('connects DOM extraction and deterministic prompt context construction', async () => {
    const formSnapshot: DOMSnapshot = {
      snapshotId: 's-form-email',
      url: 'https://example.test/form',
      title: 'Contact form',
      elements: [{ id: 'e1', tag: 'input', label: 'Email', name: 'email', type: 'email' }],
    };
    const extractDOMSnapshot = vi.fn(async () => formSnapshot);
    const inferTaskIntent = vi.fn(async () => ({
      kind: 'FORM' as const,
      recipients: '',
      subject: '',
      message: '',
      fields: [{ field: 'Email', value: 'person@example.com' }],
      submit: false,
      reason: 'Mapped the requested value to the live Email field.',
    }));
    const analysis = await analyzePromptTask(
      'Fill email with person@example.com',
      { extractDOMSnapshot },
      { inferTaskIntent },
    );

    expect(extractDOMSnapshot).toHaveBeenCalledTimes(1);
    expect(inferTaskIntent).toHaveBeenCalledTimes(1);
    expect(analysis.request).toMatchObject({
      goal: 'Fill email with person@example.com',
      snapshot: formSnapshot,
      responseKind: 'task_intent',
      prompt: expect.stringContaining('Current semantic DOM:'),
    });
    expect(analysis.source).toBe('slm');
    expect(analysis.intent.fields).toEqual([{ field: 'Email', value: 'person@example.com' }]);
  });
});

describe('SLM-first DOM-grounded refinement', () => {
  const ageSnapshot: DOMSnapshot = {
    snapshotId: 's-age',
    url: 'https://example.test/form',
    title: 'Age form',
    elements: [{ id: 'e1', tag: 'input', label: 'age', type: 'number' }],
  };

  it('repairs a small-model instruction-fragment value before execution', () => {
    const refined = reconcileTaskIntent('fill out the age field with age 44', ageSnapshot, {
      kind: 'FORM',
      recipients: '',
      subject: '',
      message: '',
      fields: [{ field: 'age', value: 'field with age 44' }],
      submit: false,
      reason: 'Form task.',
    });

    expect(refined.fields).toEqual([{ field: 'age', value: '44' }]);
  });

  it('sends the DOM-grounded refinement prompt to the SLM before using its result', async () => {
    const inferTaskIntent = vi.fn(async (request) => {
      expect(request.prompt).toContain('fill out the age field with age 44');
      expect(request.prompt).toContain('[e1]');
      expect(request.prompt).toContain('label=age');
      return {
        kind: 'FORM' as const, recipients: '', subject: '', message: '',
        fields: [{ field: 'age', value: '44' }], submit: false, reason: 'Mapped age.',
      };
    });
    const analysis = await analyzePromptTask(
      'fill out the age field with age 44',
      { extractDOMSnapshot: vi.fn(async () => ageSnapshot) },
      { inferTaskIntent },
    );

    expect(inferTaskIntent).toHaveBeenCalledOnce();
    expect(analysis.source).toBe('slm');
    expect(analysis.intent.fields).toEqual([{ field: 'age', value: '44' }]);
    expect(analysis.prompt).toContain('Prompt sent to the local SLM:');
  });

  it('uses an explicit safe fallback only when SLM inference fails', async () => {
    const analysis = await analyzePromptTask(
      'fill out the age field with age 44',
      { extractDOMSnapshot: vi.fn(async () => ageSnapshot) },
      { inferTaskIntent: vi.fn(async () => { throw new Error('WebGPU unavailable'); }) },
    );

    expect(analysis.source).toBe('deterministic-fallback');
    expect(analysis.intent.fields).toEqual([{ field: 'age', value: '44' }]);
    expect(analysis.prompt).toContain('SLM failure: WebGPU unavailable');
  });
});

describe('deterministic prompt coverage', () => {
  it('extracts consecutive exact values and removes trailing submit instructions', () => {
    const formSnapshot: DOMSnapshot = {
      snapshotId: 's-exact',
      url: 'https://example.test/form',
      title: 'Vehicle form',
      elements: [
        { id: 'e1', tag: 'input', label: 'name', type: 'text' },
        { id: 'e2', tag: 'input', label: 'age', type: 'number' },
        { id: 'e3', tag: 'input', label: 'registration number', type: 'text' },
      ],
    };
    const intent = derivePromptTaskContext(
      'Fill the form with name Bipin Paudel age 22 and registration number 344fkdsf, then do not submit it.',
      formSnapshot,
    );
    expect(intent).toMatchObject({ kind: 'FORM', submit: false });
    expect(intent.fields).toEqual([
      { field: 'name', value: 'Bipin Paudel' },
      { field: 'age', value: '22' },
      { field: 'registration number', value: '344fkdsf' },
    ]);
  });

  it('supports contenteditable form fields and bounded synthetic numbers', () => {
    const formSnapshot: DOMSnapshot = {
      snapshotId: 's-rich',
      url: 'https://example.test/form',
      title: 'Rich form',
      elements: [
        { id: 'e1', tag: 'div', role: 'textbox', type: 'contenteditable', ariaLabel: 'Notes' },
        { id: 'e2', tag: 'input', label: 'Quantity', type: 'number', min: '5', max: '10' },
      ],
    };
    const intent = derivePromptTaskContext('Fill this form with sample data and do not submit.', formSnapshot);
    expect(intent.fields).toEqual([
      { field: 'Notes', value: 'Sample information for testing.' },
      { field: 'Quantity', value: '5' },
    ]);
  });

  it('handles explicit checkbox true and false instructions without accepting terms implicitly', () => {
    const formSnapshot: DOMSnapshot = {
      snapshotId: 's-check',
      url: 'https://example.test/form',
      title: 'Checkbox form',
      elements: [
        { id: 'e1', tag: 'input', role: 'checkbox', type: 'checkbox', label: 'Newsletter' },
        { id: 'e2', tag: 'input', role: 'checkbox', type: 'checkbox', label: 'Accept terms' },
      ],
    };
    expect(derivePromptTaskContext(
      'Fill the form, check Newsletter, and leave Accept terms unchecked.',
      formSnapshot,
    ).fields).toEqual([
      { field: 'Newsletter', value: 'true' },
      { field: 'Accept terms', value: 'false' },
    ]);
    expect(derivePromptTaskContext('Fill this form with example data.', formSnapshot).fields).toEqual([]);
  });
});

describe('deterministic email coverage', () => {
  it('extracts recipient, subject, and body aliases and authorizes explicit send', () => {
    const intent = derivePromptTaskContext(
      'Send an email to person@example.com with subject "Project update" and body "The release is ready."',
      snapshot,
    );
    expect(intent).toMatchObject({
      kind: 'EMAIL',
      recipients: 'person@example.com',
      subject: 'Project update',
      message: 'The release is ready.',
      submit: true,
    });
  });

  it('understands natural telling language and preserves draft-only instructions', () => {
    const intent = derivePromptTaskContext(
      'Compose an email to person@example.com telling him the project is ready, but do not send it.',
      snapshot,
    );
    expect(intent).toMatchObject({
      kind: 'EMAIL',
      recipients: 'person@example.com',
      submit: false,
    });
    expect(intent.message).toContain('the project is ready');
  });

  it('builds a neutral formal absence note without inventing a reason', () => {
    const intent = derivePromptTaskContext(
      'Send a formal email to advisor@example.com about not being able to attend college tomorrow.',
      snapshot,
    );
    expect(intent).toMatchObject({
      kind: 'EMAIL',
      recipients: 'advisor@example.com',
      submit: true,
    });
    expect(intent.subject).toContain('Absence');
    expect(intent.message).toContain('unable to attend college tomorrow');
  });

  it('blocks an email task that has no recipient instead of asking the action model to invent one', () => {
    const intent = derivePromptTaskContext('Send an email saying the project is ready.', snapshot);
    expect(intent.kind).toBe('BLOCKED');
    expect(intent.reason).toContain('recipient');
  });
});

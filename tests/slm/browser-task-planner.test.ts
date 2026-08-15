import { describe, expect, it, vi } from 'vitest';

import type { BrowserTaskPlan, GeneratedFieldContent } from '../../src/contracts/browser-task-plan-schema';
import type { DOMSnapshot } from '../../src/contracts/dom-schema';
import { detectPageCapabilities } from '../../src/contracts/page-capability-schema';
import {
  analyzeBrowserTask,
  deterministicRecoveryIsExecutable,
  createDeterministicFallbackPlan,
  generateTaskFieldContent,
  validateTaskPlanCompatibility,
  type GeneratedContentEvent,
  type BrowserTaskModel,
} from '../../src/slm/browser-task-planner';

const contactSnapshot: DOMSnapshot = {
  snapshotId: 'contact-1',
  url: 'https://portfolio.example/#contact',
  title: 'Senior Developer Contact',
  elements: [
    { id: 'e1', tag: 'input', role: 'textbox', label: 'Name', type: 'text', required: true },
    { id: 'e2', tag: 'input', role: 'textbox', label: 'Email', type: 'email', required: true },
    { id: 'e3', tag: 'textarea', role: 'textbox', label: 'Message', required: true },
    { id: 'e4', tag: 'button', role: 'button', text: 'Send Message' },
  ],
};

const mailSnapshot: DOMSnapshot = {
  snapshotId: 'mail-1',
  url: 'https://mail.google.com/mail/u/0/#compose',
  title: 'Compose - Gmail',
  elements: [],
};

function model(plans: BrowserTaskPlan[], contents: GeneratedFieldContent[] = []): BrowserTaskModel {
  return {
    inferTaskPlan: vi.fn(async () => {
      const next = plans.shift();
      if (!next) throw new Error('No task plan response configured');
      return next;
    }),
    generateFieldContent: vi.fn(async () => {
      const next = contents.shift();
      if (!next) throw new Error('No generated content response configured');
      return next;
    }),
  };
}

describe('page capability detection', () => {
  it('classifies Name/Email/Message/Send Message as a contact form', () => {
    expect(detectPageCapabilities(contactSnapshot)).toMatchObject({
      mode: 'CONTACT_FORM',
      supportsExplicitRecipient: false,
      supportsSubject: false,
      supportsMessage: true,
    });
  });

  it('recognizes Gmail as the mail-composer environment before the dialog opens', () => {
    expect(detectPageCapabilities({
      snapshotId: 'gmail', url: 'https://mail.google.com/mail/u/0/#inbox', title: 'Inbox - Gmail', elements: [],
    })).toMatchObject({ mode: 'MAIL_COMPOSER', supportsExplicitRecipient: true, supportsSubject: true, supportsMessage: true });
  });
});

describe('DOM-grounded SLM planning', () => {
  const goal = 'Write a professional invitation in the Message field for an Open Source Club Nepal cybersecurity ceremony and send it to recipient@example.com now.';

  it('rejects and repairs a schema-valid empty plan when the prompt requests Message work', async () => {
    const screenshotGoal = 'Write a complete professional workshop request message in the Message field. Do not submit the form.';
    const emptyPlan: BrowserTaskPlan = {
      pageMode: 'CONTACT_FORM', steps: [], commit: 'NONE', unresolved: [], reason: 'Submitted form',
    };
    const repairedPlan: BrowserTaskPlan = {
      pageMode: 'CONTACT_FORM',
      steps: [{ operation: 'GENERATE_AND_TYPE', targetField: 'Message', instruction: 'Write a complete professional workshop request message.' }],
      commit: 'NONE', unresolved: [], reason: 'Generate and fill the requested Message without submitting.',
    };
    const fake = model([emptyPlan, repairedPlan]);

    const firstValidation = validateTaskPlanCompatibility(
      screenshotGoal, contactSnapshot, detectPageCapabilities(contactSnapshot), emptyPlan,
    );
    expect(firstValidation.valid).toBe(false);
    expect(firstValidation.errors).toContain('The plan omitted requested generated-content work for visible field "Message".');
    expect(firstValidation.errors).toContain('The plan reason claims that browser work already completed before execution.');

    const analysis = await analyzeBrowserTask(screenshotGoal, contactSnapshot, fake);
    expect(analysis.source).toBe('slm-repair');
    expect(analysis.plan.steps).toEqual(repairedPlan.steps);
    expect(analysis.plan.commit).toBe('NONE');
    expect(fake.inferTaskPlan).toHaveBeenCalledTimes(2);
    expect((fake.inferTaskPlan as ReturnType<typeof vi.fn>).mock.calls[1]?.[0].prompt).toContain('Do not return an empty steps array');
  });

  it('emits planning, repair, and recovery lifecycle events without plan content', async () => {
    const screenshotGoal = 'Write a complete professional workshop request message in the Message field. Do not submit the form.';
    const emptyPlan: BrowserTaskPlan = {
      pageMode: 'CONTACT_FORM', steps: [], commit: 'NONE', unresolved: [], reason: 'No work.',
    };
    const fake = model([emptyPlan, emptyPlan]);
    const events: unknown[] = [];

    await analyzeBrowserTask(screenshotGoal, contactSnapshot, fake, { onEvent: (event) => events.push(event) });

    expect(events.map((event) => (event as { stage: string }).stage)).toEqual([
      'INITIAL_PLAN_REQUESTED', 'INITIAL_PLAN_RECEIVED',
      'REPAIR_PLAN_REQUESTED', 'REPAIR_PLAN_RECEIVED',
      'RECOVERY_PLAN_CREATED', 'RECOVERY_PLAN_VALIDATED',
    ]);
    expect(JSON.stringify(events)).not.toContain(screenshotGoal);
    expect(JSON.stringify(events)).not.toContain('instruction');
  });

  it('recovers requested Message work when both SLM plans remain empty', async () => {
    const screenshotGoal = 'Write a complete professional workshop request message in the Message field. Do not submit the form.';
    const emptyPlan: BrowserTaskPlan = {
      pageMode: 'CONTACT_FORM', steps: [], commit: 'NONE', unresolved: [], reason: 'No work.',
    };
    const fake = model([emptyPlan, emptyPlan]);

    const analysis = await analyzeBrowserTask(screenshotGoal, contactSnapshot, fake);
    expect(analysis.source).toBe('deterministic-fallback');
    expect(analysis.plan.steps).toEqual([
      { operation: 'GENERATE_AND_TYPE', targetField: 'Message', instruction: screenshotGoal },
    ]);
    expect(analysis.plan.commit).toBe('NONE');
    expect(deterministicRecoveryIsExecutable(analysis)).toBe(true);
    expect(analysis.attempts).toEqual([
      expect.objectContaining({ attempt: 'initial-slm', outcome: 'rejected', stepCount: 0 }),
      expect.objectContaining({ attempt: 'slm-repair', outcome: 'rejected', stepCount: 0 }),
      expect.objectContaining({ attempt: 'deterministic-recovery', outcome: 'accepted', stepCount: 1 }),
    ]);
  });

  it('recovers contact-style message work even without explicit write verbs', async () => {
    const goalText = 'Send a note about the workshop invitation through the Message field. Do not submit the form.';
    const emptyPlan: BrowserTaskPlan = {
      pageMode: 'CONTACT_FORM', steps: [], commit: 'NONE', unresolved: [], reason: 'No work.',
    };
    const fake = model([emptyPlan, emptyPlan]);

    const analysis = await analyzeBrowserTask(goalText, contactSnapshot, fake);
    expect(analysis.source).toBe('deterministic-fallback');
    expect(analysis.plan.steps).toEqual([
      { operation: 'GENERATE_AND_TYPE', targetField: 'Message', instruction: goalText },
    ]);
    expect(deterministicRecoveryIsExecutable(analysis)).toBe(true);
  });

  it('salvages safe steps from an otherwise incompatible SLM plan that mentions Password', async () => {
    const goalText = 'Fill out the contact form.';
    const incompatiblePlan: BrowserTaskPlan = {
      pageMode: 'CONTACT_FORM',
      steps: [
        { operation: 'TYPE_EXACT', targetField: 'Name', value: 'Ada Lovelace' },
        { operation: 'TYPE_EXACT', targetField: 'Password', value: 'secret123' },
        { operation: 'GENERATE_AND_TYPE', targetField: 'Message', instruction: 'Write a brief introduction.' },
      ],
      commit: 'SUBMIT',
      unresolved: [],
      reason: 'Submitted form.',
    };
    const fake = model([incompatiblePlan, incompatiblePlan]);

    const analysis = await analyzeBrowserTask(goalText, contactSnapshot, fake);
    expect(analysis.source).toBe('deterministic-fallback');
    expect(analysis.plan.steps.map((step) => step.targetField)).toEqual(['Message', 'Name']);
    expect(analysis.plan.steps.some((step) => step.targetField === 'Password')).toBe(false);
    expect(deterministicRecoveryIsExecutable(analysis)).toBe(true);
  });

  it('marks empty deterministic form recovery as non-executable', async () => {
    const emptySnapshot: DOMSnapshot = {
      snapshotId: 'empty', url: 'https://example.test/form', title: 'Form',
      elements: [
        { id: 'e1', tag: 'input', role: 'textbox', type: 'text', label: 'Name' },
        { id: 'e2', tag: 'button', role: 'button', text: 'Submit' },
      ],
    };
    const empty: BrowserTaskPlan = { pageMode: 'CONTACT_FORM', steps: [], commit: 'NONE', unresolved: [], reason: 'No work.' };
    const fake = model([empty, empty]);
    const analysis = await analyzeBrowserTask('Fill the missing Message field.', emptySnapshot, fake);
    expect(analysis.source).toBe('deterministic-fallback');
    expect(analysis.attempts.at(-1)).toMatchObject({ attempt: 'deterministic-recovery' });
  });

  it('repairs an EMAIL classification into a contact-form generated-message plan', async () => {
    const first: BrowserTaskPlan = { pageMode: 'MAIL_COMPOSER', steps: [], commit: 'SEND', unresolved: [], reason: 'Email task.' };
    const repaired: BrowserTaskPlan = {
      pageMode: 'CONTACT_FORM',
      steps: [{ operation: 'GENERATE_AND_TYPE', targetField: 'Message', instruction: 'Write the requested professional invitation.' }],
      commit: 'SUBMIT', unresolved: [], reason: 'Fill the contact message and submit the form.',
    };
    const fake = model([first, repaired]);
    const analysis = await analyzeBrowserTask(goal, contactSnapshot, fake);

    expect(analysis.source).toBe('slm-repair');
    expect(analysis.plan).toMatchObject({ pageMode: 'CONTACT_FORM', commit: 'SUBMIT' });
    expect(analysis.plan.steps).toEqual([{ operation: 'GENERATE_AND_TYPE', targetField: 'Message', instruction: 'Write the requested professional invitation.' }]);
    expect(fake.inferTaskPlan).toHaveBeenCalledTimes(2);
  });

  it('bypasses model planning for deterministic mail composer tasks', async () => {
    const fake: BrowserTaskModel = {
      inferTaskPlan: vi.fn(async () => {
        throw new Error('model should not be called for deterministic mail planning');
      }),
      generateFieldContent: vi.fn(async () => ({ text: 'unused' })),
    };

    const analysis = await analyzeBrowserTask(
      'Send a formal email to advisor@example.com about not being able to attend college tomorrow.',
      mailSnapshot,
      fake,
    );

    expect(analysis.source).toBe('deterministic-fallback');
    expect(analysis.plan).toMatchObject({
      pageMode: 'MAIL_COMPOSER',
      commit: 'SEND',
      steps: [
        { operation: 'TYPE_EXACT', targetField: 'To recipients', value: 'advisor@example.com' },
        { operation: 'TYPE_EXACT', targetField: 'Subject', value: 'Absence for tomorrow' },
        { operation: 'TYPE_EXACT', targetField: 'Message Body', value: expect.stringContaining('unable to attend college tomorrow') },
      ],
    });
    expect(fake.inferTaskPlan).not.toHaveBeenCalled();
  });

  it('never maps a recipient address into the contact form sender Email field', () => {
    const compatibility = validateTaskPlanCompatibility(goal, contactSnapshot, detectPageCapabilities(contactSnapshot), {
      pageMode: 'CONTACT_FORM',
      steps: [
        { operation: 'TYPE_EXACT', targetField: 'Email', value: 'recipient@example.com' },
        { operation: 'GENERATE_AND_TYPE', targetField: 'Message', instruction: 'Write an invitation.' },
      ],
      commit: 'SUBMIT', unresolved: [], reason: 'Contact form.',
    });
    expect(compatibility.valid).toBe(false);
    expect(compatibility.errors.join(' ')).toContain('recipient address');
    expect(compatibility.plan.steps.map((step) => step.targetField)).toEqual(['Message']);
  });

  it('creates a safe generated-message fallback without filling Email', () => {
    const fallback = createDeterministicFallbackPlan(goal, contactSnapshot);
    expect(fallback).toMatchObject({ pageMode: 'CONTACT_FORM', commit: 'SUBMIT' });
    expect(fallback.steps).toEqual([
      { operation: 'GENERATE_AND_TYPE', targetField: 'Message', instruction: goal },
    ]);
  });

  it('accepts exact semantic ids when the model references a visible field', () => {
    const compatibility = validateTaskPlanCompatibility(
      'Write a complete professional workshop request message in the Message field.',
      contactSnapshot,
      detectPageCapabilities(contactSnapshot),
      {
        pageMode: 'CONTACT_FORM',
        steps: [{ operation: 'GENERATE_AND_TYPE', targetField: 'e3', instruction: 'Write a complete professional workshop request message.' }],
        commit: 'NONE',
        unresolved: [],
        reason: 'Generate the message.',
      },
    );

    expect(compatibility.valid).toBe(true);
    expect(compatibility.plan.steps).toEqual([
      { operation: 'GENERATE_AND_TYPE', targetField: 'Message', instruction: 'Write a complete professional workshop request message.' },
    ]);
  });

  it('fills Email only when the user explicitly names the Email field', () => {
    const explicit = createDeterministicFallbackPlan(
      'Put sender@example.com in the Email field and do not submit.',
      contactSnapshot,
    );
    expect(explicit.steps).toContainEqual({ operation: 'TYPE_EXACT', targetField: 'Email', value: 'sender@example.com' });
  });
});

describe('generated field content', () => {
  it('uses deterministic email drafting instead of invoking the model for mail tasks', async () => {
    const fake = model([]);
    const text = await generateTaskFieldContent(
      'Send a formal email to advisor@example.com about not being able to attend college tomorrow.',
      contactSnapshot,
      {
        operation: 'GENERATE_AND_TYPE',
        targetField: 'Message',
        instruction: 'Write the email body.',
      },
      fake,
    );

    expect(text).toContain('unable to attend college tomorrow');
    expect(text).toContain('Please excuse my absence');
    expect(fake.generateFieldContent).not.toHaveBeenCalled();
  });

  it('repairs prompt residue before returning final text', async () => {
    const fake = model([], [
      { text: 'GENERATE_AND_TYPE targetField Message fill this field' },
      { text: 'You are warmly invited to the Open Source Club Nepal cybersecurity ceremony. We would be honored by your presence.' },
    ]);
    const text = await generateTaskFieldContent(
      'Write an invitation in Message',
      contactSnapshot,
      { operation: 'GENERATE_AND_TYPE', targetField: 'Message', instruction: 'Write a professional cybersecurity ceremony invitation.' },
      fake,
    );
    expect(text).toContain('warmly invited');
    expect(fake.generateFieldContent).toHaveBeenCalledTimes(2);
  });

  it('repairs echoed instructions into a formal standalone excuse', async () => {
    const instruction = 'Not going to college tomorrow, make it formal with a fake reason.';
    const fake = model([], [
      { text: instruction },
      { text: 'Hello,\n\nI will not be able to attend college tomorrow due to an unexpected family commitment. Please accept my apologies for the inconvenience, and thank you for your understanding.\n\nRegards' },
    ]);

    const text = await generateTaskFieldContent(
      'Write a formal absence note for college tomorrow.',
      contactSnapshot,
      { operation: 'GENERATE_AND_TYPE', targetField: 'Message', instruction },
      fake,
    );

    expect(text).toContain('will not be able to attend college tomorrow');
    expect(text).toContain('unexpected family commitment');
    expect(fake.generateFieldContent).toHaveBeenCalledTimes(2);
    expect((fake.generateFieldContent as ReturnType<typeof vi.fn>).mock.calls[1]?.[0].prompt).toContain('Rewrite the writing task into the final field text');
  });

  it('repairs an incomplete placeholder greeting before filling a message field', async () => {
    const fake = model([], [
      { text: 'Hi [Name],' },
      { text: 'Hello, I am reaching out to request your participation in a workshop for senior web developers. The session will focus on practical engineering experience, and we would value your contribution and guidance.' },
    ]);
    const text = await generateTaskFieldContent(
      'Write a workshop request message for the senior web developer in the Message field.',
      contactSnapshot,
      { operation: 'GENERATE_AND_TYPE', targetField: 'Message', instruction: 'Write a complete professional workshop request message.' },
      fake,
    );

    expect(text).toContain('request your participation');
    expect(text).not.toContain('[Name]');
    expect(fake.generateFieldContent).toHaveBeenCalledTimes(2);
    expect((fake.generateFieldContent as ReturnType<typeof vi.fn>).mock.calls[1]?.[0].prompt).toContain('unresolved placeholder');
  });

  it('turns a too-short draft into a concrete repair request for complete prose', async () => {
    const fake = model([], [
      { text: 'Hello, I wanted to follow up.' },
      { text: 'Hello, I am following up to request your participation in our workshop for senior web developers. Your experience would be valuable, and we would appreciate your support and guidance.' },
    ]);
    const events: GeneratedContentEvent[] = [];
    const text = await generateTaskFieldContent(
      'Write a workshop request message for the senior web developer in the Message field.',
      contactSnapshot,
      { operation: 'GENERATE_AND_TYPE', targetField: 'Message', instruction: 'Write a complete professional workshop request message.' },
      fake,
      { onEvent: (event) => events.push(event) },
    );

    expect(text).toContain('request your participation');
    expect(fake.generateFieldContent).toHaveBeenCalledTimes(2);
    expect((fake.generateFieldContent as ReturnType<typeof vi.fn>).mock.calls[0]?.[0].prompt).toContain('Prefer at least two full sentences');
    expect((fake.generateFieldContent as ReturnType<typeof vi.fn>).mock.calls[1]?.[0].prompt).toContain('at least two full sentences');
    expect(events[0]).toMatchObject({
      stage: 'GENERATION_REQUESTED',
      targetField: 'Message',
      promptPreview: expect.stringContaining('Target field: Message'),
    });
    expect(events[1]).toMatchObject({
      stage: 'GENERATION_RECEIVED',
      targetField: 'Message',
      outputPreview: expect.stringContaining('Hello, I wanted to follow up.'),
    });
    expect(events[3]).toMatchObject({
      stage: 'REPAIR_REQUESTED',
      targetField: 'Message',
      promptPreview: expect.stringContaining('Repair requirement:'),
    });
  });

  it('fails without returning malformed content after one repair', async () => {
    const fake = model([], [{ text: '{"targetField":"Message"}' }, { text: 'fill this field now' }]);
    await expect(generateTaskFieldContent(
      'Write an invitation', contactSnapshot,
      { operation: 'GENERATE_AND_TYPE', targetField: 'Message', instruction: 'Write an invitation.' }, fake,
    )).rejects.toThrow('failed validation after repair');
  });
});

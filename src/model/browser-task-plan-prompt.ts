import type { InferenceRequestInput } from '../contracts/message-schema';
import type { PageCapabilities } from '../contracts/page-capability-schema';

export function formatPageCapabilities(capabilities: PageCapabilities): string {
  const fields = capabilities.editableFields.length
    ? capabilities.editableFields.map((field) => `- ${field.label} (id=${field.id}, type=${field.type}${field.required ? ', required' : ''})`).join('\n')
    : '- none';
  const commits = capabilities.commitControls.length
    ? capabilities.commitControls.map((control) => `- ${control.text} (id=${control.id})`).join('\n')
    : '- none';
  return [
    `Detected page mode: ${capabilities.mode}`,
    `Supports recipient field: ${capabilities.supportsExplicitRecipient}`,
    `Supports subject field: ${capabilities.supportsSubject}`,
    `Supports message field: ${capabilities.supportsMessage}`,
    'Editable fields:', fields,
    'Commit controls:', commits,
  ].join('\n');
}

export function buildBrowserTaskPlanPrompt(request: InferenceRequestInput, capabilities: PageCapabilities, repair?: string): string {
  return [
    'You are the planning layer of a local browser agent.',
    'Return exactly one JSON object with keys: pageMode, steps, commit, unresolved, reason.',
    'Use only the detected page mode and visible editable fields below.',
    '',
    'Step formats:',
    '- {"operation":"TYPE_EXACT","targetField":"visible label","value":"exact user value"}',
    '- {"operation":"GENERATE_AND_TYPE","targetField":"visible label","instruction":"what text to generate"}',
    '- {"operation":"SELECT","targetField":"visible label","value":"visible option"}',
    '- {"operation":"SET_CHECKED","targetField":"visible label","checked":true}',
    '',
    'Planning rules:',
    '- pageMode must exactly equal the detected page mode.',
    '- Words such as email, mail, message, recipient, or send in the instruction do not change the detected page mode.',
    '- MAIL_COMPOSER is valid only when the detected mode is MAIL_COMPOSER.',
    '- On CONTACT_FORM, Email means sender/reply-to. A recipient address is not a value for that field unless the instruction explicitly says to put it in the Email field.',
    '- Use TYPE_EXACT only when the final value itself is supplied by the user.',
    '- Use GENERATE_AND_TYPE when the user asks to write, create, draft, make, improve, or generate text for a field.',
    '- For GENERATE_AND_TYPE, instruction contains the writing request, not the final generated text.',
    '- targetField must be one exact visible field label or the exact id shown in the capability list. Prefer the visible label when available. Never invent a field.',
    '- Include every requested operation that can be performed on a visible field.',
    '- Never return steps=[] when the instruction asks to fill, type, select, check, write, create, draft, improve, or generate content for a visible field.',
    '- Missing unrelated fields belong in unresolved and must not remove valid requested steps.',
    '- reason describes what the plan will do. Never claim the form was submitted, sent, filled, or completed before execution.',
    '- commit=SEND only for MAIL_COMPOSER and only on explicit send/deliver intent.',
    '- commit=SUBMIT only for CONTACT_FORM or GENERAL_FORM and only on explicit submit/send/save/register/confirm intent.',
    '- Otherwise commit=NONE.',
    '- Never plan passwords, OTPs, payments, secrets, tokens, file uploads, or credentials.',
    '',
    formatPageCapabilities(capabilities),
    '',
    `User instruction: ${request.goal.trim()}`,
    repair ? `\nRepair requirements:\n${repair}` : '',
  ].filter(Boolean).join('\n');
}

export function buildGeneratedFieldContentPrompt(input: {
  targetField: string;
  instruction: string;
  pageTitle: string;
  styleHint?: string;
  repair?: string;
}): string {
  return [
    'Generate the final text to place in one browser form field.',
    'Return exactly one JSON object: {"text":"finished content"}.',
    'Do not return planning text, field instructions, markdown, JSON inside text, or commentary.',
    'Rewrite the writing task into the final field text. Do not echo, paraphrase, or quote the instruction sentence.',
    'Do not invent credentials, payment details, government identifiers, secrets, or personal contact details.',
    'Produce complete, ready-to-use text rather than a greeting, outline, fragment, or draft starter.',
    'Never use unresolved placeholders such as [Name], {recipient}, <company>, or TBD.',
    'When a person name is unknown, use a neutral greeting such as Hello or Greetings, or omit the greeting.',
    'For a request, invitation, proposal, workshop message, letter, or email body, include the purpose and a clear complete request in the final text.',
    'Default tone: professional, respectful, concise, and informative.',
    input.styleHint ? `Style guidance: ${input.styleHint}` : '',
    `Page or audience context: ${input.pageTitle}`,
    `Target field: ${input.targetField}`,
    `Writing task: ${input.instruction}`,
    input.repair ? `Repair requirement: ${input.repair}` : '',
  ].filter(Boolean).join('\n');
}

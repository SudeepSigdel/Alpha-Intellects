import { describe, expect, it } from 'vitest';

import {
  combineTranscript,
  createTranscriptInsertionSession,
  renderTranscriptInsertion,
} from '../../src/sidepanel/voice/transcript';

describe('voice transcript insertion', () => {
  it('inserts into an empty task', () => {
    const session = createTranscriptInsertionSession({ value: '', start: 0, end: 0 });
    expect(renderTranscriptInsertion(session, 'Send the update')).toEqual({
      value: 'Send the update',
      caret: 15,
      insertedText: 'Send the update',
    });
  });

  it('inserts at the caret and preserves surrounding text', () => {
    const session = createTranscriptInsertionSession({ value: 'Send tomorrow', start: 4, end: 4 });
    expect(renderTranscriptInsertion(session, 'the report')).toEqual({
      value: 'Send the report tomorrow',
      caret: 15,
      insertedText: ' the report',
    });
  });

  it('replaces selected text', () => {
    const session = createTranscriptInsertionSession({ value: 'Email Alice today', start: 6, end: 11 });
    const rendered = renderTranscriptInsertion(session, 'Bob');
    expect(rendered.value).toBe('Email Bob today');
    expect(rendered.caret).toBe(9);
  });

  it('does not add a space before punctuation', () => {
    const session = createTranscriptInsertionSession({ value: 'Send now', start: 8, end: 8 });
    expect(renderTranscriptInsertion(session, '.').value).toBe('Send now.');
  });

  it('replaces interim text instead of duplicating it', () => {
    const session = createTranscriptInsertionSession({ value: 'Task: ', start: 6, end: 6 });
    expect(renderTranscriptInsertion(session, '', 'send').value).toBe('Task: send');
    expect(renderTranscriptInsertion(session, '', 'send the report').value).toBe('Task: send the report');
    expect(renderTranscriptInsertion(session, 'send the report', 'tomorrow').value).toBe('Task: send the report tomorrow');
  });

  it('restores the original text when no transcript exists', () => {
    const session = createTranscriptInsertionSession({ value: 'Keep this', start: 2, end: 5 });
    expect(renderTranscriptInsertion(session, '', '')).toEqual({
      value: 'Keep this',
      caret: 2,
      insertedText: '',
    });
  });

  it('normalizes only the boundary between final and interim text', () => {
    expect(combineTranscript('Send the report ', ' tomorrow')).toBe('Send the report tomorrow');
    expect(combineTranscript('Send the report', 'tomorrow')).toBe('Send the report tomorrow');
  });
});

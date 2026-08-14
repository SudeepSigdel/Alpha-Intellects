import { describe, expect, it } from 'vitest';
import {
  createActionProposal,
  parseModelAction,
  validateModelAction,
} from '../../src/model/action-contract';

describe('model action contract', () => {
  it('accepts every ModelAction type', () => {
    expect(parseModelAction('{"type":"CLICK","targetId":"e1"}')).toEqual({
      type: 'CLICK',
      targetId: 'e1',
    });

    expect(parseModelAction('{"type":"TYPE","targetId":"e1","value":"Hello"}')).toEqual({
      type: 'TYPE',
      targetId: 'e1',
      value: 'Hello',
    });

    expect(parseModelAction('{"type":"SELECT","targetId":"e1","value":"Nepal"}')).toEqual({
      type: 'SELECT',
      targetId: 'e1',
      value: 'Nepal',
    });

    expect(parseModelAction('{"type":"SCROLL","value":"500"}')).toEqual({
      type: 'SCROLL',
      value: '500',
    });

    expect(parseModelAction('{"type":"NAVIGATE","url":"https://example.com/"}')).toEqual({
      type: 'NAVIGATE',
      url: 'https://example.com/',
    });
  });

  it('rejects invalid model actions', () => {
    expect(() => validateModelAction({ type: 'CLICK' })).toThrow();
    expect(() => validateModelAction({ type: 'TYPE', targetId: 'e1' })).toThrow();
    expect(() => validateModelAction({ type: 'SELECT', targetId: 'e1' })).toThrow();
    expect(() => validateModelAction({ type: 'SCROLL' })).toThrow();
    expect(() => validateModelAction({ type: 'NAVIGATE', url: 'ftp://example.com/' })).toThrow();
  });

  it('rejects markdown-wrapped model output', () => {
    expect(() => parseModelAction('```json\n{"type":"CLICK","targetId":"e1"}\n```')).toThrow();
  });

  it('rejects malformed JSON', () => {
    expect(() => parseModelAction('not json')).toThrow();
  });

  it('rejects extra fields', () => {
    expect(() => validateModelAction({
      type: 'TYPE',
      targetId: 'e1',
      value: 'Hello',
      reasoning: 'unexpected',
    })).toThrow();
  });

  it('rejects missing targetId where required', () => {
    expect(() => validateModelAction({ type: 'CLICK' })).toThrow();
    expect(() => validateModelAction({ type: 'TYPE', value: 'Hello' })).toThrow();
    expect(() => validateModelAction({ type: 'SELECT', value: 'Nepal' })).toThrow();
  });

  it('rejects missing value for TYPE and SELECT', () => {
    expect(() => validateModelAction({ type: 'TYPE', targetId: 'e1' })).toThrow();
    expect(() => validateModelAction({ type: 'SELECT', targetId: 'e1' })).toThrow();
  });

  it('requires a URL for NAVIGATE', () => {
    expect(() => validateModelAction({ type: 'NAVIGATE' })).toThrow();
    expect(() => validateModelAction({ type: 'NAVIGATE', url: 'javascript:alert(1)' })).toThrow();
  });

  it('represents SCROLL as a string value', () => {
    expect(parseModelAction('{"type":"SCROLL","value":"250"}')).toEqual({
      type: 'SCROLL',
      value: '250',
    });
  });

  it('adds trusted metadata when creating an ActionProposal', () => {
    const proposal = createActionProposal(
      {
        type: 'TYPE',
        targetId: 'e1',
        value: 'Hello',
      },
      'request-1',
      'snapshot-1',
    );

    expect(proposal).toEqual({
      version: 1,
      requestId: 'request-1',
      snapshotId: 'snapshot-1',
      type: 'TYPE',
      targetId: 'e1',
      value: 'Hello',
    });
  });

  it('does not allow the model to override trusted metadata', () => {
    expect(() => validateModelAction({
      type: 'TYPE',
      targetId: 'e1',
      value: 'Hello',
      version: 99,
      requestId: 'evil',
      snapshotId: 'evil',
    } as unknown as Parameters<typeof validateModelAction>[0])).toThrow();
  });

  it('does not allow arbitrary model fields in the proposal', () => {
    const proposal = createActionProposal(
      {
        type: 'CLICK',
        targetId: 'e1',
      },
      'request-2',
      'snapshot-2',
    );

    expect('reasoning' in proposal).toBe(false);
    expect(Object.keys(proposal).sort()).toEqual([
      'requestId',
      'snapshotId',
      'targetId',
      'type',
      'version',
    ]);
  });
});

import { describe, expect, it } from 'vitest';
import { validateAction } from '../../src/security/action-validator';

const baseMetadata = {
  version: 1,
  requestId: 'request-1',
  snapshotId: 'snapshot-1',
} as const;

describe('validateAction', () => {
  it('accepts a valid CLICK proposal', () => {
    const action = {
      ...baseMetadata,
      type: 'CLICK',
      targetId: 'element-1',
    } as const;

    expect(validateAction(action)).toEqual({
      ok: true,
      action,
    });
  });

  it('accepts a valid TYPE proposal', () => {
    const action = {
      ...baseMetadata,
      type: 'TYPE',
      targetId: 'element-1',
      value: 'Hello',
    } as const;

    expect(validateAction(action)).toEqual({
      ok: true,
      action,
    });
  });

  it('accepts a valid SELECT proposal', () => {
    const action = {
      ...baseMetadata,
      type: 'SELECT',
      targetId: 'element-1',
      value: 'Nepal',
    } as const;

    expect(validateAction(action)).toEqual({
      ok: true,
      action,
    });
  });

  it('accepts a valid SCROLL proposal', () => {
    const action = {
      ...baseMetadata,
      type: 'SCROLL',
      value: '500',
    } as const;

    expect(validateAction(action)).toEqual({
      ok: true,
      action,
    });
  });

  it('accepts a valid NAVIGATE proposal', () => {
    const action = {
      ...baseMetadata,
      type: 'NAVIGATE',
      url: 'https://example.com/',
    } as const;

    expect(validateAction(action)).toEqual({
      ok: true,
      action,
    });
  });

  it('rejects an unknown action', () => {
    expect(
      validateAction({
        ...baseMetadata,
        type: 'UPLOAD',
        targetId: 'element-1',
      }),
    ).toEqual({
      ok: false,
      reasonCode: 'UNKNOWN_ACTION',
    });
  });

  it('rejects a missing targetId', () => {
    expect(
      validateAction({
        ...baseMetadata,
        type: 'CLICK',
      }),
    ).toEqual({
      ok: false,
      reasonCode: 'INVALID_PROPOSAL',
    });
  });

  it('rejects a missing TYPE value', () => {
    expect(
      validateAction({
        ...baseMetadata,
        type: 'TYPE',
        targetId: 'element-1',
      }),
    ).toEqual({
      ok: false,
      reasonCode: 'INVALID_PROPOSAL',
    });
  });

  it('rejects a missing SELECT value', () => {
    expect(
      validateAction({
        ...baseMetadata,
        type: 'SELECT',
        targetId: 'element-1',
      }),
    ).toEqual({
      ok: false,
      reasonCode: 'INVALID_PROPOSAL',
    });
  });

  it('rejects a missing SCROLL value', () => {
    expect(
      validateAction({
        ...baseMetadata,
        type: 'SCROLL',
      }),
    ).toEqual({
      ok: false,
      reasonCode: 'INVALID_PROPOSAL',
    });
  });

  it('rejects a missing NAVIGATE url', () => {
    expect(
      validateAction({
        ...baseMetadata,
        type: 'NAVIGATE',
      }),
    ).toEqual({
      ok: false,
      reasonCode: 'INVALID_PROPOSAL',
    });
  });

  it('rejects extra fields', () => {
    expect(
      validateAction({
        ...baseMetadata,
        type: 'TYPE',
        targetId: 'element-1',
        value: 'Hello',
        reasoning: 'unexpected',
      }),
    ).toEqual({
      ok: false,
      reasonCode: 'INVALID_PROPOSAL',
    });
  });

  it('rejects an oversized TYPE value', () => {
    expect(
      validateAction({
        ...baseMetadata,
        type: 'TYPE',
        targetId: 'element-1',
        value: 'a'.repeat(501),
      }),
    ).toEqual({
      ok: false,
      reasonCode: 'INVALID_PROPOSAL',
    });
  });

  it('rejects a javascript URL', () => {
    expect(
      validateAction({
        ...baseMetadata,
        type: 'NAVIGATE',
        url: 'javascript:alert(1)',
      }),
    ).toEqual({
      ok: false,
      reasonCode: 'UNSAFE_URL',
    });
  });

  it('rejects URL credentials', () => {
    expect(
      validateAction({
        ...baseMetadata,
        type: 'NAVIGATE',
        url: 'https://user:password@example.com/',
      }),
    ).toEqual({
      ok: false,
      reasonCode: 'UNSAFE_URL',
    });
  });
});

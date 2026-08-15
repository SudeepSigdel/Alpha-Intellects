import { describe, expect, it } from 'vitest';
import type { ActionProposal } from '../../src/contracts/action-schema';
import type { CapabilityPolicy } from '../../src/contracts/capability-schema';
import { authorizeAction } from '../../src/security/capability-gate';
import { MVP_POLICY } from '../../src/security/capability-policy';
import type { AuthorizationContext } from '../../src/security/security-types';

const baseMetadata = {
  version: 1,
  requestId: 'request-1',
  snapshotId: 'snapshot-1',
} as const;

const typeAction: ActionProposal = {
  ...baseMetadata,
  type: 'TYPE',
  targetId: 'element-1',
  value: 'Hello from AegisWeb',
};

const navigateAction: ActionProposal = {
  ...baseMetadata,
  type: 'NAVIGATE',
  url: 'https://example.com/',
};

const clickAction: ActionProposal = {
  ...baseMetadata,
  type: 'CLICK',
  targetId: 'button-1',
};

const selectAction: ActionProposal = {
  ...baseMetadata,
  type: 'SELECT',
  targetId: 'select-1',
  value: 'Nepal',
};

const safeContext: AuthorizationContext = {
  currentSnapshotId: 'snapshot-1',
  targets: [
    {
      id: 'element-1',
      kind: 'text-input',
      disabled: false,
    },
    {
      id: 'button-1',
      kind: 'button',
      disabled: false,
    },
    {
      id: 'select-1',
      kind: 'select',
      disabled: false,
    },
  ],
};

describe('authorizeAction', () => {
  it('allows typing into an eligible text input', () => {
    const decision = authorizeAction(typeAction, safeContext, MVP_POLICY);

    expect(decision).toEqual({
      allowed: true,
      reasonCode: 'ALLOWED',
      action: typeAction,
    });
  });

  it('blocks navigation when the capability is explicitly denied', () => {
    const decision = authorizeAction(navigateAction, safeContext, MVP_POLICY);

    expect(decision).toEqual({
      allowed: false,
      reasonCode: 'CAPABILITY_DENIED',
    });
  });

  it('blocks an action created for a stale snapshot', () => {
    const staleAction: ActionProposal = {
      ...typeAction,
      snapshotId: 'snapshot-old',
    };

    const decision = authorizeAction(staleAction, safeContext, MVP_POLICY);

    expect(decision).toEqual({
      allowed: false,
      reasonCode: 'STALE_SNAPSHOT',
    });
  });

  it('blocks an action when the target cannot be found', () => {
    const missingTargetAction: ActionProposal = {
      ...typeAction,
      targetId: 'missing-element',
    };

    const decision = authorizeAction(missingTargetAction, safeContext, MVP_POLICY);

    expect(decision).toEqual({
      allowed: false,
      reasonCode: 'TARGET_NOT_FOUND',
    });
  });

  it('blocks typing into a password input', () => {
    const passwordContext: AuthorizationContext = {
      currentSnapshotId: 'snapshot-1',
      targets: [
        {
          id: 'element-1',
          kind: 'password-input',
          disabled: false,
        },
      ],
    };

    const decision = authorizeAction(typeAction, passwordContext, MVP_POLICY);

    expect(decision).toEqual({
      allowed: false,
      reasonCode: 'SENSITIVE_TARGET',
    });
  });

  it('blocks typing into a file input', () => {
    const fileContext: AuthorizationContext = {
      currentSnapshotId: 'snapshot-1',
      targets: [
        {
          id: 'element-1',
          kind: 'file-input',
          disabled: false,
        },
      ],
    };

    const decision = authorizeAction(typeAction, fileContext, MVP_POLICY);

    expect(decision).toEqual({
      allowed: false,
      reasonCode: 'SENSITIVE_TARGET',
    });
  });

  it('blocks typing into a disabled input', () => {
    const disabledContext: AuthorizationContext = {
      currentSnapshotId: 'snapshot-1',
      targets: [
        {
          id: 'element-1',
          kind: 'text-input',
          disabled: true,
        },
      ],
    };

    const decision = authorizeAction(typeAction, disabledContext, MVP_POLICY);

    expect(decision).toEqual({
      allowed: false,
      reasonCode: 'TARGET_NOT_ELIGIBLE',
    });
  });

  it('blocks a capability that is not explicitly allowed', () => {
    const emptyPolicy: CapabilityPolicy = {
      allowed: [],
      denied: [],
    };

    const decision = authorizeAction(typeAction, safeContext, emptyPolicy);

    expect(decision).toEqual({
      allowed: false,
      reasonCode: 'CAPABILITY_NOT_ALLOWED',
    });
  });

  it('gives explicit denial precedence over allowance', () => {
    const conflictingPolicy: CapabilityPolicy = {
      allowed: ['TYPE'],
      denied: ['TYPE'],
    };

    const decision = authorizeAction(typeAction, safeContext, conflictingPolicy);

    expect(decision).toEqual({
      allowed: false,
      reasonCode: 'CAPABILITY_DENIED',
    });
  });

  it('can authorize a click when policy allows it and the target is a button', () => {
    const clickPolicy: CapabilityPolicy = {
      allowed: ['CLICK'],
      denied: [],
    };

    const decision = authorizeAction(clickAction, safeContext, clickPolicy);

    expect(decision).toEqual({
      allowed: true,
      reasonCode: 'ALLOWED',
      action: clickAction,
    });
  });

  it('can authorize a select when policy allows it and the target is a select', () => {
    const selectPolicy: CapabilityPolicy = {
      allowed: ['SELECT'],
      denied: [],
    };

    const decision = authorizeAction(selectAction, safeContext, selectPolicy);

    expect(decision).toEqual({
      allowed: true,
      reasonCode: 'ALLOWED',
      action: selectAction,
    });
  });
});

it('blocks typing into a text input whose semantic label is sensitive', async () => {
  const { buildAuthorizationTargets } = await import('../../src/slm/execution');
  const targets = buildAuthorizationTargets({
    snapshotId: 's-sensitive-label',
    url: 'https://example.test/form',
    title: 'Form',
    elements: [{ id: 'e1', tag: 'input', type: 'text', label: 'One-time password OTP' }],
  });
  expect(targets[0]).toMatchObject({ id: 'e1', kind: 'password-input' });
});

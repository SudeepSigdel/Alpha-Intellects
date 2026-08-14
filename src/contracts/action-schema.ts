// D3-style action types (structured)
export const ACTION_VERSION = 1 as const;

export interface TypeAction {
  version: typeof ACTION_VERSION;
  requestId: string;
  snapshotId: string;
  type: "TYPE";
  targetId: string;
  value: string;
}

export interface NavigateAction {
  version: typeof ACTION_VERSION;
  requestId: string;
  snapshotId: string;
  type: "NAVIGATE";
  url: string;
}

export type ActionProposal = TypeAction | NavigateAction;

export const ACTION_TYPES = ["TYPE", "NAVIGATE"] as const;

export type ActionType = (typeof ACTION_TYPES)[number];

// Backwards-compatible Person 1 action shape
export const ALLOWED_ACTIONS = ['CLICK', 'TYPE', 'SELECT', 'SCROLL', 'NAVIGATE'] as const;

export type AllowedAction = (typeof ALLOWED_ACTIONS)[number];

export interface ProposedAction {
  action: AllowedAction;
  target_id: string;
  value?: string;
  reasoning?: string;
}

export function isAllowedAction(value: string): value is AllowedAction {
  return (ALLOWED_ACTIONS as readonly string[]).includes(value);
}

// Conversion helpers: do not fabricate requestId/snapshotId — caller should supply
export function proposedToPartialActionProposal(p: ProposedAction): Partial<ActionProposal> {
  if (p.action === 'TYPE') {
    return {
      type: 'TYPE',
      targetId: p.target_id,
      // value may be undefined
      value: p.value ?? '',
    } as Partial<TypeAction>;
  }
  if (p.action === 'NAVIGATE') {
    return {
      type: 'NAVIGATE',
      // reuse target_id as url when applicable; caller should validate
      url: p.value ?? p.target_id,
    } as Partial<NavigateAction>;
  }
  return {};
}

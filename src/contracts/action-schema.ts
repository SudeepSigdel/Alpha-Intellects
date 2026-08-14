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

export const ACTION_VERSION = 1 as const;

export const ACTION_TYPES = ['CLICK', 'TYPE', 'SELECT', 'SCROLL', 'NAVIGATE'] as const;

export type ActionType = (typeof ACTION_TYPES)[number];

export interface ClickModelAction {
  type: 'CLICK';
  targetId: string;
}

export interface TypeModelAction {
  type: 'TYPE';
  targetId: string;
  value: string;
}

export interface SelectModelAction {
  type: 'SELECT';
  targetId: string;
  value: string;
}

export interface ScrollModelAction {
  type: 'SCROLL';
  value: string;
}

export interface NavigateModelAction {
  type: 'NAVIGATE';
  url: string;
}

export type ModelAction =
  | ClickModelAction
  | TypeModelAction
  | SelectModelAction
  | ScrollModelAction
  | NavigateModelAction;

export interface TrustedActionMetadata {
  version: typeof ACTION_VERSION;
  requestId: string;
  snapshotId: string;
}

export interface ClickActionProposal extends TrustedActionMetadata, ClickModelAction {}

export interface TypeActionProposal extends TrustedActionMetadata, TypeModelAction {}

export interface SelectActionProposal extends TrustedActionMetadata, SelectModelAction {}

export interface ScrollActionProposal extends TrustedActionMetadata, ScrollModelAction {}

export interface NavigateActionProposal extends TrustedActionMetadata, NavigateModelAction {}

export type ActionProposal =
  | ClickActionProposal
  | TypeActionProposal
  | SelectActionProposal
  | ScrollActionProposal
  | NavigateActionProposal;

export const ALLOWED_ACTIONS = ACTION_TYPES;

export type AllowedAction = ActionType;

/**
 * @deprecated Use ModelAction.
 */
export type ProposedAction = ModelAction;

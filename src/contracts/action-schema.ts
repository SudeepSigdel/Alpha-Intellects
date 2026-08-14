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
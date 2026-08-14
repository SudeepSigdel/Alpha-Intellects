import type { ActionProposal } from "../contracts/action-schema";

export type SecurityReasonCode =
  | "ALLOWED"
  | "INVALID_PROPOSAL"
  | "UNKNOWN_ACTION"
  | "UNSAFE_URL"
  | "CAPABILITY_NOT_ALLOWED"
  | "CAPABILITY_DENIED"
  | "TARGET_NOT_FOUND"
  | "TARGET_NOT_ELIGIBLE"
  | "SENSITIVE_TARGET"
  | "STALE_SNAPSHOT";

export interface SecurityTarget {
  id: string;
  kind:
    | "text-input"
    | "textarea"
    | "password-input"
    | "file-input"
    | "select"
    | "button"
    | "link"
    | "other";
  disabled: boolean;
}

export interface AuthorizationContext {
  currentSnapshotId: string;
  targets: readonly SecurityTarget[];
}

export type ValidationResult =
  | {
      ok: true;
      action: ActionProposal;
    }
  | {
      ok: false;
      reasonCode:
        | "INVALID_PROPOSAL"
        | "UNKNOWN_ACTION"
        | "UNSAFE_URL";
    };

export type SecurityDecision =
  | {
      allowed: true;
      reasonCode: "ALLOWED";
      action: ActionProposal;
    }
  | {
      allowed: false;
      reasonCode: Exclude<SecurityReasonCode, "ALLOWED">;
    };

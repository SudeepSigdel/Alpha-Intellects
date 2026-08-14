import type { ActionProposal } from "../contracts/action-schema";
import type { CapabilityPolicy } from "../contracts/capability-schema";
import {
  evaluateCapabilityPolicy,
  getRequiredCapability,
} from "./capability-policy";
import type {
  AuthorizationContext,
  SecurityDecision,
  SecurityTarget,
} from "./security-types";

function authorizeTypeTarget(
  target: SecurityTarget,
): SecurityDecision | null {
  if (target.disabled) {
    return {
      allowed: false,
      reasonCode: "TARGET_NOT_ELIGIBLE",
    };
  }

  if (
    target.kind === "password-input" ||
    target.kind === "file-input"
  ) {
    return {
      allowed: false,
      reasonCode: "SENSITIVE_TARGET",
    };
  }

  if (
    target.kind !== "text-input" &&
    target.kind !== "textarea"
  ) {
    return {
      allowed: false,
      reasonCode: "TARGET_NOT_ELIGIBLE",
    };
  }

  return null;
}

function authorizeClickTarget(target: SecurityTarget): SecurityDecision | null {
  if (target.disabled) {
    return {
      allowed: false,
      reasonCode: "TARGET_NOT_ELIGIBLE",
    };
  }

  if (
    target.kind !== "button" &&
    target.kind !== "link" &&
    target.kind !== "other"
  ) {
    return {
      allowed: false,
      reasonCode: "TARGET_NOT_ELIGIBLE",
    };
  }

  return null;
}

function authorizeSelectTarget(target: SecurityTarget): SecurityDecision | null {
  if (target.disabled) {
    return {
      allowed: false,
      reasonCode: "TARGET_NOT_ELIGIBLE",
    };
  }

  if (target.kind !== "select") {
    return {
      allowed: false,
      reasonCode: "TARGET_NOT_ELIGIBLE",
    };
  }

  return null;
}

export function authorizeAction(
  action: ActionProposal,
  context: AuthorizationContext,
  policy: CapabilityPolicy,
): SecurityDecision {
  if (action.snapshotId !== context.currentSnapshotId) {
    return {
      allowed: false,
      reasonCode: "STALE_SNAPSHOT",
    };
  }

  const requiredCapability = getRequiredCapability(action);

  const policyResult = evaluateCapabilityPolicy(
    requiredCapability,
    policy,
  );

  if (!policyResult.allowed) {
    return {
      allowed: false,
      reasonCode: policyResult.reasonCode,
    };
  }

  if (action.type === "TYPE" || action.type === "CLICK" || action.type === "SELECT") {
    const target = context.targets.find(
      (candidate) => candidate.id === action.targetId,
    );

    if (!target) {
      return {
        allowed: false,
        reasonCode: "TARGET_NOT_FOUND",
      };
    }

    const targetDecision =
      action.type === "TYPE"
        ? authorizeTypeTarget(target)
        : action.type === "CLICK"
          ? authorizeClickTarget(target)
          : authorizeSelectTarget(target);

    if (targetDecision !== null) {
      return targetDecision;
    }
  }

  return {
    allowed: true,
    reasonCode: "ALLOWED",
    action,
  };
}

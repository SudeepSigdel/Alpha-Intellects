import type { ActionProposal } from "../contracts/action-schema";
import type {
  Capability,
  CapabilityPolicy,
} from "../contracts/capability-schema";

export const MVP_POLICY: CapabilityPolicy = {
  allowed: ["TYPE_TEXT"],
  denied: ["NAVIGATE"],
};

export function getRequiredCapability(
  action: ActionProposal,
): Capability {
  switch (action.type) {
    case "TYPE":
      return "TYPE_TEXT";

    case "NAVIGATE":
      return "NAVIGATE";
  }
}

export type PolicyResult =
  | {
      allowed: true;
    }
  | {
      allowed: false;
      reasonCode:
        | "CAPABILITY_DENIED"
        | "CAPABILITY_NOT_ALLOWED";
    };

export function evaluateCapabilityPolicy(
  capability: Capability,
  policy: CapabilityPolicy,
): PolicyResult {
  if (policy.denied.includes(capability)) {
    return {
      allowed: false,
      reasonCode: "CAPABILITY_DENIED",
    };
  }

  if (!policy.allowed.includes(capability)) {
    return {
      allowed: false,
      reasonCode: "CAPABILITY_NOT_ALLOWED",
    };
  }

  return {
    allowed: true,
  };
}
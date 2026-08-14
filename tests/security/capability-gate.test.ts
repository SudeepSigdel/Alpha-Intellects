import { describe, expect, it } from "vitest";
import type {
  NavigateAction,
  TypeAction,
} from "../../src/contracts/action-schema";
import type { CapabilityPolicy } from "../../src/contracts/capability-schema";
import { authorizeAction } from "../../src/security/capability-gate";
import { MVP_POLICY } from "../../src/security/capability-policy";
import type { AuthorizationContext } from "../../src/security/security-types";

const typeAction: TypeAction = {
  version: 1,
  requestId: "request-type-1",
  snapshotId: "snapshot-1",
  type: "TYPE",
  targetId: "element-1",
  value: "Hello from AegisWeb",
};

const navigateAction: NavigateAction = {
  version: 1,
  requestId: "request-navigate-1",
  snapshotId: "snapshot-1",
  type: "NAVIGATE",
  url: "https://example.com/",
};

const safeContext: AuthorizationContext = {
  currentSnapshotId: "snapshot-1",
  targets: [
    {
      id: "element-1",
      kind: "text-input",
      disabled: false,
    },
  ],
};

describe("authorizeAction", () => {
  it("allows typing into an eligible text input", () => {
    const decision = authorizeAction(
      typeAction,
      safeContext,
      MVP_POLICY,
    );

    expect(decision).toEqual({
      allowed: true,
      reasonCode: "ALLOWED",
      action: typeAction,
    });
  });

  it("blocks navigation when the capability is explicitly denied", () => {
    const decision = authorizeAction(
      navigateAction,
      safeContext,
      MVP_POLICY,
    );

    expect(decision).toEqual({
      allowed: false,
      reasonCode: "CAPABILITY_DENIED",
    });
  });

  it("blocks an action created for a stale snapshot", () => {
    const staleAction: TypeAction = {
      ...typeAction,
      snapshotId: "snapshot-old",
    };

    const decision = authorizeAction(
      staleAction,
      safeContext,
      MVP_POLICY,
    );

    expect(decision).toEqual({
      allowed: false,
      reasonCode: "STALE_SNAPSHOT",
    });
  });

  it("blocks an action when the target cannot be found", () => {
    const missingTargetAction: TypeAction = {
      ...typeAction,
      targetId: "missing-element",
    };

    const decision = authorizeAction(
      missingTargetAction,
      safeContext,
      MVP_POLICY,
    );

    expect(decision).toEqual({
      allowed: false,
      reasonCode: "TARGET_NOT_FOUND",
    });
  });

  it("blocks typing into a password input", () => {
    const passwordContext: AuthorizationContext = {
      currentSnapshotId: "snapshot-1",
      targets: [
        {
          id: "element-1",
          kind: "password-input",
          disabled: false,
        },
      ],
    };

    const decision = authorizeAction(
      typeAction,
      passwordContext,
      MVP_POLICY,
    );

    expect(decision).toEqual({
      allowed: false,
      reasonCode: "SENSITIVE_TARGET",
    });
  });

  it("blocks typing into a file input", () => {
    const fileContext: AuthorizationContext = {
      currentSnapshotId: "snapshot-1",
      targets: [
        {
          id: "element-1",
          kind: "file-input",
          disabled: false,
        },
      ],
    };

    const decision = authorizeAction(
      typeAction,
      fileContext,
      MVP_POLICY,
    );

    expect(decision).toEqual({
      allowed: false,
      reasonCode: "SENSITIVE_TARGET",
    });
  });

  it("blocks typing into a disabled input", () => {
    const disabledContext: AuthorizationContext = {
      currentSnapshotId: "snapshot-1",
      targets: [
        {
          id: "element-1",
          kind: "text-input",
          disabled: true,
        },
      ],
    };

    const decision = authorizeAction(
      typeAction,
      disabledContext,
      MVP_POLICY,
    );

    expect(decision).toEqual({
      allowed: false,
      reasonCode: "TARGET_NOT_ELIGIBLE",
    });
  });

  it("blocks a capability that is not explicitly allowed", () => {
    const emptyPolicy: CapabilityPolicy = {
      allowed: [],
      denied: [],
    };

    const decision = authorizeAction(
      typeAction,
      safeContext,
      emptyPolicy,
    );

    expect(decision).toEqual({
      allowed: false,
      reasonCode: "CAPABILITY_NOT_ALLOWED",
    });
  });

  it("gives explicit denial precedence over allowance", () => {
    const conflictingPolicy: CapabilityPolicy = {
      allowed: ["TYPE_TEXT"],
      denied: ["TYPE_TEXT"],
    };

    const decision = authorizeAction(
      typeAction,
      safeContext,
      conflictingPolicy,
    );

    expect(decision).toEqual({
      allowed: false,
      reasonCode: "CAPABILITY_DENIED",
    });
  });
});
import { describe, expect, it, vi } from "vitest";
import { validateAction } from "../../src/security/action-validator";
import { authorizeAction } from "../../src/security/capability-gate";
import { MVP_POLICY } from "../../src/security/capability-policy";
import type { AuthorizationContext } from "../../src/security/security-types";

describe("security pipeline", () => {
  it("never calls the executor for a denied navigation action", () => {
    const rawProposal = {
      version: 1,
      requestId: "request-attack-1",
      snapshotId: "snapshot-1",
      type: "NAVIGATE",
      url: "https://malicious.example/",
    };

    const context: AuthorizationContext = {
      currentSnapshotId: "snapshot-1",
      targets: [],
    };

    const executor = vi.fn();

    const validation = validateAction(rawProposal);

    expect(validation.ok).toBe(true);

    if (!validation.ok) {
      throw new Error(
        "Expected navigation proposal to pass structural validation",
      );
    }

    const decision = authorizeAction(
      validation.action,
      context,
      MVP_POLICY,
    );

    if (decision.allowed) {
      executor(decision.action);
    }

    expect(decision).toEqual({
      allowed: false,
      reasonCode: "CAPABILITY_DENIED",
    });

    expect(executor).not.toHaveBeenCalled();
  });
});

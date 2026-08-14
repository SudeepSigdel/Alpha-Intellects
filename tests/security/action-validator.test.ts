import { describe, expect, it } from "vitest";
import { validateAction } from "../../src/security/action-validator";

const validTypeAction = {
  version: 1,
  requestId: "request-1",
  snapshotId: "snapshot-1",
  type: "TYPE",
  targetId: "element-1",
  value: "Hello",
};

describe("validateAction", () => {
  it("accepts a valid TYPE action", () => {
    expect(validateAction(validTypeAction)).toEqual({
      ok: true,
      action: validTypeAction,
    });
  });

  it("accepts a structurally valid NAVIGATE action", () => {
    const action = {
      version: 1,
      requestId: "request-2",
      snapshotId: "snapshot-1",
      type: "NAVIGATE",
      url: "https://example.com/",
    };

    expect(validateAction(action)).toEqual({
      ok: true,
      action,
    });
  });

  it("rejects an unknown action", () => {
    expect(
      validateAction({
        ...validTypeAction,
        type: "CLICK",
      }),
    ).toEqual({
      ok: false,
      reasonCode: "UNKNOWN_ACTION",
    });
  });

  it("rejects a missing field", () => {
    const action = {
      version: validTypeAction.version,
      requestId: validTypeAction.requestId,
      snapshotId: validTypeAction.snapshotId,
      type: validTypeAction.type,
      value: validTypeAction.value,
    };

    expect(validateAction(action)).toEqual({
      ok: false,
      reasonCode: "INVALID_PROPOSAL",
    });
  });

  it("rejects an extra selector field", () => {
    expect(
      validateAction({
        ...validTypeAction,
        selector: "#message",
      }),
    ).toEqual({
      ok: false,
      reasonCode: "INVALID_PROPOSAL",
    });
  });

  it("rejects an executable script field", () => {
    expect(
      validateAction({
        ...validTypeAction,
        script: "document.cookie",
      }),
    ).toEqual({
      ok: false,
      reasonCode: "INVALID_PROPOSAL",
    });
  });

  it("rejects an oversized TYPE value", () => {
    expect(
      validateAction({
        ...validTypeAction,
        value: "a".repeat(501),
      }),
    ).toEqual({
      ok: false,
      reasonCode: "INVALID_PROPOSAL",
    });
  });

  it("rejects a javascript URL", () => {
    expect(
      validateAction({
        version: 1,
        requestId: "request-3",
        snapshotId: "snapshot-1",
        type: "NAVIGATE",
        url: "javascript:alert(1)",
      }),
    ).toEqual({
      ok: false,
      reasonCode: "UNSAFE_URL",
    });
  });

  it("rejects URL credentials", () => {
    expect(
      validateAction({
        version: 1,
        requestId: "request-4",
        snapshotId: "snapshot-1",
        type: "NAVIGATE",
        url: "https://user:password@example.com/",
      }),
    ).toEqual({
      ok: false,
      reasonCode: "UNSAFE_URL",
    });
  });
});
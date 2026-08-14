import { describe, expect, it } from "vitest";
import {
  createSecurityEvent,
  type SecurityEvent,
} from "../../src/security/security-logger";

describe("createSecurityEvent", () => {
  it("creates a structured security event", () => {
    const event: SecurityEvent = {
      timestamp: "2026-08-14T10:00:00.000Z",
      requestId: "request-1",
      actionType: "TYPE",
      capability: "TYPE_TEXT",
      allowed: true,
      reasonCode: "ALLOWED",
      durationMs: 2,
    };

    expect(createSecurityEvent(event)).toEqual(event);
  });

  it("does not include sensitive action content", () => {
    const event: SecurityEvent = {
      timestamp: "2026-08-14T10:00:00.000Z",
      requestId: "request-2",
      actionType: "TYPE",
      capability: "TYPE_TEXT",
      allowed: false,
      reasonCode: "SENSITIVE_TARGET",
      durationMs: 1,
    };

    const serialized = JSON.stringify(createSecurityEvent(event));

    expect(serialized).not.toContain("value");
    expect(serialized).not.toContain("password");
    expect(serialized).not.toContain("prompt");
    expect(serialized).not.toContain("reasoning");
    expect(serialized).not.toContain("html");
    expect(serialized).not.toContain("filePath");
  });
});
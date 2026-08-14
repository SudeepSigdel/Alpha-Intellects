import {
  ACTION_VERSION,
  type ActionProposal,
  type NavigateAction,
  type TypeAction,
} from "../contracts/action-schema";
import type { ValidationResult } from "./security-types";

const MAX_TEXT_LENGTH = 500;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasExactKeys(
  value: Record<string, unknown>,
  expectedKeys: readonly string[],
): boolean {
  const actualKeys = Object.keys(value).sort();
  const sortedExpectedKeys = [...expectedKeys].sort();

  return (
    actualKeys.length === sortedExpectedKeys.length &&
    actualKeys.every((key, index) => key === sortedExpectedKeys[index])
  );
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function validateTypeAction(
  value: Record<string, unknown>,
): ValidationResult {
  const expectedKeys = [
    "version",
    "requestId",
    "snapshotId",
    "type",
    "targetId",
    "value",
  ] as const;

  if (!hasExactKeys(value, expectedKeys)) {
    return {
      ok: false,
      reasonCode: "INVALID_PROPOSAL",
    };
  }

  if (
    value.version !== ACTION_VERSION ||
    value.type !== "TYPE" ||
    !isNonEmptyString(value.requestId) ||
    !isNonEmptyString(value.snapshotId) ||
    !isNonEmptyString(value.targetId) ||
    typeof value.value !== "string" ||
    value.value.length > MAX_TEXT_LENGTH
  ) {
    return {
      ok: false,
      reasonCode: "INVALID_PROPOSAL",
    };
  }

  const action: TypeAction = {
    version: ACTION_VERSION,
    requestId: value.requestId,
    snapshotId: value.snapshotId,
    type: "TYPE",
    targetId: value.targetId,
    value: value.value,
  };

  return {
    ok: true,
    action,
  };
}

function isSafeHttpUrl(value: string): boolean {
  try {
    const parsedUrl = new URL(value);

    if (parsedUrl.protocol !== "http:" && parsedUrl.protocol !== "https:") {
      return false;
    }

    if (parsedUrl.username !== "" || parsedUrl.password !== "") {
      return false;
    }

    return true;
  } catch {
    return false;
  }
}

function validateNavigateAction(
  value: Record<string, unknown>,
): ValidationResult {
  const expectedKeys = [
    "version",
    "requestId",
    "snapshotId",
    "type",
    "url",
  ] as const;

  if (!hasExactKeys(value, expectedKeys)) {
    return {
      ok: false,
      reasonCode: "INVALID_PROPOSAL",
    };
  }

  if (
    value.version !== ACTION_VERSION ||
    value.type !== "NAVIGATE" ||
    !isNonEmptyString(value.requestId) ||
    !isNonEmptyString(value.snapshotId) ||
    !isNonEmptyString(value.url)
  ) {
    return {
      ok: false,
      reasonCode: "INVALID_PROPOSAL",
    };
  }

  if (!isSafeHttpUrl(value.url)) {
    return {
      ok: false,
      reasonCode: "UNSAFE_URL",
    };
  }

  const action: NavigateAction = {
    version: ACTION_VERSION,
    requestId: value.requestId,
    snapshotId: value.snapshotId,
    type: "NAVIGATE",
    url: value.url,
  };

  return {
    ok: true,
    action,
  };
}

export function validateAction(raw: unknown): ValidationResult {
  if (!isRecord(raw)) {
    return {
      ok: false,
      reasonCode: "INVALID_PROPOSAL",
    };
  }

  if (raw.type === "TYPE") {
    return validateTypeAction(raw);
  }

  if (raw.type === "NAVIGATE") {
    return validateNavigateAction(raw);
  }

  return {
    ok: false,
    reasonCode: "UNKNOWN_ACTION",
  };
}

export function isActionProposal(value: unknown): value is ActionProposal {
  return validateAction(value).ok;
}
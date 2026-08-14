import type { ActionType } from "../contracts/action-schema";
import type { Capability } from "../contracts/capability-schema";
import type { SecurityReasonCode } from "./security-types";

export interface SecurityEvent {
  timestamp: string;
  requestId: string;
  actionType: ActionType;
  capability: Capability;
  allowed: boolean;
  reasonCode: SecurityReasonCode;
  durationMs: number;
}

export function createSecurityEvent(
  event: SecurityEvent,
): SecurityEvent {
  return {
    timestamp: event.timestamp,
    requestId: event.requestId,
    actionType: event.actionType,
    capability: event.capability,
    allowed: event.allowed,
    reasonCode: event.reasonCode,
    durationMs: event.durationMs,
  };
}
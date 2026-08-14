// Legacy Person 1 capability names and context
export type CapabilityName =
  | 'READ'
  | 'NAVIGATE'
  | 'CLICK'
  | 'TYPE'
  | 'SELECT'
  | 'SCROLL'
  | 'UPLOAD'
  | 'PAYMENT'
  | 'SEND_EMAIL'
  | 'FILE_READ';

export interface TaskContext {
  task_type?: string;
  allowed_capabilities?: readonly CapabilityName[];
  denied_capabilities?: readonly CapabilityName[];
  [key: string]: unknown;
}

// D3-style capability policy
export const CAPABILITIES = ["TYPE_TEXT", "NAVIGATE"] as const;

export type Capability = (typeof CAPABILITIES)[number];

export interface CapabilityPolicy {
  allowed: readonly Capability[];
  denied: readonly Capability[];
}

// Mapping helper: convert TaskContext to CapabilityPolicy conservatively
export function taskContextToPolicy(ctx: TaskContext): CapabilityPolicy {
  const allowed: Capability[] = [];
  const denied: Capability[] = [];
  if (ctx.allowed_capabilities) {
    for (const c of ctx.allowed_capabilities) {
      if (c === 'TYPE') allowed.push('TYPE_TEXT');
      if (c === 'NAVIGATE') allowed.push('NAVIGATE');
    }
  }
  if (ctx.denied_capabilities) {
    for (const c of ctx.denied_capabilities) {
      if (c === 'TYPE') denied.push('TYPE_TEXT');
      if (c === 'NAVIGATE') denied.push('NAVIGATE');
    }
  }
  return { allowed, denied };
}

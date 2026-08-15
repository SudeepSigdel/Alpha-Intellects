export type CapabilityName =
  | 'READ'
  | 'CLICK'
  | 'TYPE_TEXT'
  | 'SELECT'
  | 'SCROLL'
  | 'NAVIGATE'
  | 'TYPE'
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

export const CAPABILITIES = ['CLICK', 'TYPE', 'SELECT', 'SCROLL', 'NAVIGATE'] as const;

export type Capability = (typeof CAPABILITIES)[number];

export interface CapabilityPolicy {
  allowed: readonly Capability[];
  denied: readonly Capability[];
}

export function taskContextToPolicy(ctx: TaskContext): CapabilityPolicy {
  const allowed: Capability[] = [];
  const denied: Capability[] = [];

  const mapCapability = (c: CapabilityName): Capability | null => {
    switch (c) {
      case 'CLICK':
        return 'CLICK';
      case 'TYPE':
      case 'TYPE_TEXT': // accepted only as a backwards-compatible input alias
        return 'TYPE';
      case 'SELECT':
        return 'SELECT';
      case 'SCROLL':
        return 'SCROLL';
      case 'NAVIGATE':
        return 'NAVIGATE';
      default:
        return null;
    }
  };

  if (ctx.allowed_capabilities) {
    for (const c of ctx.allowed_capabilities) {
      const capability = mapCapability(c);
      if (capability) {
        allowed.push(capability);
      }
    }
  }
  if (ctx.denied_capabilities) {
    for (const c of ctx.denied_capabilities) {
      const capability = mapCapability(c);
      if (capability) {
        denied.push(capability);
      }
    }
  }

  return { allowed, denied };
}

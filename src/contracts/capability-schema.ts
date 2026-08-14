export const CAPABILITIES = ["TYPE_TEXT", "NAVIGATE"] as const;

export type Capability = (typeof CAPABILITIES)[number];

export interface CapabilityPolicy {
  allowed: readonly Capability[];
  denied: readonly Capability[];
}
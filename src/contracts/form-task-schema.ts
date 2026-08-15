export interface SuppliedFormField {
  /** Human-readable field identity: label, aria-label, name, placeholder, or autocomplete token. */
  field: string;
  /** Exact user-supplied value. AegisWeb must never replace this with generated personal data. */
  value: string;
}

export interface AgentRunRequest {
  goal: string;
  url?: string;
  fields?: readonly SuppliedFormField[];
  submit?: boolean;
}

export interface ParsedFormFields {
  fields: readonly SuppliedFormField[];
  errors: readonly string[];
  submit?: boolean;
}

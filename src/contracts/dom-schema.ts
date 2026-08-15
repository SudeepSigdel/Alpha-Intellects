export interface DOMOption {
  value: string;
  text: string;
  selected?: boolean;
  disabled?: boolean;
}

export interface DOMElement {
  id: string;
  tag: string;
  role?: string;
  text?: string;
  label?: string;
  placeholder?: string;
  ariaLabel?: string;
  type?: string;
  name?: string;
  htmlId?: string;
  title?: string;
  groupLabel?: string;
  hasValue?: boolean;
  /** Length of the retained editable value; the value itself is never exposed. */
  valueLength?: number;
  autocomplete?: string;
  min?: string;
  max?: string;
  maxLength?: number;
  required?: boolean;
  valid?: boolean;
  readOnly?: boolean;
  disabled?: boolean;
  checked?: boolean;
  selected?: boolean;
  options?: readonly DOMOption[];
}

export interface DOMSnapshot {
  snapshotId: string;
  url: string;
  title: string;
  elements: readonly DOMElement[];
}

export type DOMSchema = DOMSnapshot;

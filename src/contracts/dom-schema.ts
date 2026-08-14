export interface DOMOption {
  value: string;
  text: string;
  selected?: boolean;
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

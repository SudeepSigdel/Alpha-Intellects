export interface DOMElement {
  id: string;
  type: string;
  label: string;
  input_type?: string;
  value?: string;
  options?: readonly string[];
}

export interface DOMSchema {
  elements: readonly DOMElement[];
  page_title: string;
  page_url: string;
  snapshot_version?: string;
}

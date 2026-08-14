export type BrowserActionKind =
  | 'CLICK'
  | 'TYPE'
  | 'SELECT'
  | 'SCROLL'
  | 'NAVIGATE';

export interface ClickAction {
  action: 'CLICK';
  target: string;
}

export interface TypeAction {
  action: 'TYPE';
  target: string;
  value: string;
}

export interface SelectAction {
  action: 'SELECT';
  target: string;
  value: string;
}

export interface ScrollAction {
  action: 'SCROLL';
  value: string | number;
}

export interface NavigateAction {
  action: 'NAVIGATE';
  value: string;
}

export type BrowserAction =
  | ClickAction
  | TypeAction
  | SelectAction
  | ScrollAction
  | NavigateAction;

export type InvalidBrowserAction = {
  action?: string;
  target?: string;
  value?: unknown;
};

export interface BrowserActionSuccess {
  success: true;
  action: BrowserActionKind;
  target?: string;
  value?: string;
}

export interface BrowserActionFailure {
  success: false;
  action: BrowserActionKind | 'INVALID';
  target?: string;
  value?: string;
  error: string;
}

export type BrowserActionResult = BrowserActionSuccess | BrowserActionFailure;

export interface BrowserManagerOptions {
  headless?: boolean;
  reusePage?: boolean;
  viewport?: {
    width: number;
    height: number;
  };
}

export interface ResolvedTarget {
  target: string;
  locator: import('playwright').Locator;
}

export const INTERACTIVE_DOM_ID_ATTRIBUTE = 'data-browser-interactive-id';

export type InteractiveDOMTag = 'input' | 'button' | 'select' | 'textarea' | 'a';

export interface InteractiveDOMElementDescriptor {
  id: string;
  tag: InteractiveDOMTag;
}

export interface InteractiveDOMSnapshot {
  elements: InteractiveDOMElementDescriptor[];
}

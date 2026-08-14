import type { BrowserActionKind } from '../../browser/types';
import type { ActionHandler } from '../types';

import { clickHandler } from './click';
import { typeHandler } from './type';
import { selectHandler } from './select';
import { scrollHandler } from './scroll';

export type ActionHandlerRegistry = Partial<Record<BrowserActionKind, ActionHandler>>;

export const defaultRegistry: ActionHandlerRegistry = {
  CLICK: clickHandler,
  TYPE: typeHandler,
  SELECT: selectHandler,
  SCROLL: scrollHandler,
};
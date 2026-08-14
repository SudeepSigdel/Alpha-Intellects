import type { ScrollAction } from '../../browser/types';
import type { ActionHandler } from '../types';

export const scrollHandler: ActionHandler<ScrollAction> = {
  kind: 'SCROLL',
  execute(controller, action) {
    console.log('[agent] SCROLL handler -> value:', action.value);
    return controller.scroll(action.value);
  },
};
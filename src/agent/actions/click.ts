import type { ClickAction } from '../../browser/types';
import type { ActionHandler } from '../types';

export const clickHandler: ActionHandler<ClickAction> = {
  kind: 'CLICK',
  execute(controller, action) {
    return controller.click(action.target);
  },
};

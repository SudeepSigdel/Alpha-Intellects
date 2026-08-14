import type { SelectAction } from '../../browser/types';
import type { ActionHandler } from '../types';

export const selectHandler: ActionHandler<SelectAction> = {
  kind: 'SELECT',
  execute(controller, action) {
    console.log('[agent] SELECT handler -> target:', action.target, 'value:', action.value);
    return controller.select(action.target, action.value);
  },
};
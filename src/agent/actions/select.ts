import type { SelectAction } from '../../browser/types';
import type { ActionHandler } from '../types';

export const selectHandler: ActionHandler<SelectAction> = {
  kind: 'SELECT',
  execute(controller, action) {
    return controller.select(action.target, action.value);
  },
};

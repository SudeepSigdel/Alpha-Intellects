import type { TypeAction } from '../../browser/types';
import type { ActionHandler } from '../types';

export const typeHandler: ActionHandler<TypeAction> = {
  kind: 'TYPE',
  execute(controller, action) {
    return controller.type(action.target, action.value);
  },
};

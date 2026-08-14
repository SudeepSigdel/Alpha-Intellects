import type { TypeAction } from '../../browser/types';
import type { ActionHandler } from '../types';

export const typeHandler: ActionHandler<TypeAction> = {
  kind: 'TYPE',
  execute(controller, action) {
    console.log('[agent] TYPE handler -> target:', action.target, 'value:', action.value);
    return controller.type(action.target, action.value);
  },
};
import type { BrowserAction, BrowserActionResult } from '../browser/types';
import type { AgentAction } from '../slm/planner';

export interface ActionController {
  navigate(value: string): Promise<BrowserActionResult>;
  click(target: string): Promise<BrowserActionResult>;
  type(target: string, value: string): Promise<BrowserActionResult>;
  select(target: string, value: string): Promise<BrowserActionResult>;
  scroll(value: string | number): Promise<BrowserActionResult>;
  close(): Promise<void>;
}

export interface ActionHandler<T extends BrowserAction = BrowserAction> {
  kind: T['action'];
  execute(controller: ActionController, action: T): Promise<BrowserActionResult>;
}

export interface ActionExecution {
  action: AgentAction;
  result: BrowserActionResult;
}

export interface ExecutionReport {
  ok: boolean;
  executions: ActionExecution[];
}
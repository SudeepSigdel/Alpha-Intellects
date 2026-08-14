import type { BrowserActionResult } from '../browser/types';
import type { AgentAction } from '../slm/planner';
import type { ActionHandlerRegistry } from './actions/registry';
import { defaultRegistry } from './actions/registry';
import type { ActionController, ActionExecution, ExecutionReport } from './types';

export interface ActionExecutorOptions {
  registry?: ActionHandlerRegistry;
  baseUrl?: string;
}

export class ActionExecutor {
  private readonly registry: ActionHandlerRegistry;
  private readonly baseUrl?: string;

  constructor(
    private readonly controller: ActionController,
    options: ActionExecutorOptions = {},
  ) {
    this.registry = options.registry ?? defaultRegistry;
    this.baseUrl = options.baseUrl;
    console.log('[executor] constructed with baseUrl:', this.baseUrl);
    console.log('[executor] registered handlers:', Object.keys(this.registry));
  }

  async open(url: string = this.baseUrl ?? ''): Promise<boolean> {
    console.log('[executor] open() called with url:', url);

    if (!url) {
      console.log('[executor] open() skipped: no url provided');
      return false;
    }

    const result = await this.controller.navigate(url);
    console.log('[executor] open() navigate result:', result);

    if (!result.success) {
      console.log('[executor] open() failed to open the url');
    }

    return result.success;
  }

  async execute(actions: AgentAction[]): Promise<ExecutionReport> {
    console.log('[executor] execute() called with', actions.length, 'action(s):', actions);

    const executions: ActionExecution[] = [];

    for (const action of actions) {
      console.log('[executor] running action:', action);
      const result = await this.runAction(action);
      console.log('[executor] action result:', result);
      executions.push({ action, result });

      if (!result.success) {
        console.log('[executor] stopping execution on failure');
        const report = { ok: false, executions };
        console.log('[executor] final report:', report);
        return report;
      }
    }

    const report = { ok: true, executions };
    console.log('[executor] final report:', report);
    return report;
  }

  async close(): Promise<void> {
    console.log('[executor] close() called');
    await this.controller.close();
    console.log('[executor] browser closed');
  }

  private async runAction(action: AgentAction): Promise<BrowserActionResult> {
    const handler = this.registry[action.action];

    if (!handler) {
      console.log('[executor] no handler registered for action kind:', action.action);
      return {
        success: false,
        action: action.action,
        error: `Unsupported action: ${action.action}`,
      };
    }

    console.log('[executor] delegating to handler:', handler.kind);

    try {
      return await handler.execute(this.controller, action);
    } catch (error) {
      console.log('[executor] handler threw an error:', error);
      return {
        success: false,
        action: action.action,
        error: 'Action handler threw an error',
      };
    }
  }
}
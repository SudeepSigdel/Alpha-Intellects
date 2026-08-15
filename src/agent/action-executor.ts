import type { BrowserActionResult } from '../browser/types';
import { createAgentTrace, type AgentTrace } from '../logging/agent-trace';
import type { AgentAction } from '../slm/planner';
import type { ActionHandlerRegistry } from './actions/registry';
import { defaultRegistry } from './actions/registry';
import type { ActionController, ActionExecution, ExecutionReport } from './types';

export interface ActionExecutorOptions {
  registry?: ActionHandlerRegistry;
  baseUrl?: string;
  trace?: AgentTrace;
}

export class ActionExecutor {
  private readonly registry: ActionHandlerRegistry;
  private readonly baseUrl?: string;
  private readonly trace: AgentTrace;

  constructor(
    private readonly controller: ActionController,
    options: ActionExecutorOptions = {},
  ) {
    this.registry = options.registry ?? defaultRegistry;
    this.baseUrl = options.baseUrl;
    this.trace = options.trace ?? createAgentTrace('legacy-executor');
    this.trace.emit({
      level: 'DEBUG', phase: 'RUN', event: 'EXECUTOR_CREATED',
      message: 'The browser action executor was created.',
      details: { capabilityCount: Object.keys(this.registry).length },
    });
  }

  async open(url: string = this.baseUrl ?? ''): Promise<boolean> {
    if (!url) {
      this.trace.emit({ level: 'WARN', phase: 'PAGE_OBSERVATION', event: 'NAVIGATION_SKIPPED', message: 'Navigation was skipped because no URL was supplied.', reasonCode: 'URL_MISSING' });
      return false;
    }

    this.trace.emit({ level: 'DEBUG', phase: 'BROWSER_EXECUTION', event: 'NAVIGATION_STARTED', message: 'A navigation action started.', actionType: 'NAVIGATE' });
    const result = await this.controller.navigate(url);
    this.trace.emit({
      level: result.success ? 'INFO' : 'WARN', phase: 'BROWSER_EXECUTION',
      event: result.success ? 'NAVIGATION_SUCCEEDED' : 'NAVIGATION_FAILED',
      message: result.success ? 'Navigation succeeded.' : 'Navigation failed.',
      actionType: 'NAVIGATE', reasonCode: result.success ? 'ALLOWED' : result.error,
    });
    return result.success;
  }

  async execute(actions: AgentAction[]): Promise<ExecutionReport> {
    this.trace.emit({ level: 'INFO', phase: 'RUN', event: 'ACTION_BATCH_STARTED', message: 'A browser action batch started.', details: { stepCount: actions.length } });
    const executions: ActionExecution[] = [];

    for (const [stepIndex, action] of actions.entries()) {
      const targetId = 'target' in action ? action.target : undefined;
      this.trace.emit({ level: 'DEBUG', phase: 'BROWSER_EXECUTION', event: 'ACTION_STARTED', message: 'Executing a browser action.', actionType: action.action, targetId, details: { stepIndex } });
      const result = await this.runAction(action);
      this.trace.emit({
        level: result.success ? 'INFO' : 'WARN', phase: 'BROWSER_EXECUTION',
        event: result.success ? 'ACTION_SUCCEEDED' : 'ACTION_FAILED',
        message: result.success ? 'The browser action succeeded.' : 'The browser action failed.',
        actionType: action.action, targetId,
        reasonCode: result.success ? 'ALLOWED' : result.error,
        details: { stepIndex },
      });
      executions.push({ action, result });

      if (!result.success) {
        this.trace.emit({ level: 'WARN', phase: 'COMPLETE', event: 'ACTION_BATCH_STOPPED', message: 'The action batch stopped after a failed action.', reasonCode: result.error, details: { stepIndex } });
        return { ok: false, executions };
      }
    }

    this.trace.emit({ level: 'INFO', phase: 'COMPLETE', event: 'ACTION_BATCH_COMPLETED', message: 'The browser action batch completed.', details: { stepCount: executions.length } });
    return { ok: true, executions };
  }

  async close(): Promise<void> {
    this.trace.emit({ level: 'DEBUG', phase: 'COMPLETE', event: 'EXECUTOR_CLOSING', message: 'Closing the browser action executor.' });
    await this.controller.close();
    this.trace.emit({ level: 'INFO', phase: 'COMPLETE', event: 'EXECUTOR_CLOSED', message: 'The browser action executor closed.' });
  }

  private async runAction(action: AgentAction): Promise<BrowserActionResult> {
    const handler = this.registry[action.action];

    if (!handler) {
      return {
        success: false,
        action: action.action,
        error: `Unsupported action: ${action.action}`,
      };
    }

    try {
      return await handler.execute(this.controller, action);
    } catch {
      return {
        success: false,
        action: action.action,
        error: 'Action handler threw an error',
      };
    }
  }
}

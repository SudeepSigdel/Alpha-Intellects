import { useCallback, useState } from 'react';

import { ActionExecutor } from '../agent';
import { planActions } from '../slm/planner';
import { ExtensionController } from './ExtensionController';

import type { ActionEntry } from './App';

function formatAction(action: { action: string; target?: string; value?: string | number }): string {
  if (action.action === 'CLICK') {
    return `CLICK ${action.target}`;
  }

  if (action.action === 'TYPE') {
    return `TYPE "${action.value}" into ${action.target}`;
  }

  if (action.action === 'SELECT') {
    return `SELECT ${action.value} into ${action.target}`;
  }

  if (action.action === 'SCROLL') {
    return `SCROLL ${String(action.value)}`;
  }

  if (action.action === 'NAVIGATE') {
    return `NAVIGATE ${String(action.value)}`;
  }

  return 'UNKNOWN_ACTION';
}

export function useAgentActions() {
  const [entries, setEntries] = useState<ActionEntry[]>([]);
  const [busy, setBusy] = useState(false);

  const run = useCallback(
    async (goal: string) => {
      if (!goal.trim()) {
        console.log('[sidepanel] empty goal, clearing entries');
        setEntries([]);
        return;
      }

      setBusy(true);

      try {
        console.log('[sidepanel] planning actions for goal:', goal);
        const { actions, domError } = await planActions(goal);
        console.log('[sidepanel] planner returned', actions.length, 'action(s)');

        const warningEntries: ActionEntry[] = domError
          ? [
              {
                id: `W-${String(entries.length + 1).padStart(3, '0')}`,
                time: new Date().toLocaleTimeString('en-GB', { hour12: false }),
                status: 'BLOCKED',
                action: 'DOM EXTRACTION',
                capability: 'CONTEXT',
                note: domError,
              },
            ]
          : [];

        if (actions.length === 0) {
          setEntries((prev) => [...warningEntries, ...prev]);
          return;
        }

        const controller = new ExtensionController();
        const executor = new ActionExecutor(controller);

        const report = await executor.execute(actions);
        console.log('[sidepanel] execution finished, ok =', report.ok);

        await executor.close();

        const nextEntries: ActionEntry[] = report.executions.map(({ action, result }, index) => ({
          id: `A-${String(entries.length + index + 1).padStart(3, '0')}`,
          time: new Date().toLocaleTimeString('en-GB', { hour12: false }),
          status: result.success ? 'APPROVED' : 'BLOCKED',
          action: formatAction(action),
          capability: action.action,
          note: result.success ? action.reasoning : result.error,
        }));

        console.log('[sidepanel] built entries:', nextEntries);
        setEntries((prev) => [...warningEntries, ...nextEntries, ...prev]);
      } catch (error) {
        console.log('[sidepanel] run() threw an error:', error);
      } finally {
        setBusy(false);
      }
    },
    [entries.length],
  );

  const clear = useCallback(() => {
    setEntries([]);
  }, []);

  return { entries, busy, run, clear };
}
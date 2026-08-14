import { useCallback, useState } from 'react';

import { planActions } from '../slm/planner';

import type { ActionEntry } from './App';

function currentTime(): string {
  return new Date().toLocaleTimeString('en-GB', { hour12: false });
}

export function useAgentActions() {
  const [entries, setEntries] = useState<ActionEntry[]>([]);
  const [prompt, setPrompt] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const run = useCallback(async (goal: string) => {
    const normalizedGoal = goal.trim();
    if (!normalizedGoal) {
      console.log('[sidepanel] empty goal, clearing planner output');
      setEntries([]);
      setPrompt(null);
      return;
    }

    setBusy(true);
    setPrompt(null);

    try {
      console.log('[sidepanel] building inference prompt for goal:', normalizedGoal);
      const result = await planActions(normalizedGoal);

      if (result.status !== 'ready') {
        const note = result.status === 'blocked'
          ? result.domError
          : 'Enter a task goal before building an inference prompt.';
        setEntries((previous) => [
          {
            id: `W-${String(previous.length + 1).padStart(3, '0')}`,
            time: currentTime(),
            status: 'BLOCKED',
            action: 'INFERENCE PROMPT',
            capability: 'CONTEXT',
            note,
          },
          ...previous,
        ]);
        return;
      }

      const { request, prompt: inferencePrompt } = result;
      setPrompt(inferencePrompt);
      setEntries((previous) => [
        {
          id: `P-${String(previous.length + 1).padStart(3, '0')}`,
          time: currentTime(),
          status: 'PROPOSED',
          action: 'INFERENCE PROMPT READY',
          capability: 'CONTEXT',
          note: `${request.requestId} · snapshot ${request.snapshot.snapshotId} · ${request.snapshot.elements.length} interactive element(s)`,
        },
        ...previous,
      ]);
    } catch (error) {
      const note = error instanceof Error ? error.message : 'Unknown prompt construction failure';
      console.log('[sidepanel] prompt construction threw an error:', error);
      setEntries((previous) => [
        {
          id: `W-${String(previous.length + 1).padStart(3, '0')}`,
          time: currentTime(),
          status: 'BLOCKED',
          action: 'INFERENCE PROMPT',
          capability: 'CONTEXT',
          note,
        },
        ...previous,
      ]);
    } finally {
      setBusy(false);
    }
  }, []);

  const clear = useCallback(() => {
    setEntries([]);
    setPrompt(null);
  }, []);

  return { entries, prompt, busy, run, clear };
}

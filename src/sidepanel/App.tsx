import React from 'react';

type ActionStatus = 'PROPOSED' | 'APPROVED' | 'BLOCKED';

type Capability = string;

export type ActionEntry = {
  id: string;
  time: string;
  status: ActionStatus;
  action: string;
  capability: Capability;
  note: string;
};

const ALLOWED_CAPABILITIES: Capability[] = ['CLICK', 'TYPE', 'SELECT', 'SCROLL', 'NAVIGATE'];

const RESTRICTED_CAPABILITIES: Capability[] = ['UPLOAD', 'PAYMENT', 'SEND_EMAIL', 'FILE_READ'];

import { useState } from 'react';

import { useAgentActions } from './useAgentActions';

const STATUS_STYLES: Record<ActionStatus, { badge: string; dot: string }> = {
  PROPOSED: {
    badge: 'bg-amber-400/10 text-amber-300 ring-amber-400/30',
    dot: 'bg-amber-400',
  },
  APPROVED: {
    badge: 'bg-emerald-400/10 text-emerald-300 ring-emerald-400/30',
    dot: 'bg-emerald-400',
  },
  BLOCKED: {
    badge: 'bg-red-400/10 text-red-300 ring-red-400/30',
    dot: 'bg-red-400',
  },
};

function StatusDot({ color }: { color: string }) {
  return (
    <span className="relative inline-flex h-2 w-2" aria-hidden="true">
      <span className={`absolute inline-flex h-full w-full rounded-full opacity-60 ${color}`} />
      <span className={`relative inline-flex h-2 w-2 rounded-full ${color}`} />
    </span>
  );
}

function App() {
  const [goal, setGoal] = useState('');
  const { entries, prompt, busy, run, clear } = useAgentActions();

  return (
    <div className="flex min-h-full flex-col bg-zinc-950 text-zinc-100">
      <header className="border-b border-zinc-800 px-4 py-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h1 className="text-lg font-semibold tracking-tight">AegisWeb</h1>
            <p className="text-xs text-zinc-400"></p>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/30 bg-emerald-400/10 px-2 py-0.5 text-[11px] font-medium text-emerald-300">
            <StatusDot color="bg-emerald-400" />
            Local only
          </span>
        </div>
      </header>

      <main className="flex flex-1 flex-col gap-3 overflow-y-auto p-4">
        <section className="rounded-lg border border-zinc-800 bg-zinc-900 px-4 py-3">
          <label htmlFor="goal" className="text-sm font-medium text-zinc-200">
            Task goal
          </label>
          <input
            id="goal"
            type="text"
            placeholder="What should I do?"
            value={goal}
            onChange={(event) => setGoal(event.target.value)}
            className="mt-2 w-full rounded-md border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-emerald-400/60 focus:outline-none focus:ring-1 focus:ring-emerald-400/40"
          />
          <p className="mt-2 text-xs text-zinc-500">Try: search Codefest Nepal on Bing</p>
          <button
            type="button"
            onClick={() => void run(goal)}
            disabled={busy}
            className="mt-3 inline-flex w-full items-center justify-center gap-1.5 rounded-md bg-emerald-400 px-3 py-2 text-sm font-semibold text-zinc-950 transition hover:bg-emerald-300 focus:outline-none focus:ring-2 focus:ring-emerald-400/40 disabled:cursor-not-allowed disabled:bg-zinc-700 disabled:text-zinc-400"
          >
            {busy ? 'Running…' : 'Run'}
          </button>
        </section>

        {prompt ? (
          <section className="rounded-lg border border-emerald-400/20 bg-zinc-900 px-4 py-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-medium text-zinc-200">Inference prompt</h2>
              <span className="rounded border border-emerald-400/30 bg-emerald-400/10 px-1.5 py-0.5 text-[10px] font-medium text-emerald-300">
                READY
              </span>
            </div>
            <p className="mt-1 text-xs text-zinc-500">
              Built locally from the current task goal and semantic DOM snapshot.
            </p>
            <pre className="mt-2 max-h-72 overflow-auto whitespace-pre-wrap break-words rounded-md border border-zinc-800 bg-zinc-950 p-3 font-mono text-[11px] leading-5 text-zinc-300">
              {prompt}
            </pre>
          </section>
        ) : null}

        <section className="rounded-lg border border-zinc-800 bg-zinc-900 px-4 py-3">
          <h2 className="text-sm font-medium text-zinc-200">Agent status</h2>
          <dl className="mt-2 space-y-1.5 text-xs">
            <div className="flex items-center justify-between">
              <dt className="text-zinc-400">Local model</dt>
              <dd className="flex items-center gap-1.5 text-zinc-200">
                <StatusDot color="bg-emerald-400" />
                Ready
              </dd>
            </div>
            <div className="flex items-center justify-between">
              <dt className="text-zinc-400">Security layer</dt>
              <dd className="flex items-center gap-1.5 text-zinc-200">
                <StatusDot color="bg-emerald-400" />
                Active
              </dd>
            </div>
          </dl>

          <h3 className="mt-4 text-xs font-medium text-zinc-400">Granted capabilities</h3>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {ALLOWED_CAPABILITIES.map((cap) => (
              <span
                key={cap}
                className="rounded border border-zinc-700 bg-zinc-800 px-1.5 py-0.5 text-[11px] font-medium text-zinc-300"
              >
                {cap}
              </span>
            ))}
          </div>
        </section>

        <section className="rounded-lg border border-zinc-800 bg-zinc-900 px-4 py-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-medium text-zinc-200">Activity</h2>
            <button
              type="button"
              onClick={clear}
              className="text-xs text-zinc-400 transition hover:text-zinc-200 focus:outline-none focus:ring-2 focus:ring-zinc-600 rounded"
            >
              Clear
            </button>
          </div>

          <ul className="mt-2 space-y-2">
            {entries.length === 0 ? (
              <li className="rounded-md border border-dashed border-zinc-700 bg-zinc-950 px-3 py-4 text-sm text-zinc-500">
                No actions yet — enter a task goal and press Run.
              </li>
            ) : (
              entries.map((entry) => {
                const styles = STATUS_STYLES[entry.status];
                return (
                  <li
                    key={entry.id}
                    className="rounded-md border border-zinc-800 bg-zinc-950 px-3 py-2"
                  >
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-[11px] text-zinc-500">{entry.id}</span>
                      <span className="font-mono text-[11px] text-zinc-500">{entry.time}</span>
                      <span
                        className={`ml-auto inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-semibold ring-1 ${styles.badge}`}
                      >
                        <StatusDot color={styles.dot} />
                        {entry.status}
                      </span>
                    </div>
                    <p className="mt-1.5 font-mono text-xs text-zinc-200">{entry.action}</p>
                    <div className="mt-1.5 flex items-center gap-2">
                      <span className="rounded border border-zinc-700 bg-zinc-800 px-1.5 py-0.5 text-[10px] font-medium text-zinc-400">
                        {entry.capability}
                      </span>
                      <span className="text-[11px] text-zinc-500">{entry.note}</span>
                    </div>
                  </li>
                );
              })
            )}
          </ul>
        </section>

        <section className="rounded-lg border border-zinc-800 bg-zinc-900 px-4 py-3">
          <h2 className="text-sm font-medium text-zinc-200">Restricted</h2>
          <p className="mt-1 text-xs text-zinc-500">
            These capabilities are never granted implicitly.
          </p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {RESTRICTED_CAPABILITIES.map((cap) => (
              <span
                key={cap}
                className="rounded border border-zinc-800 bg-zinc-950 px-1.5 py-0.5 text-[11px] text-zinc-600 line-through"
              >
                {cap}
              </span>
            ))}
          </div>
        </section>
      </main>

      <footer className="border-t border-zinc-800 px-4 py-2 text-center text-[11px] text-zinc-500">
        All processing stays on this device.
      </footer>
    </div>
  );
}

export default App;

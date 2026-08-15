import React, { useState } from 'react';

import { classifyPromptMode } from '../content/extraction-router';
import { ContentUnderstandingPanel } from './ContentUnderstandingPanel';
import { useAgentActions } from './useAgentActions';

type ActionStatus = 'PROPOSED' | 'APPROVED' | 'PARTIAL' | 'BLOCKED';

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

const RESTRICTED_CAPABILITIES: Capability[] = ['UPLOAD', 'PAYMENT', 'FILE_READ'];
const STATUS_STYLES: Record<ActionStatus, { badge: string; dot: string }> = {
  PROPOSED: {
    badge: 'bg-amber-400/10 text-amber-300 ring-amber-400/30',
    dot: 'bg-amber-400',
  },
  APPROVED: {
    badge: 'bg-emerald-400/10 text-emerald-300 ring-emerald-400/30',
    dot: 'bg-emerald-400',
  },
  PARTIAL: {
    badge: 'bg-sky-400/10 text-sky-300 ring-sky-400/30',
    dot: 'bg-sky-400',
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

function modelRecoveryHint(error?: string): string | null {
  if (!error) return null;
  const normalized = error.toLocaleLowerCase();
  if (normalized.includes('webgpu') || normalized.includes('gpu adapter')) {
    return 'Enable Chrome hardware acceleration, restart Chrome, and confirm WebGPU is enabled on chrome://gpu.';
  }
  if (/out of memory|device lost|allocation|insufficient memory|oom/.test(normalized)) {
    return 'Close GPU-heavy tabs, restart Chrome, and use the high-performance/discrete GPU if available. The Qwen3-4B model needs about 4.5 GB of GPU memory.';
  }
  if (/fetch|network|http\s+\d|huggingface|failed to load resource/.test(normalized)) {
    return 'Check internet access to Hugging Face, temporarily disable network blockers/VPN rules, and retry the model download.';
  }
  if (/indexeddb|cache|integrity|corrupt/.test(normalized)) {
    return 'The cached model may be incomplete. Clear the extension’s IndexedDB/site data, reload the unpacked extension, and download the model again.';
  }
  return 'Reload the unpacked extension and retry once. The console error now includes the exact redacted worker/model cause instead of [object Object].';
}

function App() {
  const [goal, setGoal] = useState('');
  const { entries, prompt, promptDetails, contentResult, planSource, flow, busy, modelState, setupModel, selectModel, modelOptions, selectedModelId, run, clear } = useAgentActions();
  const modelBusy = modelState.status === 'checking' || modelState.status === 'downloading' || modelState.status === 'initializing';
  const modelReady = modelState.status === 'ready';
  const recoveryHint = modelRecoveryHint(modelState.error);
  const contentPrompt = goal.trim().length > 0 && classifyPromptMode(goal) === 'CONTENT';
  const contentMode = contentResult !== null;
  const canRun = (modelReady || contentPrompt) && !busy && goal.trim().length > 0;
  const flowSteps = contentMode
    ? [
        ['Observe', ['observing']],
        ['Understand', ['understanding']],
        ['Display', ['completed']],
      ] as const
    : [
        ['Observe', ['observing']],
        ['Understand', ['understanding']],
        ['Plan', ['planning']],
        ['Propose', ['proposing', 'generating']],
        ['Validate', ['validating', 'verifying']],
        ['Authorize', ['authorizing', 'committing']],
        ['Execute', ['executing']],
        ['Re-observe', ['reobserving']],
        ['Finish', ['completed', 'partial', 'blocked']],
      ] as const;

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
        <section className={`rounded-lg border px-4 py-3 ${modelReady ? 'border-emerald-400/20 bg-emerald-400/5' : 'border-amber-400/20 bg-zinc-900'}`}>
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-medium text-zinc-200">Local model setup</h2>
              <label htmlFor="model-select" className="mt-2 block text-xs text-zinc-500">Model</label>
              <select
                id="model-select"
                value={selectedModelId}
                onChange={(event) => void selectModel(event.target.value)}
                disabled={modelBusy}
                className="mt-1 w-full rounded-md border border-zinc-700 bg-zinc-950 px-2 py-1.5 text-xs text-zinc-100 focus:border-emerald-400/60 focus:outline-none disabled:cursor-not-allowed disabled:opacity-60"
              >
                {modelOptions.map((option) => (
                  <option key={option.modelId} value={option.modelId}>
                    {option.label} · ~{Math.round(option.vramRequiredMb)} MB VRAM
                  </option>
                ))}
              </select>
              <p className="mt-1 text-[11px] text-zinc-500">
                {modelOptions.find((option) => option.modelId === selectedModelId)?.description ?? ''}
              </p>
            </div>
            <span className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ring-1 ${
              modelReady
                ? 'bg-emerald-400/10 text-emerald-300 ring-emerald-400/30'
                : modelState.status === 'error' || modelState.status === 'unsupported'
                  ? 'bg-red-400/10 text-red-300 ring-red-400/30'
                  : 'bg-amber-400/10 text-amber-300 ring-amber-400/30'
            }`}>
              {modelState.status.toUpperCase()}
            </span>
          </div>
          <p className="mt-3 text-xs text-zinc-400">{modelState.error ?? modelState.message}</p>
          {recoveryHint ? <p className="mt-2 text-[11px] leading-4 text-amber-300/80">Recovery: {recoveryHint}</p> : null}
          {modelBusy ? (
            <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-zinc-800">
              <div
                className="h-full rounded-full bg-emerald-400 transition-all"
                style={{ width: `${Math.max(2, Math.round(modelState.progress * 100))}%` }}
              />
            </div>
          ) : null}
          {!modelReady && modelState.status !== 'unsupported' ? (
            <button
              type="button"
              onClick={() => void setupModel()}
              disabled={modelBusy}
              className="mt-3 inline-flex w-full items-center justify-center rounded-md bg-emerald-400 px-3 py-2 text-sm font-semibold text-zinc-950 transition hover:bg-emerald-300 disabled:cursor-not-allowed disabled:bg-zinc-700 disabled:text-zinc-400"
            >
              {modelBusy ? 'Preparing local model…' : modelState.status === 'error' ? 'Retry model setup' : 'Download and prepare model'}
            </button>
          ) : null}
          <p className="mt-2 text-[11px] text-zinc-600">The executable WASM ships with AegisWeb. Model weights are downloaded once and cached in IndexedDB.</p>
        </section>

        <ContentUnderstandingPanel />

        <section className="rounded-lg border border-zinc-800 bg-zinc-900 px-4 py-3">
          <div className="rounded-md border border-emerald-400/20 bg-emerald-400/5 px-3 py-2.5">
            <div className="flex items-center gap-2 text-sm font-medium text-emerald-300">
              <StatusDot color="bg-emerald-400" />
              Current webpage selected automatically
            </div>
            <p className="mt-1 text-xs leading-5 text-zinc-500">
              AegisWeb uses the active browser tab when you start the task. You do not need to copy or provide its URL.
            </p>
          </div>

          <label htmlFor="goal" className="mt-3 block text-sm font-medium text-zinc-200">
            Task prompt <span className="font-normal text-zinc-500">(describe the complete task in one instruction)</span>
          </label>
          <textarea
            id="goal"
            placeholder="Example: Send a short project update email to person@example.com saying the release is ready."
            value={goal}
            onChange={(event) => setGoal(event.target.value)}
            className="mt-2 min-h-24 w-full resize-y rounded-md border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm leading-5 text-zinc-100 placeholder:text-zinc-500 focus:border-emerald-400/60 focus:outline-none focus:ring-1 focus:ring-emerald-400/40"
          />
          <p className="mt-2 text-xs text-zinc-500">
            The active webpage is captured automatically when the run starts. The local workflow reads that page, derives structured email/form context, and executes guarded actions. Include exact values, or explicitly request sample data. Passwords, payment data, OTPs, secrets, and file uploads are never generated.
          </p>

          {!modelReady && !contentPrompt ? (
            <p className="mt-2 rounded-md border border-amber-400/20 bg-amber-400/5 px-3 py-2 text-xs text-amber-300">
              Prepare the local model first. AegisWeb requires the local SLM for browser-action planning and for content understanding. Read-only page filtering still works when you just want the deterministic content display.
            </p>
          ) : null}

          <button
            type="button"
            onClick={() => void run({ goal })}
            disabled={!canRun}
            className="mt-3 inline-flex w-full items-center justify-center gap-1.5 rounded-md bg-emerald-400 px-3 py-2 text-sm font-semibold text-zinc-950 transition hover:bg-emerald-300 focus:outline-none focus:ring-2 focus:ring-emerald-400/40 disabled:cursor-not-allowed disabled:bg-zinc-700 disabled:text-zinc-400"
          >
            {busy ? 'Analyzing and running…' : 'Analyze prompt and run'}
          </button>
        </section>

        <section className="rounded-lg border border-zinc-800 bg-zinc-900 px-4 py-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-medium text-zinc-200">{contentMode ? 'Content-display flow' : 'Prompt → SLM → browser flow'}</h2>
            <span className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ring-1 ${
              flow.stage === 'blocked'
                ? 'bg-red-400/10 text-red-300 ring-red-400/30'
                : flow.stage === 'partial'
                  ? 'bg-sky-400/10 text-sky-300 ring-sky-400/30'
                  : flow.stage === 'completed'
                  ? 'bg-emerald-400/10 text-emerald-300 ring-emerald-400/30'
                  : busy
                    ? 'bg-sky-400/10 text-sky-300 ring-sky-400/30'
                    : 'bg-zinc-800 text-zinc-400 ring-zinc-700'
            }`}>
              {flow.stage.toUpperCase()}
            </span>
          </div>
          <div className={`mt-3 grid gap-1 ${contentMode ? 'grid-cols-3' : 'grid-cols-4 sm:grid-cols-8'}`}>
            {flowSteps.map(([label, stages], index) => {
              const active = (stages as readonly string[]).includes(flow.stage);
              const terminal = flow.stage === 'completed' || flow.stage === 'partial' || flow.stage === 'blocked';
              return (
                <div key={label} className="min-w-0 text-center">
                  <div className={`mx-auto h-1.5 rounded-full ${active ? (flow.stage === 'blocked' ? 'bg-red-400' : flow.stage === 'partial' ? 'bg-sky-400' : 'bg-emerald-400') : terminal && index < flowSteps.length - 1 ? 'bg-emerald-400/40' : 'bg-zinc-700'}`} />
                  <span className={`mt-1 block truncate text-[9px] ${active ? 'text-zinc-200' : 'text-zinc-600'}`}>{label}</span>
                </div>
              );
            })}
          </div>
          <p className="mt-3 text-xs font-medium text-zinc-200">{flow.label}</p>
          <p className="mt-1 text-xs leading-5 text-zinc-500">{flow.detail}</p>
        </section>

        {contentResult ? (
          <section className="rounded-lg border border-sky-400/20 bg-zinc-900 px-4 py-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-medium text-zinc-200">Filtered page content</h2>
              <span className={`rounded border px-1.5 py-0.5 text-[10px] font-medium ${
                contentResult.filter.filtered
                  ? 'border-emerald-400/30 bg-emerald-400/10 text-emerald-300'
                  : 'border-sky-400/30 bg-sky-400/10 text-sky-300'
              }`}>
                {contentResult.filter.filtered ? 'FILTERED' : 'FULL CONTENT'}
              </span>
            </div>
            <p className="mt-1 text-xs text-zinc-500">
              {contentResult.snapshot.title} — {contentResult.filter.blocks.length} of {contentResult.snapshot.blocks.length} block(s)
              {contentResult.filter.reason ? ` · ${contentResult.filter.reason}` : ''}
            </p>
            <div
              className="mt-2 max-h-96 overflow-auto whitespace-pre-wrap break-words rounded-md border border-zinc-800 bg-zinc-950 p-3 text-xs leading-5 text-zinc-300"
              aria-label="Filtered page content"
            >
              {contentResult.displayText}
            </div>
          </section>
        ) : null}

        {prompt ? (
          <section className={`rounded-lg border bg-zinc-900 px-4 py-3 ${planSource === 'deterministic-fallback' ? 'border-amber-400/20' : 'border-emerald-400/20'}`}>
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-medium text-zinc-200">Agent execution plan</h2>
              <span className={`rounded border px-1.5 py-0.5 text-[10px] font-medium ${
                planSource === 'deterministic-fallback'
                  ? 'border-amber-400/30 bg-amber-400/10 text-amber-300'
                  : planSource === 'slm-repair'
                    ? 'border-sky-400/30 bg-sky-400/10 text-sky-300'
                    : 'border-emerald-400/30 bg-emerald-400/10 text-emerald-300'
              }`}>
                {planSource === 'deterministic-fallback' ? 'SAFE RECOVERY' : planSource === 'slm-repair' ? 'SLM REPAIRED' : 'SLM VALIDATED'}
              </span>
            </div>
            <p className="mt-1 text-xs text-zinc-500">
              The active page determines the workflow. SLM plans and validated DOM-grounded recovery plans use the same capability gate, browser executor, and fresh-page verification pipeline.
            </p>
            <pre className="mt-2 max-h-72 overflow-auto whitespace-pre-wrap break-words rounded-md border border-zinc-800 bg-zinc-950 p-3 font-mono text-[11px] leading-5 text-zinc-300">
              {prompt}
            </pre>
            {promptDetails ? (
              <details className="mt-2 rounded-md border border-zinc-800 bg-zinc-950">
                <summary className="cursor-pointer px-3 py-2 text-xs text-zinc-400">Developer details: raw SLM prompts and validated plan</summary>
                <pre className="max-h-80 overflow-auto whitespace-pre-wrap break-words border-t border-zinc-800 p-3 font-mono text-[10px] leading-4 text-zinc-500">
                  {promptDetails}
                </pre>
              </details>
            ) : null}
          </section>
        ) : null}

        <section className="rounded-lg border border-zinc-800 bg-zinc-900 px-4 py-3">
          <h2 className="text-sm font-medium text-zinc-200">Agent status</h2>
          <dl className="mt-2 space-y-1.5 text-xs">
            <div className="flex items-center justify-between">
              <dt className="text-zinc-400">Local model</dt>
              <dd className="flex items-center gap-1.5 text-zinc-200">
                <StatusDot color={modelReady ? 'bg-emerald-400' : modelState.status === 'error' ? 'bg-red-400' : 'bg-amber-400'} />
                {modelReady ? 'Ready' : modelState.status}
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

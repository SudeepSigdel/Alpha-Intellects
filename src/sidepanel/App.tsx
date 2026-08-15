import React, { useEffect, useRef, useState } from 'react';

import { classifyPromptMode } from '../content/extraction-router';
import { ContentUnderstandingPanel } from './ContentUnderstandingPanel';
import { useAgentActions } from './useAgentActions';
import { useVoiceTaskInput } from './voice';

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

function modelRecoveryHint(error?: string | null): string | null {
  if (!error) return null;
  if (error.includes('WebGPU is not supported')) {
    return 'WebGPU requires Chrome 113+ with hardware acceleration enabled (chrome://settings/system).';
  }
  if (error.includes('Insufficient VRAM') || error.includes('exceeds safe limit')) {
    return 'Switch to Qwen 0.6B (1.4 GB) or close background tabs to free GPU memory.';
  }
  if (error.includes('download failed') || error.includes('network') || error.includes('fetch')) {
    return 'Check your network connection. Cached shards will resume automatically.';
  }
  if (error.includes('shader') || error.includes('pipeline')) {
    return 'WebGPU device lost. Reload the extension to reset the WebGPU context.';
  }
  return 'Try switching to a smaller model or reloading the extension.';
}

function formatVramMb(mb: number): string {
  if (mb >= 1024) {
    return `${(mb / 1024).toFixed(1)} GB`;
  }
  return `${mb} MB`;
}

function parseModelProgressDetail(message: string): { title: string; subtitle: string } {
  if (!message) {
    return { title: 'Preparing local model…', subtitle: 'Initializing local runtime.' };
  }
  if (message.includes('Loading model from cache') || message.includes('cache')) {
    return { title: 'Loading model from local cache…', subtitle: 'Restoring weights from IndexedDB.' };
  }
  if (message.includes('Fetching') || message.includes('downloading') || message.includes('fetched')) {
    const match = message.match(/(\d+MB fetched[^\.]*)/i);
    return {
      title: 'Downloading model weights…',
      subtitle: match ? match[1] : 'Populating local parameter cache.',
    };
  }
  if (message.includes('Loading model') || message.includes('Initializing')) {
    return { title: 'Initializing WebGPU shaders…', subtitle: message };
  }
  return { title: 'Preparing local model…', subtitle: message };
}

function App() {
  const [goal, setGoal] = useState('');
  const [isModelMenuOpen, setIsModelMenuOpen] = useState(false);
  const modelMenuRef = useRef<HTMLDivElement | null>(null);
  const goalTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const { entries, prompt, promptDetails, contentResult, planSource, flow, busy, modelState, setupModel, selectModel, modelOptions, selectedModelId, run, clear } = useAgentActions();
  const modelBusy = modelState.status === 'checking' || modelState.status === 'downloading' || modelState.status === 'initializing';
  const modelReady = modelState.status === 'ready';
  const recoveryHint = modelRecoveryHint(modelState.error);
  const selectedModelOption = modelOptions.find((option) => option.modelId === selectedModelId);
  const progressInfo = parseModelProgressDetail(modelState.message);
  const contentPrompt = goal.trim().length > 0 && classifyPromptMode(goal) === 'CONTENT';
  const contentMode = contentResult !== null;
  const voice = useVoiceTaskInput({
    value: goal,
    onChange: setGoal,
    textareaRef: goalTextareaRef,
    disabled: busy,
  });
  const voiceListening = voice.state.status === 'listening';
  const voiceRequestingPermission = voice.state.status === 'requesting-permission';
  const voiceActive = voiceListening || voiceRequestingPermission || voice.state.status === 'processing';
  const voiceCanStart = voice.state.status === 'ready' || voice.state.status === 'error' || voice.state.status === 'permission-denied';
  const canRun = (modelReady || contentPrompt) && !busy && !voiceActive && goal.trim().length > 0;

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (modelMenuRef.current && !modelMenuRef.current.contains(event.target as Node)) {
        setIsModelMenuOpen(false);
      }
    }
    if (isModelMenuOpen) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [isModelMenuOpen]);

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
      <header className="border-b border-zinc-800/80 px-4 py-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <h1 className="text-base font-semibold tracking-tight text-zinc-100">AegisWeb</h1>
            <span className="rounded bg-zinc-800/90 px-1.5 py-0.5 text-[10px] font-mono text-zinc-400">v0.1.0</span>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/30 bg-emerald-400/10 px-2 py-0.5 text-[11px] font-medium text-emerald-300 shadow-sm">
            <StatusDot color="bg-emerald-400" />
            Zero-Trust Local
          </span>
        </div>
      </header>

      <main className="flex flex-1 flex-col gap-3 overflow-y-auto p-3.5">
        {/* Content Understanding Feature Panel */}
        <ContentUnderstandingPanel />

        {/* Active Page Indicator Chip */}
        <div className="flex items-center justify-between rounded-lg border border-emerald-400/20 bg-emerald-400/5 px-3 py-1.5 text-xs text-emerald-300">
          <div className="flex items-center gap-2 font-medium">
            <StatusDot color="bg-emerald-400" />
            <span>Active Webpage Auto-Targeted</span>
          </div>
          <span className="text-[10px] text-zinc-400">Context captured at run</span>
        </div>

        {/* Unified Task Prompt & Local SLM Controller Card */}
        <section className="rounded-xl border border-zinc-800/90 bg-zinc-900/90 p-3 shadow-lg">
          <div className="flex items-center justify-between">
            <label htmlFor="goal" className="block text-xs font-semibold uppercase tracking-wider text-zinc-400">
              Task Prompt
            </label>
            <span className="text-[10px] text-zinc-400">English dictation supported</span>
          </div>

          <div className="relative mt-2 rounded-xl border border-zinc-700/80 bg-zinc-950 p-3 shadow-inner transition-all focus-within:border-emerald-400/60 focus-within:ring-1 focus-within:ring-emerald-400/30">
            <textarea
              ref={goalTextareaRef}
              id="goal"
              placeholder="Ask anything, describe your task... Example: Send a short project update email saying the release is ready."
              value={goal}
              onChange={(event) => setGoal(event.target.value)}
              onKeyDown={(event) => {
                if ((event.metaKey || event.ctrlKey) && event.key === 'Enter' && canRun) {
                  event.preventDefault();
                  void run({ goal });
                }
              }}
              readOnly={voiceActive}
              aria-describedby="voice-input-status"
              className="min-h-24 w-full resize-none bg-transparent text-sm leading-5 text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-0"
            />

            {/* Bottom Toolbar inside the Task Prompt Box */}
            <div className="relative mt-2 flex items-center justify-between gap-2 border-t border-zinc-800/80 pt-2.5">
              {/* Left Side: Custom Model Selector Pill */}
              <div className="relative flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setIsModelMenuOpen(true)}
                  disabled={modelBusy}
                  aria-expanded={isModelMenuOpen}
                  aria-haspopup="dialog"
                  className="flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-900/90 px-2.5 py-1.5 text-xs text-zinc-200 shadow-sm transition hover:border-zinc-700 hover:bg-zinc-800 focus:outline-none focus:ring-1 focus:ring-emerald-400/40 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  <StatusDot color={modelReady ? 'bg-emerald-400' : modelBusy ? 'bg-amber-400' : 'bg-zinc-500'} />
                  <span className="font-medium text-zinc-100 whitespace-nowrap">{selectedModelOption?.label ?? 'Select model'}</span>
                  <span className="shrink-0 rounded bg-zinc-800 px-1 py-0.5 text-[9px] font-mono text-zinc-400">
                    {selectedModelOption ? formatVramMb(selectedModelOption.vramRequiredMb) : ''}
                  </span>
                  <svg
                    className="h-3 w-3 shrink-0 text-zinc-400"
                    viewBox="0 0 20 20"
                    fill="currentColor"
                  >
                    <path fillRule="evenodd" d="M5.23 7.21a.75.75 0 011.06.02L10 11.168l3.71-3.938a.75.75 0 111.08 1.04l-4.25 4.5a.75.75 0 01-1.08 0l-4.25-4.5a.75.75 0 01.02-1.06z" clipRule="evenodd" />
                  </svg>
                </button>

                {!modelReady && modelState.status !== 'unsupported' && !modelBusy ? (
                  <button
                    type="button"
                    onClick={() => void setupModel()}
                    className="inline-flex items-center gap-1 rounded-lg border border-emerald-400/30 bg-emerald-400/10 px-2.5 py-1.5 text-xs font-medium text-emerald-300 transition hover:bg-emerald-400/20"
                  >
                    {modelState.status === 'error' ? 'Retry model' : 'Prepare model'}
                  </button>
                ) : null}
              </div>

              {/* Right Side: Mic Button & Submit Arrow Button */}
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => (voiceListening ? voice.stopListening() : void voice.startListening())}
                  disabled={busy || voiceRequestingPermission || voice.state.status === 'processing' || (!voiceListening && !voiceCanStart)}
                  aria-label={voiceListening ? 'Stop voice input' : 'Start voice input (English)'}
                  aria-pressed={voiceListening}
                  title={
                    voiceListening
                      ? 'Listening… Click to finish'
                      : voiceRequestingPermission
                        ? 'Waiting for microphone permission…'
                        : voice.state.status === 'permission-denied'
                          ? 'Microphone permission denied (click to retry)'
                          : 'Start voice input (English)'
                  }
                  className={`relative inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border transition-all duration-150 focus:outline-none focus:ring-2 focus:ring-emerald-400/40 disabled:cursor-not-allowed disabled:border-zinc-800 disabled:bg-zinc-900/60 disabled:text-zinc-600 ${
                    voiceListening
                      ? 'border-red-500/60 bg-red-500/20 text-red-300 shadow-sm shadow-red-500/20 hover:bg-red-500/30'
                      : voiceRequestingPermission || voice.state.status === 'processing'
                        ? 'border-amber-400/60 bg-amber-400/20 text-amber-300 animate-pulse'
                        : voice.state.status === 'permission-denied'
                          ? 'border-amber-500/50 bg-amber-500/10 text-amber-400 hover:bg-amber-500/20'
                          : 'border-zinc-700/80 bg-zinc-800/80 text-zinc-300 hover:border-emerald-400/60 hover:bg-emerald-500/10 hover:text-emerald-300'
                  }`}
                >
                  {voiceListening ? (
                    <>
                      <span className="absolute -inset-1 animate-ping rounded-lg bg-red-500/20" aria-hidden="true" />
                      <div className="flex h-3.5 items-center gap-0.5">
                        <span className="h-2 w-0.5 animate-pulse rounded-full bg-red-300" />
                        <span className="h-3.5 w-0.5 animate-pulse rounded-full bg-red-200" />
                        <span className="h-1.5 w-0.5 animate-pulse rounded-full bg-red-300" />
                      </div>
                    </>
                  ) : (
                    <svg
                      aria-hidden="true"
                      viewBox="0 0 24 24"
                      className="relative h-4 w-4 fill-none stroke-current"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <rect x="9" y="3" width="6" height="11" rx="3" />
                      <path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M9 21h6" />
                    </svg>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => void run({ goal })}
                  disabled={!canRun}
                  aria-label="Analyze prompt and run"
                  title={
                    !modelReady && !contentPrompt
                      ? 'Prepare the local model first'
                      : busy
                        ? 'Analyzing and running…'
                        : 'Analyze prompt and run (Cmd+Enter)'
                  }
                  className={`inline-flex h-8 w-8 items-center justify-center rounded-lg font-semibold shadow-sm transition-all focus:outline-none focus:ring-2 focus:ring-emerald-400/40 disabled:cursor-not-allowed ${
                    canRun
                      ? 'scale-100 bg-emerald-400 text-zinc-950 shadow-md shadow-emerald-400/20 hover:bg-emerald-300 active:scale-95'
                      : 'border border-zinc-700/50 bg-zinc-800/90 text-zinc-600'
                  }`}
                >
                  {busy ? (
                    <svg className="h-4 w-4 animate-spin text-zinc-950" viewBox="0 0 24 24" fill="none">
                      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                    </svg>
                  ) : (
                    <svg className="h-4 w-4 fill-none stroke-current" viewBox="0 0 24 24" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M5 12h14M12 5l7 7-7 7" />
                    </svg>
                  )}
                </button>
              </div>
            </div>
          </div>

          {/* Clean Formatted Model Download / Preparation Progress Card */}
          {modelBusy ? (
            <div className="mt-2.5 rounded-lg border border-emerald-500/20 bg-emerald-500/5 p-2.5">
              <div className="flex items-center justify-between text-xs font-medium text-emerald-300">
                <span className="flex items-center gap-1.5">
                  <span className="relative flex h-2 w-2">
                    <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
                    <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-400" />
                  </span>
                  {progressInfo.title}
                </span>
                <span className="font-mono text-[11px] font-semibold text-emerald-400">
                  {Math.max(1, Math.round(modelState.progress * 100))}%
                </span>
              </div>
              <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-zinc-800">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-emerald-500 to-emerald-300 transition-all duration-300"
                  style={{ width: `${Math.max(2, Math.round(modelState.progress * 100))}%` }}
                />
              </div>
              <p className="mt-1.5 text-[10px] leading-tight text-zinc-400 line-clamp-1">
                {progressInfo.subtitle}
              </p>
            </div>
          ) : null}

          {/* Model error / recovery information */}
          {modelState.error ? (
            <div className="mt-2 rounded-lg border border-red-500/20 bg-red-500/5 p-2.5 text-xs text-red-300">
              <p className="font-semibold text-red-200">Model setup issue</p>
              <p className="mt-0.5 text-[11px] text-red-300/90">{modelState.error}</p>
              {recoveryHint ? (
                <p className="mt-1.5 border-t border-red-500/20 pt-1.5 text-[10px] text-amber-300/90">
                  Recovery: {recoveryHint}
                </p>
              ) : null}
            </div>
          ) : null}

          {/* Voice Alerts & Permissions */}
          {voice.state.status === 'downloadable' ? (
            <div className="mt-2 flex items-center justify-between rounded-lg border border-sky-400/30 bg-sky-400/10 px-3 py-2 text-xs">
              <span className="text-sky-300">Offline English speech pack required.</span>
              <button
                type="button"
                onClick={() => void voice.installLanguage()}
                className="rounded bg-sky-400 px-2.5 py-1 text-[11px] font-semibold text-zinc-950 transition hover:bg-sky-300"
              >
                Download speech pack
              </button>
            </div>
          ) : null}

          {voiceActive ? (
            <div id="voice-input-status" aria-live="polite" className="mt-2 flex items-center gap-2 rounded-lg border border-emerald-400/20 bg-emerald-400/5 px-2.5 py-1.5 text-xs text-emerald-300">
              <span className="relative flex h-2 w-2">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
                <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-400" />
              </span>
              <span>{voiceListening ? 'Listening in English… Speak your task or click the mic button to finish.' : voice.state.message}</span>
            </div>
          ) : null}

          {voice.state.status === 'permission-denied' ? (
            <div className="mt-2 rounded-lg border border-amber-400/25 bg-amber-400/5 p-2.5 text-[11px] leading-4 text-amber-100/90">
              <div className="flex items-center gap-1.5 font-semibold text-amber-300">
                <span className="h-1.5 w-1.5 rounded-full bg-amber-400" />
                Microphone permission was denied
              </div>
              <p className="mt-1 text-zinc-400">
                Allow microphone access in Chrome Extension site settings and macOS Privacy settings, then retry.
              </p>
              <div className="mt-2 flex gap-2">
                <button
                  type="button"
                  onClick={() => void voice.openMicrophoneSettings()}
                  className="flex-1 rounded-md border border-amber-400/30 bg-amber-400/10 px-2 py-1.5 text-center font-semibold text-amber-300 transition hover:bg-amber-400/20"
                >
                  Open Chrome settings
                </button>
                <button
                  type="button"
                  onClick={() => void voice.startListening()}
                  disabled={busy}
                  className="flex-1 rounded-md border border-emerald-400/30 bg-emerald-400/10 px-2 py-1.5 text-center font-semibold text-emerald-300 transition hover:bg-emerald-400/20 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  Retry microphone
                </button>
              </div>
            </div>
          ) : null}

          {!modelReady && !contentPrompt ? (
            <p className="mt-2.5 rounded-md border border-amber-400/20 bg-amber-400/5 px-3 py-2 text-xs text-amber-300">
              Prepare the local model first. AegisWeb requires the local SLM for browser-action planning and for content understanding. Read-only page filtering still works when you just want the deterministic content display.
            </p>
          ) : null}

          <p className="mt-2.5 text-[11px] leading-4 text-zinc-400">
            AegisWeb reads page fields, derives form context, and executes guarded actions locally. Secrets, OTPs, and file uploads are never auto-generated.
          </p>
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

      {/* Senior-Designer Level Model Selection Modal Dialog */}
      {isModelMenuOpen ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="model-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-3.5 backdrop-blur-sm"
          onClick={() => setIsModelMenuOpen(false)}
        >
          <div
            className="w-full max-w-sm rounded-2xl border border-zinc-700/80 bg-zinc-900 p-4 shadow-2xl ring-1 ring-white/10"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-zinc-800 pb-3">
              <div>
                <h3 id="model-modal-title" className="text-sm font-semibold text-zinc-100">
                  Select Local SLM
                </h3>
                <p className="text-[11px] text-zinc-400">
                  100% private WebGPU inference on your local device
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsModelMenuOpen(false)}
                className="flex h-7 w-7 items-center justify-center rounded-lg text-zinc-400 transition hover:bg-zinc-800 hover:text-zinc-200"
                aria-label="Close dialog"
              >
                ✕
              </button>
            </div>

            <div className="mt-3 max-h-80 space-y-2 overflow-y-auto pr-1">
              {modelOptions.map((option) => {
                const isSelected = option.modelId === (modelState.modelId || selectedModelId);
                return (
                  <button
                    key={option.modelId}
                    type="button"
                    onClick={() => {
                      void selectModel(option.modelId);
                      setIsModelMenuOpen(false);
                    }}
                    disabled={modelBusy}
                    className={`flex w-full items-start gap-3 rounded-xl border p-3 text-left transition-all ${
                      isSelected
                        ? 'border-emerald-500/50 bg-emerald-500/10 shadow-sm shadow-emerald-500/10 ring-1 ring-emerald-500/30'
                        : 'border-zinc-800 bg-zinc-950/60 hover:border-zinc-700 hover:bg-zinc-800/60'
                    }`}
                  >
                    <div className="mt-0.5 shrink-0">
                      {isSelected ? (
                        <span className="flex h-4 w-4 items-center justify-center rounded-full bg-emerald-400 text-[10px] font-bold text-zinc-950">
                          ✓
                        </span>
                      ) : (
                        <span className="flex h-4 w-4 rounded-full border border-zinc-600" />
                      )}
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-1.5">
                        <span className={`text-xs font-semibold ${isSelected ? 'text-emerald-300' : 'text-zinc-200'}`}>
                          {option.label}
                        </span>
                        <span className="rounded bg-zinc-800 px-1.5 py-0.5 font-mono text-[10px] font-medium text-zinc-300">
                          {formatVramMb(option.vramRequiredMb)}
                        </span>
                      </div>
                      <p className="mt-1 text-[11px] leading-4 text-zinc-400">
                        {option.description}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="mt-3.5 border-t border-zinc-800 pt-3 text-center">
              <p className="text-[10px] text-zinc-400">
                Model weights are cached locally in your browser's IndexedDB.
              </p>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export default App;

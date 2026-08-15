import type { PageMode } from '../contracts/page-capability-schema';

export type AgentTraceLevel = 'DEBUG' | 'INFO' | 'WARN' | 'ERROR';

export type AgentTracePhase =
  | 'RUN'
  | 'PAGE_OBSERVATION'
  | 'DOM_EXTRACTION'
  | 'CAPABILITY_DETECTION'
  | 'SLM_PLANNING'
  | 'PLAN_VALIDATION'
  | 'PLAN_REPAIR'
  | 'PLAN_RECOVERY'
  | 'CONTENT_GENERATION'
  | 'CONTENT_EXTRACTION'
  | 'TARGET_RESOLUTION'
  | 'AUTHORIZATION'
  | 'BROWSER_EXECUTION'
  | 'FIELD_VERIFICATION'
  | 'SUBMISSION_READINESS'
  | 'COMMIT'
  | 'COMPLETE';

export type AgentTraceDetail = string | number | boolean | null;

export interface AgentTraceEvent {
  runId: string;
  sequence: number;
  timestamp: string;
  level: AgentTraceLevel;
  phase: AgentTracePhase;
  event: string;
  message: string;
  requestId?: string;
  snapshotId?: string;
  pageMode?: PageMode;
  targetId?: string;
  targetLabel?: string;
  actionType?: string;
  reasonCode?: string;
  durationMs?: number;
  details?: Record<string, AgentTraceDetail>;
}

export interface SerializedAgentErrorCause {
  name: string;
  code?: string;
  message: string;
}

export interface SerializedAgentError extends SerializedAgentErrorCause {
  causes: SerializedAgentErrorCause[];
}

export interface AgentTraceConsole {
  debug(message?: unknown, ...optionalParams: unknown[]): void;
  info(message?: unknown, ...optionalParams: unknown[]): void;
  warn(message?: unknown, ...optionalParams: unknown[]): void;
  error(message?: unknown, ...optionalParams: unknown[]): void;
}

export interface AgentTraceInput extends Omit<AgentTraceEvent, 'runId' | 'sequence' | 'timestamp'> {
  error?: unknown;
}

const MAX_TEXT_LENGTH = 500;
const MAX_ERROR_DEPTH = 6;
const SAFE_DETAIL_KEYS = new Set([
  'attempt', 'outcome', 'stepCount', 'fieldCount', 'commit', 'planSource', 'progress',
  'modelId', 'phase', 'expectedLength', 'retainedLength', 'generatedLength', 'retry',
  'allowed', 'status', 'elementCount', 'capabilityCount', 'completedFields', 'failedFields',
  'blockerCount', 'maximumSteps', 'stepIndex', 'responseKind', 'promptLength', 'promptPreview',
  'outputPreview', 'blockCount',
]);

function redactText(input: string): string {
  let value = input;
  value = value.replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, '[REDACTED_EMAIL]');
  value = value.replace(/\b(?:bearer\s+)?(?:sk|pk|api|token|secret|key)[-_][A-Za-z0-9._-]{8,}\b/gi, '[REDACTED_TOKEN]');
  value = value.replace(/\b(?:password|passcode|otp|token|secret|api[_ -]?key)\s*[:=]\s*[^\s,;]+/gi, '$1=[REDACTED]');
  value = value.replace(/\bhttps?:\/\/[^\s?#]+(?:[?#][^\s]*)?/gi, (url) => {
    try {
      const parsed = new URL(url);
      return parsed.origin;
    } catch {
      return '[REDACTED_URL]';
    }
  });
  value = value.replace(/(?:\/[A-Za-z0-9._-]+){3,}/g, '[REDACTED_PATH]');
  return value.length > MAX_TEXT_LENGTH ? `${value.slice(0, MAX_TEXT_LENGTH)}…` : value;
}

function readErrorPart(value: unknown): SerializedAgentErrorCause {
  if (value && typeof value === 'object') {
    const candidate = value as { name?: unknown; code?: unknown; message?: unknown; details?: unknown };
    const message = typeof candidate.message === 'string' ? candidate.message : 'Unknown error';
    const details = typeof candidate.details === 'string' ? candidate.details.trim() : '';
    return {
      name: typeof candidate.name === 'string' ? redactText(candidate.name) : 'Error',
      ...(typeof candidate.code === 'string' ? { code: redactText(candidate.code) } : {}),
      message: redactText(details && !message.includes(details) ? `${message}: ${details}` : message),
    };
  }
  return { name: 'Error', message: redactText(String(value)) };
}

export function serializeAgentError(error: unknown): SerializedAgentError {
  try {
    const root = readErrorPart(error);
    const causes: SerializedAgentErrorCause[] = [];
    const seen = new Set<unknown>();
    let current = error && typeof error === 'object' ? (error as { cause?: unknown }).cause : undefined;
    let depth = 0;
    while (current !== undefined && current !== null && depth < MAX_ERROR_DEPTH && !seen.has(current)) {
      seen.add(current);
      causes.push(readErrorPart(current));
      current = current && typeof current === 'object' ? (current as { cause?: unknown }).cause : undefined;
      depth += 1;
    }
    return { ...root, causes };
  } catch {
    return { name: 'Error', message: 'Error details could not be serialized safely.', causes: [] };
  }
}

function safeDetails(details: AgentTraceInput['details']): Record<string, AgentTraceDetail> | undefined {
  if (!details) return undefined;
  const output: Record<string, AgentTraceDetail> = {};
  for (const [key, value] of Object.entries(details)) {
    if (!SAFE_DETAIL_KEYS.has(key)) continue;
    output[key] = typeof value === 'string' ? redactText(value) : value;
  }
  return Object.keys(output).length > 0 ? output : undefined;
}

function safeOptional(value: string | undefined): string | undefined {
  return value === undefined ? undefined : redactText(value);
}

export class AgentTrace {
  private sequence = 0;

  constructor(
    readonly runId: string,
    private readonly sink: AgentTraceConsole = console,
    private readonly now: () => Date = () => new Date(),
  ) {}

  emit(input: AgentTraceInput): AgentTraceEvent {
    this.sequence += 1;
    const event: AgentTraceEvent = {
      runId: redactText(this.runId),
      sequence: this.sequence,
      timestamp: this.now().toISOString(),
      level: input.level,
      phase: input.phase,
      event: redactText(input.event),
      message: redactText(input.message),
      ...(safeOptional(input.requestId) ? { requestId: safeOptional(input.requestId) } : {}),
      ...(safeOptional(input.snapshotId) ? { snapshotId: safeOptional(input.snapshotId) } : {}),
      ...(input.pageMode ? { pageMode: input.pageMode } : {}),
      ...(safeOptional(input.targetId) ? { targetId: safeOptional(input.targetId) } : {}),
      ...(safeOptional(input.targetLabel) ? { targetLabel: safeOptional(input.targetLabel) } : {}),
      ...(safeOptional(input.actionType) ? { actionType: safeOptional(input.actionType) } : {}),
      ...(safeOptional(input.reasonCode) ? { reasonCode: safeOptional(input.reasonCode) } : {}),
      ...(typeof input.durationMs === 'number' ? { durationMs: Math.max(0, Math.round(input.durationMs)) } : {}),
      ...(safeDetails(input.details) ? { details: safeDetails(input.details) } : {}),
    };
    const error = input.error === undefined ? undefined : serializeAgentError(input.error);
    const prefix = `[AegisWeb][${event.runId}][${String(event.sequence).padStart(3, '0')}][${event.level}][${event.phase}] ${event.event}`;
    const payload = error ? { ...event, error } : event;
    const output = `${prefix} ${JSON.stringify(payload)}`;
    try {
      // Chrome's extension error page renders additional object arguments as
      // "[object Object]". Emit one JSON string so terminal setup/runtime
      // failures retain the safe reason code and complete redacted cause.
      if (input.level === 'ERROR') this.sink.error(output);
      else if (input.level === 'WARN') this.sink.warn(output);
      else if (input.level === 'INFO') this.sink.info(output);
      else this.sink.debug(output);
    } catch {
      // Diagnostics must never interrupt the browser workflow.
    }
    return event;
  }
}

export function createAgentTrace(prefix = 'run', sink?: AgentTraceConsole): AgentTrace {
  return new AgentTrace(`${prefix}-${Date.now()}-${Math.floor(Math.random() * 100_000)}`, sink);
}

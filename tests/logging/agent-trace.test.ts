import { describe, expect, it, vi } from 'vitest';

import { AgentTrace, serializeAgentError, type AgentTraceConsole } from '../../src/logging/agent-trace';

function sink(): AgentTraceConsole {
  return { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() };
}

describe('AgentTrace', () => {
  it('emits ordered structured events through the correct console methods', () => {
    const target = sink();
    const trace = new AgentTrace('run-1', target, () => new Date('2026-08-15T02:00:00.000Z'));
    const first = trace.emit({ level: 'INFO', phase: 'RUN', event: 'RUN_STARTED', message: 'Run started.' });
    const second = trace.emit({ level: 'WARN', phase: 'PLAN_REPAIR', event: 'PLAN_REJECTED', message: 'Repair rejected.' });

    expect(first.sequence).toBe(1);
    expect(second.sequence).toBe(2);
    expect(target.info).toHaveBeenCalledWith(expect.stringContaining('[001][INFO][RUN] RUN_STARTED'));
    expect(target.warn).toHaveBeenCalledWith(expect.stringContaining('[002][WARN][PLAN_REPAIR] PLAN_REJECTED'));
    expect(vi.mocked(target.info).mock.calls[0]).toHaveLength(1);
    expect(vi.mocked(target.info).mock.calls[0][0]).toContain('"runId":"run-1"');
  });

  it('redacts sensitive strings and drops unapproved detail keys', () => {
    const target = sink();
    const trace = new AgentTrace('run-2', target);
    trace.emit({
      level: 'ERROR', phase: 'CONTENT_GENERATION', event: 'FAILED',
      message: 'Failed for person@example.com at https://example.com/path?token=secret',
      details: {
        generatedLength: 20,
        promptLength: 188,
        promptPreview: 'Target field: Message | Writing task: send a note to person@example.com',
        outputPreview: 'Hello person@example.com, thanks for your time.',
        rawPrompt: 'do not log me',
      } as Record<string, string | number>,
      error: new Error('password=hunter2 in /Users/example/private/project/file.ts'),
    });
    const serialized = JSON.stringify(vi.mocked(target.error).mock.calls[0]);

    expect(serialized).toContain('[REDACTED_EMAIL]');
    expect(serialized).not.toContain('person@example.com');
    expect(serialized).not.toContain('hunter2');
    expect(serialized).not.toContain('/Users/example');
    expect(serialized).not.toContain('?token=secret');
    expect(serialized).not.toContain('/path');
    expect(serialized).not.toContain('rawPrompt');
    expect(serialized).not.toContain('do not log me');
    expect(serialized).toContain('generatedLength');
    expect(serialized).toContain('promptLength');
    expect(serialized).toContain('promptPreview');
    expect(serialized).toContain('outputPreview');
  });

  it('serializes nested causes without throwing or retaining secrets', () => {
    const root = new Error('Inference failed for user@example.com', {
      cause: Object.assign(new Error('token=secret-value'), { code: 'MODEL_FAILURE' }),
    });
    const serialized = serializeAgentError(root);

    expect(serialized.causes).toHaveLength(1);
    expect(serialized.causes[0]).toMatchObject({ code: 'MODEL_FAILURE' });
    expect(JSON.stringify(serialized)).not.toContain('user@example.com');
    expect(JSON.stringify(serialized)).not.toContain('secret-value');
  });

  it('preserves redacted Aegis error details in the single console string', () => {
    const target = sink();
    const trace = new AgentTrace('model-setup', target);
    trace.emit({
      level: 'ERROR',
      phase: 'COMPLETE',
      event: 'MODEL_SETUP_FAILED',
      message: 'Local model setup failed.',
      error: {
        name: 'AegisError',
        code: 'MODEL_LOAD_FAILED',
        message: 'WebLLM model loading failed.',
        details: 'NetworkError while fetching https://example.com/model?token=secret',
      },
    });

    const output = String(vi.mocked(target.error).mock.calls[0][0]);
    expect(vi.mocked(target.error).mock.calls[0]).toHaveLength(1);
    expect(output).toContain('MODEL_LOAD_FAILED');
    expect(output).toContain('NetworkError while fetching https://example.com');
    expect(output).not.toContain('?token=secret');
    expect(output).not.toContain('[object Object]');
  });

  it('never lets a broken console sink interrupt execution', () => {
    const broken = { debug: vi.fn(() => { throw new Error('sink'); }), info: vi.fn(), warn: vi.fn(), error: vi.fn() };
    const trace = new AgentTrace('run-3', broken);
    expect(() => trace.emit({ level: 'DEBUG', phase: 'RUN', event: 'TEST', message: 'test' })).not.toThrow();
  });
});

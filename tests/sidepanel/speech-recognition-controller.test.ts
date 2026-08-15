import { describe, expect, it, vi } from 'vitest';

import { requestMicrophoneAccess, SpeechRecognitionController } from '../../src/sidepanel/voice/SpeechRecognitionController';
import type {
  AegisSpeechRecognition,
  AegisSpeechRecognitionConstructor,
  AegisSpeechRecognitionErrorEvent,
  AegisSpeechRecognitionEvent,
  SpeechRecognitionWindow,
} from '../../src/sidepanel/voice/types';

class FakeRecognition extends EventTarget implements AegisSpeechRecognition {
  static availability = vi.fn(async () => 'available' as const);
  static installation = vi.fn(async () => true);
  static latest: FakeRecognition | null = null;

  lang = '';
  continuous = true;
  interimResults = false;
  maxAlternatives = 0;
  processLocally = false;
  onresult: ((event: AegisSpeechRecognitionEvent) => void) | null = null;
  onerror: ((event: AegisSpeechRecognitionErrorEvent) => void) | null = null;
  onend: (() => void) | null = null;
  start = vi.fn();
  stop = vi.fn();
  abort = vi.fn();

  constructor() {
    super();
    FakeRecognition.latest = this;
  }

  static available = FakeRecognition.availability;
  static install = FakeRecognition.installation;
}

function makeWindow(Constructor: AegisSpeechRecognitionConstructor | undefined, prefixed = false): SpeechRecognitionWindow {
  return (prefixed ? { webkitSpeechRecognition: Constructor } : { SpeechRecognition: Constructor }) as SpeechRecognitionWindow;
}

function makeResults(items: Array<{ transcript: string; final: boolean }>): SpeechRecognitionResultList {
  const values = items.map(({ transcript, final }) => ({
    0: { transcript, confidence: 1 },
    length: 1,
    isFinal: final,
    item(index: number) { return index === 0 ? this[0] : null; },
  })) as unknown as SpeechRecognitionResult[];
  return {
    ...values,
    length: values.length,
    item(index: number) { return values[index] ?? null; },
  } as SpeechRecognitionResultList;
}

describe('SpeechRecognitionController', () => {
  it('detects standard and prefixed constructors', () => {
    expect(new SpeechRecognitionController({ getWindow: () => makeWindow(FakeRecognition) }).supportsOnDeviceRecognition()).toBe(true);
    expect(new SpeechRecognitionController({ getWindow: () => makeWindow(FakeRecognition, true) }).supportsOnDeviceRecognition()).toBe(true);
  });

  it('reports unsupported when no constructor exists', async () => {
    const controller = new SpeechRecognitionController({ getWindow: () => makeWindow(undefined) });
    expect(controller.supportsOnDeviceRecognition()).toBe(false);
    await expect(controller.checkAvailability('en-US')).resolves.toBe('unavailable');
  });

  it('checks and installs only local language resources', async () => {
    FakeRecognition.availability.mockClear();
    FakeRecognition.installation.mockClear();
    const controller = new SpeechRecognitionController({ getWindow: () => makeWindow(FakeRecognition) });
    await expect(controller.checkAvailability('ne-NP')).resolves.toBe('available');
    await expect(controller.installLanguage('ne-NP')).resolves.toBe(true);
    expect(FakeRecognition.availability).toHaveBeenCalledWith({ langs: ['ne-NP'], processLocally: true });
    expect(FakeRecognition.installation).toHaveBeenCalledWith({ langs: ['ne-NP'], processLocally: true });
  });


  it('refuses recognition implementations that cannot guarantee local processing', () => {
    class RemoteOnlyRecognition extends EventTarget {
      static available = vi.fn(async () => 'available' as const);
      static install = vi.fn(async () => true);
      lang = '';
      continuous = false;
      interimResults = false;
      maxAlternatives = 1;
      onresult = null;
      onerror = null;
      onend = null;
      start() {}
      stop() {}
      abort() {}
    }
    const controller = new SpeechRecognitionController({
      getWindow: () => makeWindow(RemoteOnlyRecognition as unknown as AegisSpeechRecognitionConstructor),
    });
    expect(controller.supportsOnDeviceRecognition()).toBe(false);
    expect(() => controller.start('en-US', { onTranscript: vi.fn(), onError: vi.fn(), onEnd: vi.fn() })).toThrow(/unavailable/u);
  });

  it('returns language installation failures without starting recognition', async () => {
    FakeRecognition.installation.mockResolvedValueOnce(false);
    const controller = new SpeechRecognitionController({ getWindow: () => makeWindow(FakeRecognition) });
    await expect(controller.installLanguage('ne-NP')).resolves.toBe(false);
    expect(controller.isActive()).toBe(false);
  });

  it('configures recognition for local dictation and aggregates results', () => {
    const onTranscript = vi.fn();
    const onEnd = vi.fn();
    const controller = new SpeechRecognitionController({ getWindow: () => makeWindow(FakeRecognition) });
    controller.start('en-GB', { onTranscript, onError: vi.fn(), onEnd });

    const recognition = FakeRecognition.latest!;
    expect(recognition.lang).toBe('en-GB');
    expect(recognition.processLocally).toBe(true);
    expect(recognition.continuous).toBe(false);
    expect(recognition.interimResults).toBe(true);
    expect(recognition.maxAlternatives).toBe(1);
    expect(recognition.start).toHaveBeenCalledOnce();

    recognition.onresult?.({ results: makeResults([
      { transcript: 'Send the report', final: true },
      { transcript: ' tomorrow', final: false },
    ]), resultIndex: 0 } as AegisSpeechRecognitionEvent);
    expect(onTranscript).toHaveBeenCalledWith({ finalText: 'Send the report', interimText: ' tomorrow' });

    recognition.onend?.();
    expect(onEnd).toHaveBeenCalledOnce();
    expect(controller.isActive()).toBe(false);
  });

  it('forwards normalized recognition errors and supports stop and abort', () => {
    const onError = vi.fn();
    const controller = new SpeechRecognitionController({ getWindow: () => makeWindow(FakeRecognition) });
    controller.start('en-US', { onTranscript: vi.fn(), onError, onEnd: vi.fn() });
    const recognition = FakeRecognition.latest!;
    recognition.onerror?.({ error: 'not-allowed', message: 'denied' } as AegisSpeechRecognitionErrorEvent);
    expect(onError).toHaveBeenCalledWith(expect.objectContaining({ error: 'not-allowed' }));

    controller.stop();
    expect(recognition.stop).toHaveBeenCalledOnce();
    controller.abort();
    expect(recognition.abort).toHaveBeenCalledOnce();
    expect(controller.isActive()).toBe(false);
  });
});


describe('microphone permission preflight', () => {
  function fakeStream(stop = vi.fn()): MediaStream {
    return { getTracks: () => [{ stop }] } as unknown as MediaStream;
  }

  it('requests audio only and immediately releases the microphone track', async () => {
    const stop = vi.fn();
    const getUserMedia = vi.fn(async () => fakeStream(stop));
    await requestMicrophoneAccess({ mediaDevices: { getUserMedia } });
    expect(getUserMedia).toHaveBeenCalledWith({ audio: true, video: false });
    expect(stop).toHaveBeenCalledOnce();
  });

  it('maps denied browser or operating-system access', async () => {
    const getUserMedia = vi.fn(async () => { throw { name: 'NotAllowedError' }; });
    await expect(requestMicrophoneAccess({ mediaDevices: { getUserMedia } })).rejects.toMatchObject({
      name: 'MicrophoneAccessError',
      code: 'permission-denied',
    });
  });

  it('maps missing and unavailable input devices', async () => {
    const getUserMedia = vi.fn(async () => { throw { name: 'NotFoundError' }; });
    await expect(requestMicrophoneAccess({ mediaDevices: { getUserMedia } })).rejects.toMatchObject({
      code: 'microphone-unavailable',
    });
  });

  it('fails safely when media capture is unsupported', async () => {
    await expect(requestMicrophoneAccess({ mediaDevices: null })).rejects.toMatchObject({
      code: 'unsupported',
    });
  });
});

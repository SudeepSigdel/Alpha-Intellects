import type {
  AegisSpeechRecognition,
  AegisSpeechRecognitionConstructor,
  AegisSpeechRecognitionErrorEvent,
  AegisSpeechRecognitionEvent,
  OnDeviceSpeechAvailability,
  SpeechRecognitionWindow,
} from './types';

export interface SpeechTranscriptUpdate {
  finalText: string;
  interimText: string;
}

export interface SpeechRecognitionCallbacks {
  onTranscript(update: SpeechTranscriptUpdate): void;
  onError(error: AegisSpeechRecognitionErrorEvent): void;
  onEnd(): void;
}

export interface SpeechRecognitionControllerDependencies {
  getWindow?: () => SpeechRecognitionWindow | undefined;
}

function resolveConstructor(scope: SpeechRecognitionWindow | undefined): AegisSpeechRecognitionConstructor | null {
  return scope?.SpeechRecognition ?? scope?.webkitSpeechRecognition ?? null;
}

function collectTranscript(event: AegisSpeechRecognitionEvent): SpeechTranscriptUpdate {
  let finalText = '';
  let interimText = '';

  for (let index = 0; index < event.results.length; index += 1) {
    const result = event.results[index];
    const alternative = result?.[0];
    if (!alternative?.transcript) continue;
    if (result.isFinal) finalText += alternative.transcript;
    else interimText += alternative.transcript;
  }

  return { finalText, interimText };
}

export class SpeechRecognitionController {
  private readonly getWindow: () => SpeechRecognitionWindow | undefined;
  private recognition: AegisSpeechRecognition | null = null;

  constructor(dependencies: SpeechRecognitionControllerDependencies = {}) {
    this.getWindow = dependencies.getWindow ?? (() => (typeof window === 'undefined' ? undefined : window as SpeechRecognitionWindow));
  }

  getConstructor(): AegisSpeechRecognitionConstructor | null {
    return resolveConstructor(this.getWindow());
  }

  supportsOnDeviceRecognition(): boolean {
    const Constructor = this.getConstructor();
    if (!Constructor || typeof Constructor.available !== 'function' || typeof Constructor.install !== 'function') return false;
    try {
      const recognition = new Constructor();
      return 'processLocally' in recognition;
    } catch {
      return false;
    }
  }

  async checkAvailability(language: string): Promise<OnDeviceSpeechAvailability> {
    const Constructor = this.getConstructor();
    if (!Constructor || !this.supportsOnDeviceRecognition()) return 'unavailable';
    return Constructor.available({ langs: [language], processLocally: true });
  }

  async installLanguage(language: string): Promise<boolean> {
    const Constructor = this.getConstructor();
    if (!Constructor || !this.supportsOnDeviceRecognition()) return false;
    return Constructor.install({ langs: [language], processLocally: true });
  }

  start(language: string, callbacks: SpeechRecognitionCallbacks): void {
    if (this.recognition) throw new Error('A voice recognition session is already active.');
    const Constructor = this.getConstructor();
    if (!Constructor || !this.supportsOnDeviceRecognition()) {
      throw new Error('On-device speech recognition is unavailable.');
    }

    const recognition = new Constructor();
    if (!('processLocally' in recognition)) {
      throw new Error('This speech recognizer cannot guarantee local processing.');
    }

    recognition.lang = language;
    recognition.processLocally = true;
    recognition.continuous = false;
    recognition.interimResults = true;
    recognition.maxAlternatives = 1;
    recognition.onresult = (event) => callbacks.onTranscript(collectTranscript(event));
    recognition.onerror = (event) => callbacks.onError(event);
    recognition.onend = () => {
      if (this.recognition === recognition) this.recognition = null;
      callbacks.onEnd();
    };

    this.recognition = recognition;
    try {
      recognition.start();
    } catch (error) {
      this.recognition = null;
      recognition.onresult = null;
      recognition.onerror = null;
      recognition.onend = null;
      throw error;
    }
  }

  stop(): void {
    this.recognition?.stop();
  }

  abort(): void {
    const recognition = this.recognition;
    this.recognition = null;
    if (!recognition) return;
    recognition.onresult = null;
    recognition.onerror = null;
    recognition.onend = null;
    recognition.abort();
  }

  isActive(): boolean {
    return this.recognition !== null;
  }
}


export type MicrophoneAccessErrorCode = 'permission-denied' | 'microphone-unavailable' | 'unsupported' | 'unknown';

export class MicrophoneAccessError extends Error {
  readonly code: MicrophoneAccessErrorCode;

  constructor(code: MicrophoneAccessErrorCode, message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'MicrophoneAccessError';
    this.code = code;
  }
}

export interface MicrophoneAccessDependencies {
  mediaDevices?: Pick<MediaDevices, 'getUserMedia'> | null;
}

function classifyMicrophoneError(error: unknown): MicrophoneAccessError {
  if (error instanceof MicrophoneAccessError) return error;
  const name = error instanceof DOMException
    ? error.name
    : typeof error === 'object' && error !== null && 'name' in error
      ? String((error as { name?: unknown }).name)
      : '';

  if (name === 'NotAllowedError' || name === 'SecurityError') {
    return new MicrophoneAccessError(
      'permission-denied',
      'Chrome or the operating system denied microphone access.',
      { cause: error },
    );
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError' || name === 'NotReadableError' || name === 'TrackStartError') {
    return new MicrophoneAccessError(
      'microphone-unavailable',
      'No usable microphone is available, or another application is preventing access.',
      { cause: error },
    );
  }
  return new MicrophoneAccessError('unknown', 'The microphone could not be opened.', { cause: error });
}

export async function requestMicrophoneAccess(dependencies: MicrophoneAccessDependencies = {}): Promise<void> {
  const mediaDevices = Object.hasOwn(dependencies, 'mediaDevices')
    ? dependencies.mediaDevices
    : (typeof navigator === 'undefined' ? undefined : navigator.mediaDevices);
  if (!mediaDevices?.getUserMedia) {
    throw new MicrophoneAccessError('unsupported', 'This browser context cannot request microphone access.');
  }

  let stream: MediaStream;
  try {
    stream = await mediaDevices.getUserMedia({ audio: true, video: false });
  } catch (error) {
    throw classifyMicrophoneError(error);
  }

  for (const track of stream.getTracks()) track.stop();
}

export async function openChromeMicrophoneSettings(): Promise<void> {
  const url = 'chrome://settings/content/microphone';
  if (typeof chrome !== 'undefined' && chrome.tabs?.create) {
    await chrome.tabs.create({ url });
    return;
  }
  if (typeof window !== 'undefined') window.open(url, '_blank', 'noopener,noreferrer');
}

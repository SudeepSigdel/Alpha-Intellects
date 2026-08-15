import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react';

import {
  MicrophoneAccessError,
  openChromeMicrophoneSettings,
  requestMicrophoneAccess,
  SpeechRecognitionController,
} from './SpeechRecognitionController';
import {
  createTranscriptInsertionSession,
  renderTranscriptInsertion,
  type TranscriptInsertionSession,
} from './transcript';
import type { VoiceInputState, VoiceLanguageOption } from './types';

const VOICE_LANGUAGE_STORAGE_KEY = 'aegisweb.voiceInputLanguage';

const LANGUAGE_OPTIONS: VoiceLanguageOption[] = [
  { tag: 'en-US', label: 'English (US)' },
];

interface ActiveTranscriptSession {
  id: number;
  insertion: TranscriptInsertionSession;
  finalText: string;
  interimText: string;
}

export interface UseVoiceTaskInputOptions {
  value: string;
  onChange(value: string): void;
  textareaRef: RefObject<HTMLTextAreaElement | null>;
  disabled: boolean;
}

export interface UseVoiceTaskInputResult {
  state: VoiceInputState;
  selectedLanguage: string;
  languageOptions: VoiceLanguageOption[];
  setLanguage(language: string): Promise<void>;
  installLanguage(): Promise<void>;
  openMicrophoneSettings(): Promise<void>;
  startListening(): Promise<void>;
  stopListening(): void;
  abortListening(): void;
}

function browserLanguage(): string {
  if (typeof navigator === 'undefined') return 'en-US';
  try {
    const canonical = Intl.getCanonicalLocales(navigator.language || 'en-US')[0];
    return canonical || 'en-US';
  } catch {
    return 'en-US';
  }
}

function buildLanguageOptions(): VoiceLanguageOption[] {
  return [...LANGUAGE_OPTIONS];
}

function isValidLanguage(language: unknown, options: VoiceLanguageOption[]): language is string {
  return typeof language === 'string' && options.some((option) => option.tag === language);
}

async function readStoredLanguage(options: VoiceLanguageOption[]): Promise<string | null> {
  if (typeof chrome === 'undefined' || !chrome.storage?.local) return null;
  const stored = await chrome.storage.local.get(VOICE_LANGUAGE_STORAGE_KEY);
  const value = stored?.[VOICE_LANGUAGE_STORAGE_KEY];
  return isValidLanguage(value, options) ? value : null;
}

async function persistLanguage(language: string): Promise<void> {
  if (typeof chrome === 'undefined' || !chrome.storage?.local) return;
  await chrome.storage.local.set({ [VOICE_LANGUAGE_STORAGE_KEY]: language });
}

function availabilityMessage(language: string, status: VoiceInputState['status']): string {
  switch (status) {
    case 'checking': return 'Checking offline speech support…';
    case 'downloadable': return 'Offline language pack required.';
    case 'installing': return 'Downloading offline speech pack…';
    case 'requesting-permission': return 'Waiting for microphone permission…';
    case 'ready': return 'Voice input is ready.';
    case 'listening': return 'Listening… click the microphone to stop.';
    case 'processing': return 'Processing speech…';
    case 'permission-denied': return 'Microphone permission was denied.';
    case 'unavailable': return 'The selected language is not available for offline recognition.';
    case 'unsupported': return 'On-device voice input requires a supported Chrome version.';
    case 'error': return `Voice input could not start for ${language}. Try again.`;
  }
}

function stateFor(language: string, status: VoiceInputState['status'], errorCode?: string): VoiceInputState {
  return { status, language, message: availabilityMessage(language, status), ...(errorCode ? { errorCode } : {}) };
}

function errorState(language: string, code: SpeechRecognitionErrorCode): VoiceInputState {
  switch (code) {
    case 'not-allowed':
      return stateFor(language, 'permission-denied', code);
    case 'language-not-supported':
    case 'service-not-allowed':
      return stateFor(language, 'unavailable', code);
    case 'no-speech':
      return { status: 'error', language, message: 'No speech was detected. Try again.', errorCode: code };
    case 'audio-capture':
      return { status: 'error', language, message: 'No microphone is available. Check the browser and system microphone settings.', errorCode: code };
    case 'network':
      return { status: 'error', language, message: 'The offline speech service or language pack is unavailable. Cloud recognition was not used.', errorCode: code };
    case 'aborted':
      return stateFor(language, 'ready');
    default:
      return { status: 'error', language, message: 'Voice recognition stopped unexpectedly. Try again.', errorCode: code };
  }
}

function restoreSelection(textarea: HTMLTextAreaElement | null, start: number, end = start): void {
  if (!textarea) return;
  requestAnimationFrame(() => {
    textarea.focus();
    textarea.setSelectionRange(start, end);
  });
}

export function useVoiceTaskInput(options: UseVoiceTaskInputOptions): UseVoiceTaskInputResult {
  const languageOptions = useMemo(buildLanguageOptions, []);
  const initialLanguage = languageOptions[0]?.tag ?? 'en-US';
  const [selectedLanguage, setSelectedLanguage] = useState(initialLanguage);
  const [state, setState] = useState<VoiceInputState>(() => stateFor(initialLanguage, 'checking'));
  const controllerRef = useRef<SpeechRecognitionController | null>(null);
  const mountedRef = useRef(true);
  const availabilityRequestRef = useRef(0);
  const sessionSequenceRef = useRef(0);
  const sessionRef = useRef<ActiveTranscriptSession | null>(null);
  const optionsRef = useRef(options);
  optionsRef.current = options;

  if (!controllerRef.current) controllerRef.current = new SpeechRecognitionController();

  const checkAvailability = useCallback(async (language: string): Promise<VoiceInputState['status']> => {
    const requestId = ++availabilityRequestRef.current;
    if (!controllerRef.current?.supportsOnDeviceRecognition()) {
      if (mountedRef.current && requestId === availabilityRequestRef.current) setState(stateFor(language, 'unsupported'));
      return 'unsupported';
    }

    setState(stateFor(language, 'checking'));
    try {
      const availability = await controllerRef.current.checkAvailability(language);
      if (!mountedRef.current || requestId !== availabilityRequestRef.current) return 'checking';
      if (availability === 'available') {
        setState(stateFor(language, 'ready'));
        return 'ready';
      }
      if (availability === 'downloadable' || availability === 'downloading') {
        const nextStatus = availability === 'downloading' ? 'installing' : 'downloadable';
        setState(stateFor(language, nextStatus));
        if (availability === 'downloading') {
          window.setTimeout(() => {
            if (mountedRef.current && requestId === availabilityRequestRef.current) void checkAvailability(language);
          }, 1500);
        }
        return nextStatus;
      }
      setState(stateFor(language, 'unavailable'));
      return 'unavailable';
    } catch {
      if (mountedRef.current && requestId === availabilityRequestRef.current) setState(stateFor(language, 'error'));
      return 'error';
    }
  }, []);

  const abortListening = useCallback(() => {
    sessionSequenceRef.current += 1;
    controllerRef.current?.abort();
    const session = sessionRef.current;
    sessionRef.current = null;
    if (session) {
      optionsRef.current.onChange(session.insertion.originalValue);
      restoreSelection(optionsRef.current.textareaRef.current, session.insertion.originalStart, session.insertion.originalEnd);
      if (mountedRef.current) void checkAvailability(selectedLanguage);
    }
  }, [checkAvailability, selectedLanguage]);

  const setLanguage = useCallback(async (language: string) => {
    if (!isValidLanguage(language, languageOptions)) return;
    abortListening();
    setSelectedLanguage(language);
    const availability = await checkAvailability(language);
    if (availability === 'ready' || availability === 'downloadable' || availability === 'installing') {
      try {
        await persistLanguage(language);
      } catch {
        // A storage failure must not prevent local voice input.
      }
    }
  }, [abortListening, checkAvailability, languageOptions]);

  const installLanguage = useCallback(async () => {
    if (state.status !== 'downloadable') return;
    setState(stateFor(selectedLanguage, 'installing'));
    try {
      const installed = await controllerRef.current?.installLanguage(selectedLanguage);
      if (!mountedRef.current) return;
      if (!installed) {
        setState({ status: 'error', language: selectedLanguage, message: 'The offline language pack could not be installed. Try again.' });
        return;
      }
      await persistLanguage(selectedLanguage).catch(() => undefined);
      await checkAvailability(selectedLanguage);
    } catch {
      if (mountedRef.current) setState({ status: 'error', language: selectedLanguage, message: 'The offline language pack could not be installed. Try again.' });
    }
  }, [checkAvailability, selectedLanguage, state.status]);

  const startListening = useCallback(async () => {
    const retryable = state.status === 'ready' || state.status === 'error' || state.status === 'permission-denied';
    if (optionsRef.current.disabled || !retryable || sessionRef.current) return;
    const textarea = optionsRef.current.textareaRef.current;
    if (!textarea) return;

    const insertion = createTranscriptInsertionSession({
      value: optionsRef.current.value,
      start: textarea.selectionStart ?? optionsRef.current.value.length,
      end: textarea.selectionEnd ?? optionsRef.current.value.length,
    });
    const id = ++sessionSequenceRef.current;
    setState(stateFor(selectedLanguage, 'requesting-permission'));

    try {
      await requestMicrophoneAccess();
      if (!mountedRef.current || id !== sessionSequenceRef.current) return;
      if (optionsRef.current.disabled) {
        setState(stateFor(selectedLanguage, 'ready'));
        return;
      }
      sessionRef.current = { id, insertion, finalText: '', interimText: '' };
      setState(stateFor(selectedLanguage, 'listening'));
      controllerRef.current?.start(selectedLanguage, {
        onTranscript(update) {
          const session = sessionRef.current;
          if (!mountedRef.current || !session || session.id !== id) return;
          session.finalText = update.finalText;
          session.interimText = update.interimText;
          const rendered = renderTranscriptInsertion(session.insertion, update.finalText, update.interimText);
          optionsRef.current.onChange(rendered.value);
          restoreSelection(optionsRef.current.textareaRef.current, rendered.caret);
        },
        onError(event) {
          const session = sessionRef.current;
          if (!mountedRef.current || !session || session.id !== id) return;
          sessionSequenceRef.current += 1;
          sessionRef.current = null;
          if (session.finalText.trim()) {
            const rendered = renderTranscriptInsertion(session.insertion, session.finalText);
            optionsRef.current.onChange(rendered.value);
            restoreSelection(optionsRef.current.textareaRef.current, rendered.caret);
          } else {
            optionsRef.current.onChange(session.insertion.originalValue);
            restoreSelection(optionsRef.current.textareaRef.current, session.insertion.originalStart, session.insertion.originalEnd);
          }
          setState(errorState(selectedLanguage, event.error));
        },
        onEnd() {
          const session = sessionRef.current;
          if (!mountedRef.current || !session || session.id !== id) return;
          sessionRef.current = null;
          if (session.finalText.trim()) {
            const rendered = renderTranscriptInsertion(session.insertion, session.finalText);
            optionsRef.current.onChange(rendered.value);
            restoreSelection(optionsRef.current.textareaRef.current, rendered.caret);
          } else {
            optionsRef.current.onChange(session.insertion.originalValue);
            restoreSelection(optionsRef.current.textareaRef.current, session.insertion.originalStart, session.insertion.originalEnd);
          }
          setState(stateFor(selectedLanguage, 'ready'));
        },
      });
    } catch (error) {
      sessionRef.current = null;
      optionsRef.current.onChange(insertion.originalValue);
      restoreSelection(textarea, insertion.originalStart, insertion.originalEnd);
      if (error instanceof MicrophoneAccessError) {
        if (error.code === 'permission-denied') {
          setState(stateFor(selectedLanguage, 'permission-denied', 'not-allowed'));
        } else if (error.code === 'microphone-unavailable') {
          setState({
            status: 'error',
            language: selectedLanguage,
            message: 'No usable microphone was found. Check the selected input device and close other apps using it.',
            errorCode: 'audio-capture',
          });
        } else if (error.code === 'unsupported') {
          setState(stateFor(selectedLanguage, 'unsupported'));
        } else {
          setState(stateFor(selectedLanguage, 'error'));
        }
      } else {
        setState(stateFor(selectedLanguage, 'error'));
      }
    }
  }, [selectedLanguage, state.status]);

  const stopListening = useCallback(() => {
    if (!sessionRef.current) return;
    setState(stateFor(selectedLanguage, 'processing'));
    controllerRef.current?.stop();
  }, [selectedLanguage]);

  useEffect(() => {
    mountedRef.current = true;
    void (async () => {
      let language = initialLanguage;
      let restoredStoredLanguage = false;
      try {
        const storedLanguage = await readStoredLanguage(languageOptions);
        if (storedLanguage) {
          language = storedLanguage;
          restoredStoredLanguage = true;
        }
      } catch {
        language = initialLanguage;
      }
      if (!mountedRef.current) return;
      setSelectedLanguage(language);
      const availability = await checkAvailability(language);
      if (!restoredStoredLanguage && availability === 'unavailable' && language !== 'en-US' && mountedRef.current) {
        setSelectedLanguage('en-US');
        await checkAvailability('en-US');
      }
    })();
    return () => {
      mountedRef.current = false;
      availabilityRequestRef.current += 1;
      sessionSequenceRef.current += 1;
      controllerRef.current?.abort();
      sessionRef.current = null;
    };
  }, [checkAvailability, initialLanguage, languageOptions]);

  useEffect(() => {
    if (!options.disabled || !sessionRef.current) return;
    abortListening();
  }, [abortListening, options.disabled]);

  useEffect(() => {
    const handleVisibilityChange = () => {
      if (document.hidden && sessionRef.current) abortListening();
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => document.removeEventListener('visibilitychange', handleVisibilityChange);
  }, [abortListening]);

  return {
    state,
    selectedLanguage,
    languageOptions,
    setLanguage,
    installLanguage,
    openMicrophoneSettings: openChromeMicrophoneSettings,
    startListening,
    stopListening,
    abortListening,
  };
}

export type VoiceInputStatus =
  | 'unsupported'
  | 'checking'
  | 'downloadable'
  | 'installing'
  | 'requesting-permission'
  | 'ready'
  | 'listening'
  | 'processing'
  | 'permission-denied'
  | 'unavailable'
  | 'error';

export interface VoiceInputState {
  status: VoiceInputStatus;
  language: string;
  message: string;
  errorCode?: string;
}

export interface VoiceLanguageOption {
  tag: string;
  label: string;
}

export type OnDeviceSpeechAvailability = 'available' | 'downloadable' | 'downloading' | 'unavailable';

export interface OnDeviceSpeechOptions {
  langs: string[];
  processLocally: true;
}

export interface AegisSpeechRecognitionEvent extends Event {
  readonly resultIndex: number;
  readonly results: SpeechRecognitionResultList;
}

export interface AegisSpeechRecognitionErrorEvent extends Event {
  readonly error: SpeechRecognitionErrorCode;
  readonly message: string;
}

export interface AegisSpeechRecognition extends EventTarget {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  processLocally: boolean;
  onresult: ((event: AegisSpeechRecognitionEvent) => void) | null;
  onerror: ((event: AegisSpeechRecognitionErrorEvent) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

export interface AegisSpeechRecognitionConstructor {
  new(): AegisSpeechRecognition;
  available(options: OnDeviceSpeechOptions): Promise<OnDeviceSpeechAvailability>;
  install(options: OnDeviceSpeechOptions): Promise<boolean>;
}

export interface SpeechRecognitionWindow extends Window {
  SpeechRecognition?: AegisSpeechRecognitionConstructor;
  webkitSpeechRecognition?: AegisSpeechRecognitionConstructor;
}

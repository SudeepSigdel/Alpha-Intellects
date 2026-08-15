import { registerContentScriptMessageListener } from './dom-executor';

const REGISTRATION_FLAG = '__aegisWebContentScriptRegistered__';
const contentScriptGlobal = globalThis as typeof globalThis & Record<string, unknown>;

// Programmatic reinjection is used after extension reloads or on pages that
// were already open. Keep registration idempotent so retries never install
// duplicate message listeners.
if (contentScriptGlobal[REGISTRATION_FLAG] !== true) {
  contentScriptGlobal[REGISTRATION_FLAG] = true;
  registerContentScriptMessageListener();
}

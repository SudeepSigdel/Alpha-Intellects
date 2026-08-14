export type CapabilityName =
  | 'READ'
  | 'NAVIGATE'
  | 'CLICK'
  | 'TYPE'
  | 'SELECT'
  | 'SCROLL'
  | 'UPLOAD'
  | 'PAYMENT'
  | 'SEND_EMAIL'
  | 'FILE_READ';

export interface TaskContext {
  task_type?: string;
  allowed_capabilities?: readonly CapabilityName[];
  denied_capabilities?: readonly CapabilityName[];
  [key: string]: unknown;
}

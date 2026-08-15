export type ContentBlockType =
  | 'heading'
  | 'paragraph'
  | 'list'
  | 'table'
  | 'quote'
  | 'section';

export interface ContentBlock {
  id: string;
  type: ContentBlockType;
  text?: string;
  level?: number;
  items?: readonly string[];
}

export interface ContentSnapshot {
  snapshotId: string;
  url: string;
  title: string;
  description?: string;
  blocks: readonly ContentBlock[];
}

export type ContentSchema = ContentSnapshot;

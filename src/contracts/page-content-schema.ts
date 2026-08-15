export type ContentBlockType =
  | 'heading'
  | 'paragraph'
  | 'list-item'
  | 'code'
  | 'table-row';

export interface ContentBlock {
  id: string;
  type: ContentBlockType;
  text: string;
  level?: number;
}

export interface PageContentSnapshot {
  snapshotId: string;
  url: string;
  title: string;
  blocks: readonly ContentBlock[];
}


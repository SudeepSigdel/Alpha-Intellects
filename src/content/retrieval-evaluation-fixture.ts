import type { ContentRetrievalEvaluationDataset } from './retrieval-evaluation';

export const contentRetrievalEvaluationSnapshot = {
  snapshotId: 's-retrieval-eval',
  url: 'https://example.com/knowledge-base',
  title: 'Support Knowledge Base',
  blocks: [
    { id: 'c1', type: 'heading', level: 1, text: 'Refund Policy' },
    { id: 'c2', type: 'paragraph', text: 'Customers may request a refund within 30 days of purchase.' },
    { id: 'c3', type: 'heading', level: 1, text: 'Cancellation' },
    { id: 'c4', type: 'paragraph', text: 'You can cancel a subscription within 14 days of activation.' },
    { id: 'c5', type: 'heading', level: 1, text: 'Pricing' },
    { id: 'c6', type: 'paragraph', text: 'Annual plans cost $120 per year and monthly plans cost $15 per month.' },
    { id: 'c7', type: 'heading', level: 1, text: 'Support Hours' },
    { id: 'c8', type: 'paragraph', text: 'Support is available Monday through Friday from 9 AM to 5 PM.' },
    { id: 'c9', type: 'heading', level: 1, text: 'Shipping' },
    { id: 'c10', type: 'paragraph', text: 'Shipping typically takes 5 to 7 business days.' },
  ],
} as const;

export const contentRetrievalEvaluationDataset: ContentRetrievalEvaluationDataset = {
  id: 'content-retrieval-v1',
  cases: [
    {
      id: 'refund-keyword-01',
      query: 'refund deadline',
      snapshot: contentRetrievalEvaluationSnapshot,
      expectedBlockIds: ['c2'],
    },
    {
      id: 'refund-paraphrase-02',
      query: 'How long do customers have to ask for their money back?',
      snapshot: contentRetrievalEvaluationSnapshot,
      expectedBlockIds: ['c2'],
    },
    {
      id: 'heading-specific-03',
      query: 'Where is the cancellation section?',
      snapshot: contentRetrievalEvaluationSnapshot,
      expectedBlockIds: ['c3', 'c4'],
      expectedOrdering: ['c3', 'c4'],
    },
    {
      id: 'multi-term-04',
      query: 'pricing and annual plan cost',
      snapshot: contentRetrievalEvaluationSnapshot,
      expectedBlockIds: ['c5', 'c6'],
    },
    {
      id: 'paragraph-answer-05',
      query: 'When is support available?',
      snapshot: contentRetrievalEvaluationSnapshot,
      expectedBlockIds: ['c7', 'c8'],
    },
    {
      id: 'multi-block-06',
      query: 'Tell me about refund policy eligibility and timing.',
      snapshot: contentRetrievalEvaluationSnapshot,
      expectedBlockIds: ['c1', 'c2'],
    },
    {
      id: 'irrelevant-07',
      query: 'zebra striped farming facts',
      snapshot: contentRetrievalEvaluationSnapshot,
      expectedBlockIds: [],
    },
    {
      id: 'empty-08',
      query: '   ',
      snapshot: contentRetrievalEvaluationSnapshot,
      expectedBlockIds: [],
    },
    {
      id: 'short-query-09',
      query: 'refund',
      snapshot: contentRetrievalEvaluationSnapshot,
      expectedBlockIds: ['c1', 'c2'],
    },
    {
      id: 'long-query-10',
      query: 'Can I get a refund if I cancel an annual plan and how long does shipping take after I place the order?',
      snapshot: contentRetrievalEvaluationSnapshot,
      expectedBlockIds: ['c2', 'c4', 'c10'],
    },
  ],
};

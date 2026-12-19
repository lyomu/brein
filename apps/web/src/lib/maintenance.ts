/* Knowledge maintenance and AI evaluation. Shapes mirror services/api wiki maintenance and evaluation. */
import { asList, makeCall, preview } from './api-call';

const wiki = makeCall('/api/v1/wiki');
const evals = makeCall('/api/v1/ai/evals');

export interface StalePage { id: string; title: string; lastTouched: string; daysSince: number; reviewEveryDays: number; lastReviewedBy: string | null; creatorName: string; canReview: boolean }
export interface DuplicatePair { firstId: string; firstTitle: string; secondId: string; secondTitle: string; similarity: number; reason: string }

export const getStale = () => preview<StalePage[]>([], async () => asList<StalePage>(await wiki('GET', '/maintenance/stale')));
export const getDuplicates = () => preview<DuplicatePair[]>([], async () => asList<DuplicatePair>(await wiki('GET', '/maintenance/duplicates')));
export const markReviewed = (id: string, everyDays?: number) => wiki<void>('POST', `/pages/${id}/review`, everyDays ? { everyDays } : {});

export interface EvalCaseInfo { id: string; kind: 'grounded' | 'tools'; title: string }
export interface EvalCaseResult { id: string; kind: string; title: string; passed: boolean; score: number; groundedness: number | null; citations: number | null; notes: string[]; answer: string }
export interface EvalRun {
  id: string; startedBy: string; route: string; passed: number; total: number; groundedness: number | null; citationAccuracy: number | null; toolBehaviour: number | null;
  modelCalls: number; cases: EvalCaseResult[]; createdAt: string;
}
export interface EvalOverview { cases: EvalCaseInfo[]; history: EvalRun[] }

export const getEvals = () => preview<EvalOverview>({ cases: [], history: [] }, () => evals<EvalOverview>('GET', ''));
export const runEvals = (caseIds?: string[]) => evals<EvalRun>('POST', '/run', caseIds ? { caseIds } : {});

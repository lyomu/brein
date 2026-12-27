import type { Schema } from '@company-brain/api-client';

import { client, unwrap } from './api';
import { preview } from './api-call';

/** Setting up a new workspace (ADR 0033): each step is worked out from the real configuration, so it can't drift. */
export type SetupProgress = Schema<'SetupProgress'>;
export type SetupStep = Schema<'SetupStep'>;

export const sampleSetup: SetupProgress = { steps: [], dealtWith: 0, total: 0, percent: 100, showBanner: false, neverRemind: false, dismissedUntil: null };

export const getSetup = () => preview(sampleSetup, () => unwrap(client.GET('/api/v1/workspace/setup')));

export const skipStep = (key: SetupStep['key'], skip: boolean) =>
  unwrap(client.POST('/api/v1/workspace/setup/steps/{key}/skip', { params: { path: { key } }, body: { skip } }));

/** Puts the reminder away for a week, or for good. */
export const dismissSetup = (forGood: boolean) => unwrap(client.POST('/api/v1/workspace/setup/dismiss', { body: { forGood } }));

export const remindSetup = () => unwrap(client.POST('/api/v1/workspace/setup/remind'));

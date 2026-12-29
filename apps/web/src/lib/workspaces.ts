'use client';

import { toast } from '@company-brain/design-system';

import { PREVIEW } from './host';

/**
 * Moves to another of your workspaces: its own page on the shared address (ADR 0052). The page opens that workspace
 * under its own rules, and the one this tab showed stays open in other tabs.
 */
export async function switchWorkspace(slug: string, name: string) {
  if (PREVIEW) {
    toast(`Switched to ${name}`, { description: 'Preview mode: in the real app this opens its own address.' });
    return;
  }
  window.location.assign(`/w/${slug}`);
}

/** Sign-up lives on the bare domain; going there creates another workspace. */
export function newWorkspaceUrl() {
  if (typeof window === 'undefined') return '/';
  const { protocol, host } = window.location;
  const bare = host.split('.').slice(1).join('.') || host;
  return `${protocol}//${bare}/`;
}

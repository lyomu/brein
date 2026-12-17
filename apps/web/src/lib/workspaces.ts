'use client';

import { toast } from '@company-brain/design-system';

import { client, errorMessage, unwrap } from './api';
import { PREVIEW } from './host';

/** Moves to another of your workspaces: a different subdomain, signed in with a one-time hand-off. */
export async function switchWorkspace(slug: string, name: string) {
  if (PREVIEW) {
    toast(`Switched to ${name}`, { description: 'Preview mode: in the real app this opens its own address.' });
    return;
  }
  try {
    const { url } = await unwrap(client.POST('/api/v1/auth/switch', { body: { slug } }));
    window.location.assign(url);
  } catch (e) {
    toast.error(errorMessage(e));
  }
}

/** Sign-up lives on the bare domain; going there creates another workspace. */
export function newWorkspaceUrl() {
  if (typeof window === 'undefined') return '/';
  const { protocol, host } = window.location;
  const bare = host.split('.').slice(1).join('.') || host;
  return `${protocol}//${bare}/`;
}

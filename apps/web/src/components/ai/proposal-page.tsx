'use client';

import { useState } from 'react';
import { EmptyState } from '@company-brain/design-system';

import { PageContainer, PageHeader } from '@/components/shell/page-header';
import { getProposal, type Proposal } from '@/lib/proposals';
import { useData } from '@/lib/use-data';
import { ProposalCard } from './proposal-card';

/** One approval card on its own page: where Reviews, Drafts and notifications link (AA-2). */
export function ProposalPage({ id }: { id: string }) {
  const proposal = useData<Proposal | null>(`ai-proposal:${id}`, () => getProposal(id), null);
  // The card's own answers (approved, edited…) replace what was loaded.
  const [latest, setLatest] = useState<Proposal | null>(null);
  const shown = latest?.id === id ? latest : proposal.data;
  return (
    <PageContainer className="max-w-3xl">
      <PageHeader title="AI proposal" description="Changes the AI proposed. Nothing happens until everyone listed has approved." />
      {proposal.error ? (
        // Someone who may not see it gets the same answer as for one that doesn't exist.
        <EmptyState icon="search_off" title="Proposal not found" description="It doesn’t exist, or you can’t open it." />
      ) : shown ? (
        <ProposalCard proposal={shown} onChange={setLatest} headingLevel="h2" />
      ) : (
        <p role="status" className="text-sm text-muted-foreground">Loading…</p>
      )}
    </PageContainer>
  );
}

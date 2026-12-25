'use client';

import Link from 'next/link';
import { useState } from 'react';
import { DataList, type DataColumn } from '@company-brain/design-system';

import { ActionMenu, StatusBadge, useAct, words } from '@/components/records/parts';
import { FilesDialog } from '@/components/records/record-files';
import { deleteContract, setContract, type Contract } from '@/lib/business';
import { shortDate } from '@/lib/dates';
import { money } from '@/lib/money';

import { ActivateContract, ContractForm } from './crm-forms';

const STATUSES = ['draft', 'active', 'expired', 'terminated'].map((s) => ({ value: s, label: words(s) }));

/** Contracts with everything you can do to one; on a customer's own page the customer column is left out. */
export function ContractsTable({ contracts, reload, showCustomer = false, empty }: { contracts: Contract[]; reload: () => Promise<void>; showCustomer?: boolean; empty?: React.ReactNode }) {
  const [open, setOpen] = useState<{ what: 'edit' | 'activate' | 'files'; contract: Contract } | null>(null);
  const act = useAct(reload);
  const close = () => setOpen(null);
  const columns: DataColumn<Contract>[] = [
    { key: 'title', header: 'Contract', sort: (c) => c.title.toLowerCase(), cell: (c) => <span className="font-medium text-foreground">{c.title}</span> },
    ...(showCustomer ? [{ key: 'customer', header: 'Customer', sort: (c: Contract) => c.customerName.toLowerCase(), cell: (c: Contract) => <Link href={`/operations/customers/${c.customerId}`} className="hover:underline">{c.customerName}</Link> }] : []),
    { key: 'status', header: 'Status', sort: (c) => c.status, cell: (c) => <StatusBadge status={c.status} /> },
    { key: 'starts', header: 'Starts', sort: (c) => c.startsOn ?? null, cell: (c) => shortDate(c.startsOn) || '–' },
    { key: 'ends', header: 'Ends', sort: (c) => c.endsOn ?? null, cell: (c) => shortDate(c.endsOn) || '–' },
    { key: 'value', header: 'Value', align: 'right', sort: (c) => c.valueCents, cell: (c) => money(c.valueCents) },
    {
      key: 'actions',
      header: '',
      align: 'right',
      cell: (c) => (
        <ActionMenu
          label={`Actions for ${c.title}`}
          actions={[
            { label: c.status === 'draft' ? 'Start contract' : 'Renew', icon: 'play_arrow', hidden: c.status === 'active' || c.status === 'terminated', onSelect: () => setOpen({ what: 'activate', contract: c }) },
            { label: 'Edit', icon: 'edit', hidden: c.status === 'terminated', onSelect: () => setOpen({ what: 'edit', contract: c }) },
            { label: 'Files', icon: 'attach_file', onSelect: () => setOpen({ what: 'files', contract: c }) },
            {
              label: 'Remove draft',
              icon: 'delete',
              hidden: c.status !== 'draft',
              onSelect: () => { if (window.confirm(`Remove the draft “${c.title}” and its files?`)) void act(() => deleteContract(c.id), 'Draft removed.'); },
            },
            {
              label: 'End early',
              icon: 'block',
              hidden: c.status === 'terminated',
              onSelect: () => { if (window.confirm(`End “${c.title}” now? An ended contract can't be changed again.`)) void act(() => setContract(c.id, { status: 'terminated' })); },
            },
          ]}
        />
      ),
    },
  ];
  return (
    <>
      <DataList
        label="Contracts"
        rows={contracts}
        rowKey={(c) => c.id}
        columns={columns}
        search={showCustomer ? (c) => `${c.title} ${c.customerName}` : undefined}
        filters={showCustomer ? [{ key: 'status', label: 'Status', options: STATUSES, matches: (c, v) => c.status === v }] : undefined}
        empty={empty}
      />
      {open?.what === 'edit' && <ContractForm contract={open.contract} onClose={close} onSaved={() => void reload()} />}
      {open?.what === 'activate' && <ActivateContract contract={open.contract} onClose={close} onSaved={() => void reload()} />}
      {open?.what === 'files' && <FilesDialog name={open.contract.title} type="contract" id={open.contract.id} canEdit onClose={close} />}
    </>
  );
}

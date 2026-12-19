'use client';

import { useCallback, useEffect, useState } from 'react';
import { Badge, Button, Card, Input, Table, TableBody, TableCell, TableHead, TableHeader, TableRow, toast } from '@company-brain/design-system';

import { PageHeader } from '@/components/shell/page-header';
import { errorMessage } from '@/lib/api';
import { platformOps, type OpsFlag, type OpsHealth, type OpsRow } from '@/lib/platform-ops';

const money = (micros: number) => `$${(micros / 1_000_000).toFixed(2)}`;

/** Plans, seats, feature switches, usage, health and deletion for every workspace. Counts only: never content. */
export function OperationsPanel() {
  const [rows, setRows] = useState<OpsRow[]>([]);
  const [health, setHealth] = useState<OpsHealth | null>(null);
  const [flags, setFlags] = useState<OpsFlag[]>([]);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [r, h, f] = await Promise.all([platformOps.rows(), platformOps.health(), platformOps.flags()]);
      setRows(Array.isArray(r) ? r : []);
      setHealth(h && typeof h === 'object' && 'schemaVersion' in h ? h : null);
      setFlags(Array.isArray(f) ? f : []);
    } catch (e) {
      setError(errorMessage(e));
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  async function run(action: () => Promise<unknown>, done: string) {
    try {
      await action();
      toast(done);
      await load();
    } catch (e) {
      toast.error(errorMessage(e));
    }
  }

  return (
    <section aria-label="Operations" className="mt-6 space-y-4">
      <PageHeader title="Operations" description="Plans, seats, feature switches, usage and health. Counts only: you can’t see a workspace’s content." />
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      {health && (
        <Card>
          <p className="text-sm font-medium text-foreground">
            Health: {health.database ? 'database reachable' : 'database unreachable'} · schema {health.schemaVersion} · {health.workspaces} workspaces ({health.suspended} suspended)
          </p>
          <p className="text-xs text-muted-foreground">
            Events waiting {health.outboxPending}, failed {health.outboxDead}; integrations failing {health.integrationsFailing}.
          </p>
          {health.notes.map((n) => (
            <p key={n} className="text-xs text-muted-foreground">
              {n}
            </p>
          ))}
        </Card>
      )}
      <Card padding="none">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Workspace</TableHead>
              <TableHead>Plan and seats</TableHead>
              <TableHead>Usage</TableHead>
              <TableHead>Feature switches</TableHead>
              <TableHead>Deletion</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((r) => (
              <OpsRowView key={r.id} row={r} flags={flags} run={run} />
            ))}
          </TableBody>
        </Table>
      </Card>
    </section>
  );
}

function OpsRowView({ row, flags, run }: { row: OpsRow; flags: OpsFlag[]; run: (a: () => Promise<unknown>, done: string) => Promise<void> }) {
  const [plan, setPlan] = useState(row.plan);
  const [seats, setSeats] = useState(row.seatLimit == null ? '' : String(row.seatLimit));
  const [confirm, setConfirm] = useState('');
  const graceOver = row.deleteAfter != null && new Date(row.deleteAfter) <= new Date();

  return (
    <TableRow>
      <TableCell className="font-medium text-foreground">{row.name}</TableCell>
      <TableCell>
        <div className="flex items-end gap-2">
          <label className="text-xs">
            <span className="block">Plan for {row.name}</span>
            <Input value={plan} onChange={(e) => setPlan(e.target.value)} aria-label={`Plan for ${row.name}`} className="w-24" />
          </label>
          <label className="text-xs">
            <span className="block">Seat limit for {row.name}</span>
            <Input value={seats} onChange={(e) => setSeats(e.target.value)} inputMode="numeric" aria-label={`Seat limit for ${row.name}`} className="w-20" />
          </label>
          <Button
            size="sm"
            variant="outline"
            onClick={() => run(() => platformOps.setPlan(row.id, { plan, seatLimit: seats.trim() === '' ? null : Number(seats), licenceExpiresAt: row.licenceExpiresAt }), `${row.name} updated.`)}
          >
            Save plan
          </Button>
        </div>
        <p className="mt-1 text-xs text-muted-foreground">{row.members} people{row.seatLimit != null ? ` of ${row.seatLimit} seats` : ', no seat limit'}</p>
      </TableCell>
      <TableCell className="text-xs">
        {row.tasks} tasks · {row.aiCalls} AI calls ({money(row.aiCostMicros)})
        <br />
        {row.outboxDead > 0 || row.integrationsFailing > 0 ? <Badge variant="warning">{row.outboxDead} failed events, {row.integrationsFailing} integrations failing</Badge> : 'Healthy'}
      </TableCell>
      <TableCell>
        <div className="flex flex-col gap-1">
          {flags.map((f) => (
            <label key={f.key} className="flex items-center gap-2 text-xs" title={f.description}>
              <input
                type="checkbox"
                checked={row.flags[f.key] !== false}
                aria-label={`${f.key} for ${row.name}`}
                onChange={(e) => run(() => platformOps.setFlags(row.id, { ...row.flags, [f.key]: e.target.checked }), `${f.key} ${e.target.checked ? 'on' : 'off'} for ${row.name}.`)}
              />
              {f.key}
            </label>
          ))}
        </div>
      </TableCell>
      <TableCell>
        {row.deletionRequestedAt == null ? (
          <Button size="sm" variant="danger" onClick={() => run(() => platformOps.requestDeletion(row.id), `${row.name} is suspended and marked for deletion.`)}>
            Request deletion
          </Button>
        ) : (
          <div className="space-y-1 text-xs">
            <p>Deletes after {row.deleteAfter ? new Date(row.deleteAfter).toLocaleDateString() : 'the grace period'}.</p>
            <Button size="sm" variant="outline" onClick={() => run(() => platformOps.cancelDeletion(row.id), `Deletion cancelled for ${row.name}.`)}>
              Cancel deletion
            </Button>
            {graceOver && (
              <div className="flex items-center gap-1">
                <Input value={confirm} onChange={(e) => setConfirm(e.target.value)} aria-label={`Type ${row.slug} to confirm`} placeholder={row.slug} className="w-28" />
                <Button size="sm" variant="danger" disabled={confirm !== row.slug} onClick={() => run(() => platformOps.deleteNow(row.id, confirm), `${row.name} deleted.`)}>
                  Delete now
                </Button>
              </div>
            )}
          </div>
        )}
      </TableCell>
    </TableRow>
  );
}

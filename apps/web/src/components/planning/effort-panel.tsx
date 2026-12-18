'use client';

import { useState } from 'react';
import { Button, Input, Label, toast } from '@company-brain/design-system';

import { errorMessage } from '@/lib/api';
import { getEffort, hours, logTime, setSchedule, type TaskEffort } from '@/lib/planning';
import { useData } from '@/lib/use-data';

/** In the task sheet: start date, estimate, and time logged by hand against the estimate. */
export function EffortPanel({ taskId, editable }: { taskId: string; editable: boolean }) {
  const eff = useData(`effort-${taskId}`, () => getEffort(taskId), null as TaskEffort | null);
  const [est, setEst] = useState('');
  const [mins, setMins] = useState('');
  const d = eff.data && Array.isArray(eff.data.entries) ? eff.data : null;
  if (!d) return null;
  const run = async (p: Promise<unknown>) => {
    try {
      await p;
      void eff.reload();
    } catch (e) {
      toast(errorMessage(e));
    }
  };
  return (
    <section aria-label="Estimate and time">
      <h3 className="mb-1 text-xs font-semibold text-foreground">Estimate and time</h3>
      <p className="text-xs text-muted-foreground">
        Estimate {d.estimateMinutes ? hours(d.estimateMinutes) : 'not set'}; logged {hours(d.loggedMinutes)}
        {d.estimateMinutes && d.loggedMinutes > d.estimateMinutes ? ' (over)' : ''}. Start {d.startDate ?? 'not set'}.
      </p>
      {editable && (
        <div className="mt-1 flex flex-wrap items-end gap-2">
          <div className="space-y-1"><Label htmlFor="eff-est">Estimate (minutes)</Label><Input id="eff-est" type="number" min={1} value={est} onChange={(e) => setEst(e.target.value)} className="w-28" /></div>
          <Button size="sm" variant="outline" disabled={!est} onClick={() => void run(setSchedule(taskId, { estimateMinutes: Number(est) }).then(() => setEst('')))}>Set estimate</Button>
          <div className="space-y-1"><Label htmlFor="eff-log">Log minutes</Label><Input id="eff-log" type="number" min={1} value={mins} onChange={(e) => setMins(e.target.value)} className="w-24" /></div>
          <Button size="sm" variant="outline" disabled={!mins} onClick={() => void run(logTime(taskId, Number(mins)).then(() => setMins('')))}>Log time</Button>
        </div>
      )}
    </section>
  );
}

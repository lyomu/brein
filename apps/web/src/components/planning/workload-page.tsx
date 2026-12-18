'use client';

import { EmptyState } from '@company-brain/design-system';

import { getWorkload, hours, mondayOf } from '@/lib/planning';
import { useData } from '@/lib/use-data';

/** Work → Workload: each person's estimated work per week against their free time; overload is flagged. */
export function WorkloadPage() {
  const from = mondayOf(new Date());
  const load = useData(`workload-${from}`, () => getWorkload(from, 4), []);
  const weeks = Array.isArray(load.data) ? load.data : [];
  const empty = weeks.every((w) => w.people.length === 0);
  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex h-12 shrink-0 items-center border-b border-border px-4">
        <h1 className="text-sm font-semibold text-foreground">Workload</h1>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto p-4">
        {load.error && <p role="alert" className="text-sm text-destructive">{load.error}</p>}
        {empty && !load.error && <EmptyState icon="monitoring" title="Nothing scheduled" description="Give tasks a due date, an assignee and an estimate to see the load." />}
        {!empty && (
          <table className="w-full text-left text-xs">
            <caption className="sr-only">Estimated work per person per week, against free time</caption>
            <thead>
              <tr><th scope="col" className="py-1">Week of</th><th scope="col">Person</th><th scope="col">Estimated</th><th scope="col">Busy in calendar</th><th scope="col">Free</th><th scope="col">Logged</th><th scope="col">Status</th></tr>
            </thead>
            <tbody>
              {weeks.flatMap((w) => w.people.map((p) => (
                <tr key={`${w.weekStart}-${p.membershipId}`} className="border-t border-border">
                  <td className="py-1">{w.weekStart}</td>
                  <td>{p.name}</td>
                  <td>{hours(p.estimatedMinutes)}{p.unestimatedTasks > 0 ? ` (+${p.unestimatedTasks} unestimated)` : ''}</td>
                  <td>{hours(p.busyMinutes)}</td>
                  <td>{hours(p.availableMinutes)}</td>
                  <td>{hours(p.loggedMinutes)}</td>
                  <td className={p.overloaded ? 'text-destructive' : 'text-muted-foreground'}>{p.overloaded ? 'Overloaded' : 'OK'}</td>
                </tr>
              )))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}

'use client';

import { EmptyState, Page } from '@company-brain/design-system';

import { getWorkload, hours, mondayOf } from '@/lib/planning';
import { useData } from '@/lib/use-data';

/** Work → Workload: each person's estimated work per week against their free time; overload is flagged. */
export function WorkloadPage() {
  const from = mondayOf(new Date());
  const load = useData(`workload-${from}`, () => getWorkload(from, 4), []);
  const weeks = Array.isArray(load.data) ? load.data : [];
  const empty = weeks.every((w) => w.people.length === 0);
  return (
    <Page title="Workload">
        {load.error && <p role="alert" className="text-sm text-destructive">{load.error}</p>}
        {empty && !load.error && <EmptyState icon="monitoring" title="Nothing scheduled" description="Give tasks a due date, an assignee and an estimate to see the load." />}
        {!empty && (
          <table className="w-full text-left text-sm">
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
      </Page>
  );
}

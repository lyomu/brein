'use client';

import { Tabs, TabsContent, TabsList, TabsTrigger } from '@company-brain/design-system';

import { roles } from '../content';
import { MockPanel } from './visuals';

/** The same product, seen by six people: pick a role on the left, see their view on the right. */
export function Roles() {
  return (
    <Tabs defaultValue={roles[0].key} orientation="vertical" className="grid gap-8 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] lg:gap-12">
      <TabsList aria-label="Roles" className="flex w-full snap-x gap-2 overflow-x-auto border-0 pb-2 lg:flex-col lg:items-stretch lg:gap-1 lg:overflow-visible lg:pb-0">
        {roles.map((r) => (
          <TabsTrigger
            key={r.key}
            value={r.key}
            className="group/role shrink-0 snap-start flex-col items-start gap-0.5 rounded-lg border border-border px-4 py-3 text-left whitespace-normal data-[state=active]:border-primary/60 data-[state=active]:bg-card lg:rounded-none lg:border-0 lg:border-l-2 lg:border-border lg:bg-transparent lg:px-6 lg:py-4 lg:data-[state=active]:border-primary lg:data-[state=active]:bg-transparent"
          >
            <span className="site-role-name text-section font-semibold text-muted-foreground group-data-[state=active]/role:text-foreground lg:text-title">{r.name}</span>
            <span className="hidden text-sm font-normal text-muted-foreground sm:block">{r.line}</span>
          </TabsTrigger>
        ))}
      </TabsList>
      {roles.map((r) => (
        <TabsContent key={r.key} value={r.key} className="site-lit site-swap flex min-h-96 items-center rounded-xl p-5 sm:p-10">
          <MockPanel mock={r.mock} decorative={false} />
        </TabsContent>
      ))}
    </Tabs>
  );
}

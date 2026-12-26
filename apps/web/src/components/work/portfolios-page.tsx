'use client';

import Link from 'next/link';
import { useState } from 'react';
import {
  Badge,
  Button,
  cn,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  EmptyState,
  Heading,
  Icon,
  List,
  ListRow,
  Page,
  StatGroup,
  toast,
} from '@company-brain/design-system';

import { FormattedText } from '@/components/formatted-text';
import { errorMessage } from '@/lib/api';
import { shortDate } from '@/lib/dates';
import { deletePortfolio, getPortfolio, HEALTH_LABEL, listPortfolios, removeFromPortfolio, type PortfolioDetail } from '@/lib/portfolios';
import { useData } from '@/lib/use-data';
import { PortfolioForm } from './portfolio-form';
import { HEALTH_TONE } from './project-health';

const projectCount = (n: number) => `${n} ${n === 1 ? 'project' : 'projects'}`;

/** Work → Portfolios: groups of projects with a rolled-up view of tasks, risks and reported health. */
export function PortfoliosPage() {
  const list = useData('portfolios', () => listPortfolios(), []);
  const rows = Array.isArray(list.data) ? list.data : [];
  const [chosen, setOpen] = useState<string | null>(null);
  // The first portfolio is open until another is chosen, so the page never starts half empty.
  const open = chosen ?? rows[0]?.id ?? null;
  const detail = useData(open ? `portfolio-${open}` : null, () => getPortfolio(open!), null as PortfolioDetail | null);
  const [form, setForm] = useState<'new' | 'edit' | null>(null);
  const d = open && detail.data?.portfolio?.id === open ? detail.data : null;

  async function run(p: Promise<unknown>, done?: () => void) {
    try {
      await p;
      done?.();
      await Promise.all([detail.reload(), list.reload()]);
    } catch (err) {
      toast(errorMessage(err));
    }
  }

  return (
    <Page
      title="Portfolios"
      description="Groups of projects, with their tasks, risks and health together."
      actions={rows.length > 0 && <Button size="sm" onClick={() => setForm('new')}><Icon name="add" size={16} /> New portfolio</Button>}
    >
      {list.error && <p role="alert" className="text-sm text-destructive">{list.error}</p>}
      {list.data && rows.length === 0 && (
        <EmptyState icon="folder" title="No portfolios yet" description="Group projects to see their tasks, risks and health together." cta={{ label: 'Create your first portfolio', onClick: () => setForm('new') }} />
      )}
      {rows.length > 0 && (
        <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-8 lg:grid-cols-[18rem_minmax(0,1fr)]">
          <ul className="space-y-1">
            {rows.map((p) => (
              <li key={p.id}>
                <button type="button" onClick={() => setOpen(p.id)} aria-current={open === p.id || undefined} className={cn('w-full rounded-lg px-3 py-2 text-left hover:bg-secondary focus-visible:ring-2 focus-visible:ring-ring', open === p.id && 'bg-secondary')}>
                  <span className="block truncate text-sm font-medium text-foreground">{p.name}</span>
                  <span className="block text-xs text-muted-foreground">{projectCount(p.visibleProjects)} · {p.doneTasks} of {p.doneTasks + p.openTasks} tasks done</span>
                </button>
              </li>
            ))}
          </ul>
          <div>
            {!d && <p className={cn('text-sm', detail.error ? 'text-destructive' : 'text-muted-foreground')}>{detail.error ?? 'Loading…'}</p>}
            {d && (
              <section aria-label={d.portfolio.name} className="space-y-6">
                <div className="space-y-2">
                  <div className="flex items-start gap-2">
                    <Heading size="section" className="flex-1">{d.portfolio.name}</Heading>
                    {d.canEdit && (
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild><Button variant="ghost" size="icon-sm" aria-label="Portfolio actions"><Icon name="more_horiz" size={18} /></Button></DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem onSelect={() => setForm('edit')}><Icon name="edit" size={16} /> Edit portfolio</DropdownMenuItem>
                          <DropdownMenuItem
                            onSelect={() => {
                              if (!window.confirm(`Delete “${d.portfolio.name}”? Its projects stay.`)) return;
                              deletePortfolio(d.portfolio.id).then(() => { setOpen(null); void list.reload(); }, (e) => toast(errorMessage(e)));
                            }}
                          >
                            <Icon name="delete" size={16} /> Delete portfolio
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    )}
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Owner {d.portfolio.ownerName}. {d.portfolio.hiddenProjects > 0 && `${d.portfolio.hiddenProjects} more you can't open are not counted.`}
                  </p>
                  {d.portfolio.description && <FormattedText text={d.portfolio.description} className="max-w-prose" />}
                </div>
                <StatGroup
                  stats={[
                    { label: 'Projects', value: d.projects.length },
                    { label: 'Tasks done', value: `${d.portfolio.doneTasks} of ${d.portfolio.doneTasks + d.portfolio.openTasks}` },
                    { label: 'Open risks', value: d.projects.reduce((n, p) => n + p.openRisks, 0) },
                    { label: 'Need attention', value: d.projects.filter((p) => p.health === 'at_risk' || p.health === 'off_track').length, sub: 'At risk or off track' },
                  ]}
                />
                {d.projects.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No projects in this portfolio yet.{d.canEdit && ' Choose “Edit portfolio” to add some.'}</p>
                ) : (
                  <List>
                    {d.projects.map((p) => (
                      <ListRow
                        key={p.id}
                        title={<Link href={`/work/projects/${p.id}`} className="hover:underline">{p.name}</Link>}
                        detail={`${p.key} · ${p.doneCount} of ${p.taskCount} tasks done · ${p.openRisks} open ${p.openRisks === 1 ? 'risk' : 'risks'}${p.targetDate ? ` · due ${shortDate(p.targetDate)}` : ''}`}
                        meta={<Badge variant={p.health ? HEALTH_TONE[p.health] : 'neutral'} dot>{p.health ? HEALTH_LABEL[p.health] : 'No report'}</Badge>}
                        actions={d.canEdit && <Button size="icon-sm" variant="ghost" aria-label={`Remove ${p.name} from portfolio`} onClick={() => void run(removeFromPortfolio(d.portfolio.id, p.id))}><Icon name="close" size={16} /></Button>}
                      />
                    ))}
                  </List>
                )}
              </section>
            )}
          </div>
        </div>
      )}
      <PortfolioForm open={form !== null} portfolio={form === 'edit' ? (d ?? undefined) : undefined} onClose={() => setForm(null)} onSaved={(id) => { void list.reload(); if (id === open) void detail.reload(); else setOpen(id); }} />
    </Page>
  );
}

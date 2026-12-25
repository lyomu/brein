'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Badge, Button, CheckField, Checkbox, cn, DataList, Dropdown, EmptyState, Field, FormStack, Icon, Input, Page, Section, Sheet, SheetBody, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle, Switch, Textarea, toast } from '@company-brain/design-system';

import { FormError } from '@/components/auth/auth-card';
import { FormattedText } from '@/components/formatted-text';
import { PersonAvatar } from '@/components/people/person-avatar';
import { rows, StatusBadge, useAct } from '@/components/records/parts';
import { errorMessage } from '@/lib/api';
import { dateRange } from '@/lib/dates';
import { closeCycle, cycles, reviews, saveReviewDraft, startCycle, submitReview, type Cycle, type Review, type ReviewQuestion } from '@/lib/operations';
import { can, useMe } from '@/lib/session';
import { useData } from '@/lib/use-data';

import { addDays, NEW, PeopleTabs, RATINGS, today } from './people-parts';

/** A cycle without questions asks for one rating and written notes; shown as two questions all the same. */
const LEGACY: ReviewQuestion[] = [
  { key: '__rating', label: 'Overall, how did they do?', type: 'rating', required: true },
  { key: '__notes', label: 'What went well, and what to work on', type: 'text', required: true },
];
const STARTER: ReviewQuestion[] = [
  { key: 'q1', label: 'Overall, how did they do?', type: 'rating', required: true },
  { key: 'q2', label: 'What went well?', type: 'text', required: true },
  { key: 'q3', label: 'What should they focus on next?', type: 'text', required: true },
];

const questionsOf = (r: Review) => (r.questions.length ? r.questions : LEGACY);
function answersOf(r: Review): Record<string, string> {
  if (r.questions.length) return { ...r.answers };
  return { __rating: r.rating ? String(r.rating) : '', __notes: r.notes ?? '' };
}
const whose = (r: Review) => (r.kind === 'self' ? 'Your self-review' : `Review of ${r.revieweeName}`);

/** The answers to a review, question by question. */
export function ReviewAnswers({ review }: { review: Review }) {
  const a = answersOf(review);
  return (
    <dl className="space-y-4 text-sm">
      {questionsOf(review).map((q) => (
        <div key={q.key}>
          <dt className="text-xs font-medium text-muted-foreground">{q.label}</dt>
          <dd className="mt-1 text-foreground">
            {!a[q.key] ? <span className="text-muted-foreground">Not answered</span> : q.type === 'rating' ? `${a[q.key]} of 5, ${RATINGS[Number(a[q.key]) - 1]?.label.toLowerCase() ?? ''}` : <FormattedText text={a[q.key]!} />}
          </dd>
        </div>
      ))}
    </dl>
  );
}

/** Starting a cycle: its name and dates, whether people review themselves too, and the questions asked. */
function CycleEditor({ onClose, onStarted }: { onClose: () => void; onStarted: () => Promise<void> }) {
  const [name, setName] = useState('');
  const [startsOn, setStartsOn] = useState(today());
  const [endsOn, setEndsOn] = useState(addDays(today(), 21));
  const [selfReviews, setSelfReviews] = useState(true);
  const [qs, setQs] = useState<ReviewQuestion[]>(STARTER);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const setQ = (i: number, patch: Partial<ReviewQuestion>) => setQs((x) => x.map((q, j) => (j === i ? { ...q, ...patch } : q)));
  const move = (i: number, by: number) => setQs((x) => { const y = [...x]; const [q] = y.splice(i, 1); y.splice(i + by, 0, q!); return y; });
  const nextKey = () => `q${Math.max(0, ...qs.map((q) => Number(q.key.slice(1)) || 0)) + 1}`;
  const ready = name.trim() && startsOn && endsOn && endsOn >= startsOn && qs.every((q) => q.label.trim());
  const start = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await startCycle({ name: name.trim(), startsOn, endsOn, selfReviews, questions: qs.map((q) => ({ ...q, label: q.label.trim() })) });
      await onStarted();
      onClose();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Sheet open onOpenChange={(o) => !o && onClose()}>
      <SheetContent className="sm:max-w-xl">
        <form onSubmit={start} className="flex h-full flex-col">
          <SheetHeader>
            <SheetTitle>Start a review cycle</SheetTitle>
            <SheetDescription>Each manager is asked to review the people who report to them, with the questions below.</SheetDescription>
          </SheetHeader>
          <SheetBody>
            <FormStack>
              <Field id="cy-name" label="Name"><Input id="cy-name" autoFocus maxLength={80} placeholder="H1 review" value={name} onChange={(e) => setName(e.target.value)} /></Field>
              <div className="grid grid-cols-2 gap-4">
                <Field id="cy-starts" label="Starts"><Input id="cy-starts" type="date" value={startsOn} onChange={(e) => setStartsOn(e.target.value)} /></Field>
                <Field id="cy-ends" label="Due by"><Input id="cy-ends" type="date" min={startsOn} value={endsOn} onChange={(e) => setEndsOn(e.target.value)} /></Field>
              </div>
              <CheckField id="cy-self" label="Everyone writes a self-review too" hint="Their manager can read it once it's submitted.">
                <Switch id="cy-self" checked={selfReviews} onCheckedChange={setSelfReviews} />
              </CheckField>
              <fieldset className="space-y-3">
                <legend className="mb-2 text-sm font-medium text-foreground">Questions</legend>
                <ol className="space-y-3">
                  {qs.map((q, i) => (
                    <li key={q.key} className="space-y-2 rounded-lg border border-border bg-card p-3">
                      <div className="flex items-center gap-2">
                        <span className="text-xs tabular-nums text-muted-foreground">{i + 1}</span>
                        <Input aria-label={`Question ${i + 1}`} maxLength={200} value={q.label} onChange={(e) => setQ(i, { label: e.target.value })} />
                      </div>
                      <div className="flex flex-wrap items-center gap-3 pl-5">
                        <Dropdown aria-label={`Answer type for question ${i + 1}`} size="sm" className="w-40" value={q.type} onChange={(t) => setQ(i, { type: t as ReviewQuestion['type'] })} options={[{ value: 'rating', label: 'Rating, 1 to 5' }, { value: 'text', label: 'Written answer' }]} />
                        <CheckField id={`cy-req-${q.key}`} label="Required"><Checkbox id={`cy-req-${q.key}`} checked={q.required} onCheckedChange={(c) => setQ(i, { required: c === true })} /></CheckField>
                        <span className="ml-auto flex gap-1">
                          <Button type="button" size="icon-sm" variant="ghost" aria-label={`Move question ${i + 1} up`} disabled={i === 0} onClick={() => move(i, -1)}><Icon name="arrow_upward" size={16} /></Button>
                          <Button type="button" size="icon-sm" variant="ghost" aria-label={`Move question ${i + 1} down`} disabled={i === qs.length - 1} onClick={() => move(i, 1)}><Icon name="arrow_downward" size={16} /></Button>
                          <Button type="button" size="icon-sm" variant="ghost" aria-label={`Remove question ${i + 1}`} onClick={() => setQs(qs.filter((_, j) => j !== i))}><Icon name="delete" size={16} /></Button>
                        </span>
                      </div>
                    </li>
                  ))}
                </ol>
                {qs.length === 0 && <p className="text-sm text-muted-foreground">With no questions, reviewers give one rating and write notes.</p>}
                {qs.length < 20 && <Button type="button" size="sm" variant="ghost" onClick={() => setQs([...qs, { key: nextKey(), label: '', type: 'text', required: false }])}>{NEW} Add a question</Button>}
              </fieldset>
              <FormError message={error} />
            </FormStack>
          </SheetBody>
          <SheetFooter>
            <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={busy || !ready}>Start cycle</Button>
          </SheetFooter>
        </form>
      </SheetContent>
    </Sheet>
  );
}

/** Operations → People → Reviews: the cycles, who has written what, and links into each review. */
export function ReviewsPage() {
  const me = useMe();
  const manager = can(me, 'org.manage');
  const c = useData('review-cycles', () => cycles(), []);
  const r = useData('reviews', () => reviews(), []);
  const act = useAct(c.reload, r.reload);
  const [starting, setStarting] = useState(false);
  const all = rows(r.data);
  const shown = rows(c.data).filter((x) => manager || all.some((v) => v.cycleId === x.id));
  const toWrite = all.filter((v) => v.mine && v.status === 'pending' && v.cycleStatus === 'open');

  return (
    <Page
      title="People operations"
      description="Joining and leaving, time off, reviews and one-to-ones."
      toolbar={<PeopleTabs current="reviews" />}
      actions={manager && <Button size="sm" onClick={() => setStarting(true)}>{NEW} Start a cycle</Button>}
    >
      <div className="space-y-8">
        {(c.error ?? r.error) && <p role="alert" className="text-sm text-destructive">{c.error ?? r.error}</p>}
        {toWrite.length > 0 && (
          <Section title="To write">
            <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {toWrite.map((v) => (
                <li key={v.id} className="flex items-center gap-3 rounded-lg border border-border bg-card p-3">
                  <PersonAvatar membershipId={v.revieweeId} name={v.revieweeName} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium text-foreground">{v.kind === 'self' ? 'Your self-review' : v.revieweeName}</p>
                    <p className="truncate text-xs text-muted-foreground">{v.cycleName}{Object.keys(v.answers).length > 0 ? ' · started' : ''}</p>
                  </div>
                  <Button size="sm" asChild><Link href={`/operations/people/reviews/${v.id}`} aria-label={`${Object.keys(v.answers).length ? 'Continue' : 'Write'} ${whose(v).toLowerCase()}`}>{Object.keys(v.answers).length ? 'Continue' : 'Write'}</Link></Button>
                </li>
              ))}
            </ul>
          </Section>
        )}
        {c.data && r.data && shown.length === 0 && <EmptyState icon="rate_review" title="No reviews yet" description={manager ? 'Starting a cycle asks each manager to review the people who report to them.' : 'Reviews you write, and yours once written, show up here.'} cta={manager ? { label: 'Start a cycle', onClick: () => setStarting(true) } : undefined} />}
        {shown.map((x: Cycle) => {
          const list = all.filter((v) => v.cycleId === x.id);
          return (
            <Section
              key={x.id}
              title={<span className="flex flex-wrap items-center gap-2">{x.name}<StatusBadge status={x.status} /></span>}
              description={`${dateRange(x.startsOn, x.endsOn)} · ${list.filter((v) => v.status === 'submitted').length} of ${list.length} written${x.questions.length ? ` · ${x.questions.length} questions` : ''}${x.selfReviews ? ' · with self-reviews' : ''}`}
              actions={manager && x.status === 'open' && <Button size="sm" variant="outline" aria-label={`Close ${x.name}`} onClick={() => { if (window.confirm(`Close ${x.name}? No more reviews can be written in it.`)) void act(() => closeCycle(x.id)); }}>Close cycle</Button>}
            >
              <DataList
                label={`Reviews in ${x.name}`}
                rows={list}
                rowKey={(v) => v.id}
                columns={[
                  { key: 'who', header: 'Person', className: 'max-w-96', sort: (v) => v.revieweeName, cell: (v) => <span className="flex items-center gap-2 font-medium text-foreground"><PersonAvatar membershipId={v.revieweeId} name={v.revieweeName} size="sm" />{v.revieweeName}{v.kind === 'self' && <Badge variant="neutral">Self</Badge>}</span> },
                  { key: 'by', header: 'Written by', sort: (v) => v.reviewerName, cell: (v) => (v.kind === 'self' ? '–' : v.reviewerName) },
                  { key: 'status', header: 'Status', sort: (v) => v.status, cell: (v) => <StatusBadge status={v.status === 'submitted' ? 'done' : 'pending'} label={v.status === 'submitted' ? 'Written' : Object.keys(v.answers).length ? 'Started' : 'Not written yet'} /> },
                  { key: 'rating', header: 'Rating', align: 'right', sort: (v) => v.rating ?? null, cell: (v) => (v.status === 'submitted' && v.rating ? `${v.rating} of 5` : '–') },
                  { key: 'open', header: '', align: 'right', cell: (v) => (v.status === 'submitted' || v.mine) && <Button size="sm" variant="ghost" asChild><Link href={`/operations/people/reviews/${v.id}`} aria-label={`Open ${v.kind === 'self' && v.mine ? 'your self-review' : `the review of ${v.revieweeName}`}`}>{v.status === 'submitted' || x.status === 'closed' ? 'Read' : 'Write'}</Link></Button> },
                ]}
                empty={<p className="text-sm text-muted-foreground">Nobody has a manager recorded, so there is nothing to review.</p>}
              />
            </Section>
          );
        })}
      </div>
      {starting && <CycleEditor onClose={() => setStarting(false)} onStarted={async () => { await Promise.all([c.reload(), r.reload()]); }} />}
    </Page>
  );
}

/** Five choices as one group of buttons, each saying what the number means. */
function RatingChoice({ id, value, onChange }: { id: string; value: string; onChange: (v: string) => void }) {
  return (
    <div role="radiogroup" aria-labelledby={id} className="grid gap-2 sm:grid-cols-5">
      {RATINGS.map((r) => (
        <button
          key={r.value}
          type="button"
          role="radio"
          aria-checked={value === r.value}
          onClick={() => onChange(r.value)}
          className={cn('flex flex-col items-center gap-1 rounded-lg border px-2 py-3 text-center transition-colors focus-visible:ring-2 focus-visible:ring-ring', value === r.value ? 'border-primary bg-primary-subtle text-foreground' : 'border-border bg-card text-body hover:border-primary/50')}
        >
          <span className="font-display text-section font-semibold tabular-nums">{r.value}</span>
          <span className="text-xs">{r.label}</span>
        </button>
      ))}
    </div>
  );
}

/**
 * One review, written a question at a time: progress at the top, Back and Next, a draft saved as you go
 * between steps, then a last page to check every answer before submitting. Once submitted, or when the
 * cycle has closed, it reads as answers.
 */
export function ReviewPage({ id }: { id: string }) {
  const router = useRouter();
  const r = useData('reviews', () => reviews(), []);
  const review = rows(r.data).find((v) => v.id === id);
  const crumb = <Link href="/operations/people/reviews" className="hover:underline">Reviews</Link>;
  if (!review) return <Page title={r.data ? 'Review not found' : r.error ? 'Review' : 'Loading…'} breadcrumb={crumb}>{r.error && <p role="alert" className="text-sm text-destructive">{r.error}</p>}</Page>;
  const writable = review.mine && review.status === 'pending' && review.cycleStatus === 'open';
  return (
    <Page
      title={whose(review)}
      breadcrumb={crumb}
      description={<span className="flex flex-wrap items-center gap-2">{review.cycleName}{review.kind === 'manager' && review.mine && ` · ${review.revieweeName} can read it once you submit`}<StatusBadge status={review.status === 'submitted' ? 'done' : 'pending'} label={review.status === 'submitted' ? 'Submitted' : 'Not submitted'} /></span>}
    >
      {writable
        ? <Stepper key={review.id} review={review} onSubmitted={async () => { toast('Review submitted.'); await r.reload(); router.push('/operations/people/reviews'); }} />
        : <div className="max-w-2xl rounded-lg border border-border bg-card p-6"><ReviewAnswers review={review} /></div>}
    </Page>
  );
}

function Stepper({ review, onSubmitted }: { review: Review; onSubmitted: () => Promise<void> }) {
  const qs = questionsOf(review);
  const legacy = review.questions.length === 0;
  const [answers, setAnswers] = useState<Record<string, string>>(() => answersOf(review));
  const [step, setStep] = useState(() => Math.max(0, qs.findIndex((q) => !answersOf(review)[q.key])));
  const [saved, setSaved] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const total = qs.length;
  const reviewing = step >= total;
  const q = qs[Math.min(step, total - 1)]!;
  const value = answers[q.key] ?? '';
  const body = () => (legacy ? { rating: answers.__rating ? Number(answers.__rating) : null, notes: answers.__notes ?? '' } : { answers });
  const missing = qs.filter((x) => x.required && !answers[x.key]?.trim());

  const save = async () => {
    try {
      await saveReviewDraft(review.id, body());
      setSaved(new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }));
      setError(null);
    } catch (err) {
      setError(errorMessage(err));
    }
  };
  const go = async (to: number) => {
    setStep(to);
    await save();
  };
  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      await submitReview(review.id, body());
      await onSubmitted();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="max-w-2xl space-y-6">
      <div>
        <div className="mb-2 flex items-center justify-between text-xs text-muted-foreground">
          <span>{reviewing ? 'Check and submit' : `Question ${step + 1} of ${total}`}</span>
          {saved && <span role="status">Draft saved {saved}</span>}
        </div>
        <div className="h-1.5 overflow-hidden rounded-full bg-secondary" role="progressbar" aria-label="Progress" aria-valuemin={0} aria-valuemax={total} aria-valuenow={Math.min(step, total)}>
          <div className="h-full rounded-full bg-primary transition-[width]" style={{ width: `${(Math.min(step, total) / total) * 100}%` }} />
        </div>
      </div>

      {!reviewing ? (
        <div className="space-y-4 rounded-lg border border-border bg-card p-6">
          <h2 id={`rq-${q.key}`} className="font-display text-section font-semibold text-foreground">{q.label}{!q.required && <span className="ml-2 text-sm font-normal text-muted-foreground">(optional)</span>}</h2>
          {q.type === 'rating'
            ? <RatingChoice id={`rq-${q.key}`} value={value} onChange={(v) => setAnswers({ ...answers, [q.key]: v })} />
            : <Textarea aria-labelledby={`rq-${q.key}`} rows={8} maxLength={legacy ? 10000 : 5000} value={value} onChange={(e) => setAnswers({ ...answers, [q.key]: e.target.value })} />}
        </div>
      ) : (
        <div className="space-y-4 rounded-lg border border-border bg-card p-6">
          <ReviewAnswers review={{ ...review, ...(legacy ? { rating: answers.__rating ? Number(answers.__rating) : null, notes: answers.__notes ?? '' } : { answers }) }} />
          {missing.length > 0 && <p role="alert" className="text-sm text-destructive">Answer {missing.map((m) => `“${m.label}”`).join(', ')} before submitting.</p>}
        </div>
      )}

      <FormError message={error} />
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="ghost" disabled={step === 0} onClick={() => void go(step - 1)}><Icon name="arrow_back" size={16} /> Back</Button>
        <span className="flex-1" />
        <Button variant="secondary" onClick={() => void save()}>Save draft</Button>
        {!reviewing
          ? <Button disabled={q.required && !value.trim()} onClick={() => void go(step + 1)}>{step === total - 1 ? 'Check answers' : 'Next'} <Icon name="arrow_forward" size={16} /></Button>
          : <Button disabled={busy || missing.length > 0} onClick={() => void submit()}>Submit</Button>}
      </div>
      {!reviewing && (
        <nav aria-label="Questions" className="flex flex-wrap gap-1">
          {qs.map((x, i) => (
            <button key={x.key} type="button" aria-current={i === step ? 'step' : undefined} aria-label={`Question ${i + 1}${answers[x.key] ? ', answered' : ''}`} onClick={() => void go(i)} className={cn('size-7 rounded-full text-xs tabular-nums focus-visible:ring-2 focus-visible:ring-ring', i === step ? 'bg-primary text-primary-foreground' : answers[x.key] ? 'bg-primary-subtle text-primary-subtle-foreground' : 'bg-secondary text-muted-foreground')}>{i + 1}</button>
          ))}
        </nav>
      )}
      <p className="text-xs text-muted-foreground">You can&apos;t change a review once it&apos;s submitted.</p>
    </div>
  );
}

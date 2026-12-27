'use client';

import { useEffect, useRef, useState } from 'react';
import {
  Badge,
  Button,
  Checkbox,
  CheckField,
  Dropdown,
  Field,
  Heading,
  Input,
  Page,
  Textarea,
  toast,
} from '@company-brain/design-system';

import { errorMessage } from '@/lib/api';
import { listProjects } from '@/lib/work';
import { DRAFT_KINDS, deleteDraft, draftToTasks, generateDraft, getDrafts, getVersions, type Draft, type DraftKind } from '@/lib/insights-ai';
import { useData } from '@/lib/use-data';

const LABEL: Record<DraftKind, string> = {
  sop: 'Procedure (SOP)', policy: 'Policy', brief: 'Brief', email: 'Email', announcement: 'Announcement', agenda: 'Meeting agenda', report: 'Report',
  rewrite: 'Rewrite my text', translate: 'Translate my text', deck: 'Slide deck outline', tracker: 'Tracker (tasks)',
};

/** AI → Studio: write procedures, emails, agendas, decks and trackers. Drafts are private, versioned, and never saved anywhere else without you. */
/** `draft` (a draft's root id, from ?draft=) opens that draft once the list has loaded; Work → Drafts links here. */
export function StudioPage({ draft }: { draft?: string } = {}) {
  const drafts = useData('studio-drafts', () => getDrafts(), []);
  const [kind, setKind] = useState<DraftKind>('sop');
  const [prompt, setPrompt] = useState('');
  const [tone, setTone] = useState('');
  const [audience, setAudience] = useState('');
  const [language, setLanguage] = useState('');
  const [sourceText, setSourceText] = useState('');
  const [knowledge, setKnowledge] = useState(false);
  const [busy, setBusy] = useState(false);
  const [current, setCurrent] = useState<Draft | null>(null);
  const [versions, setVersions] = useState<Draft[]>([]);
  const [projectId, setProjectId] = useState('');
  const projects = useData('studio-projects', () => listProjects(), []);
  // Only projects the person can edit can take new tasks.
  const editable = (Array.isArray(projects.data) ? projects.data : []).filter((p) => !p.archived && (p.access === 'editor' || p.access === 'owner'));
  const list = Array.isArray(drafts.data) ? drafts.data : [];
  const needsText = kind === 'rewrite' || kind === 'translate';

  const open = async (d: Draft) => {
    setCurrent(d);
    try { const v = await getVersions(d.rootId); setVersions(Array.isArray(v) ? v : []); } catch { setVersions([d]); }
  };
  const opened = useRef(false);
  useEffect(() => {
    if (!draft || opened.current) return;
    const found = list.find((d) => d.rootId === draft);
    if (found) {
      opened.current = true;
      void open(found);
    }
  });

  const generate = async (revise?: Draft) => {
    setBusy(true);
    try {
      const d = await generateDraft({
        kind: revise?.kind ?? kind, prompt, tone: tone || undefined, audience: audience || undefined, language: language || undefined,
        sourceText: needsText ? sourceText : undefined, useCompanyKnowledge: knowledge, reviseDraftId: revise?.id,
      });
      setPrompt('');
      void drafts.reload();
      await open(d);
    } catch (e) { toast(errorMessage(e)); } finally { setBusy(false); }
  };

  const tasks = async () => {
    if (!current) return;
    try { const r = await draftToTasks(current.id, projectId.trim()); toast(`Created ${r.created} tasks.`); } catch (e) { toast(errorMessage(e)); }
  };
  const remove = async () => {
    if (!current) return;
    try { await deleteDraft(current.rootId); setCurrent(null); setVersions([]); void drafts.reload(); } catch (e) { toast(errorMessage(e)); }
  };

  return (
    <Page title="Studio" description="Drafts, reports and rewrites, written with company knowledge you can already read."><div className="grid gap-8 md:grid-cols-2">
        <section aria-label="Write something" className="space-y-5">
          <Field id="st-kind" label="What to write">
            <Dropdown id="st-kind" value={kind} onChange={(v) => setKind(v as DraftKind)} options={DRAFT_KINDS.map((k) => ({ value: k, label: LABEL[k] }))} /></Field>
          <Field id="st-prompt" label="What it should say">
            <Textarea id="st-prompt" value={prompt} onChange={(e) => setPrompt(e.target.value)} rows={4} /></Field>
          {needsText && <Field id="st-source" label="Your text"><Textarea id="st-source" value={sourceText} onChange={(e) => setSourceText(e.target.value)} rows={4} /></Field>}
          <div className="grid gap-4 sm:grid-cols-3">
            <Field id="st-tone" label="Tone"><Input id="st-tone" value={tone} onChange={(e) => setTone(e.target.value)} /></Field>
            <Field id="st-aud" label="Audience"><Input id="st-aud" value={audience} onChange={(e) => setAudience(e.target.value)} /></Field>
            <Field id="st-lang" label="Language"><Input id="st-lang" value={language} onChange={(e) => setLanguage(e.target.value)} /></Field>
          </div>
          <CheckField id="st-know" label="Use company knowledge I can already read"><Checkbox id="st-know" checked={knowledge} onCheckedChange={(v) => setKnowledge(v === true)} /></CheckField>
          <Button size="sm" disabled={busy || prompt.trim() === ''} onClick={() => void generate()}>Write draft</Button>
          <Heading as="h2" size="card" className="pt-2">Your drafts</Heading>
          {list.length === 0 && <p className="text-muted-foreground">Nothing yet.</p>}
          <ul className="space-y-1">
            {list.map((d) => <li key={d.rootId}><Button size="sm" variant="link" onClick={() => void open(d)}>{d.title || LABEL[d.kind]} (v{d.version})</Button></li>)}
          </ul>
        </section>
        <section aria-label="Draft" className="space-y-3">
          {!current && <p className="text-muted-foreground">Pick or write a draft to see it here.</p>}
          {current && (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="outline">{LABEL[current.kind]}</Badge><Badge variant="neutral">Version {current.version}</Badge>
                {versions.length > 1 && <span className="text-muted-foreground">{versions.length} versions</span>}
              </div>
              <pre className="whitespace-pre-wrap rounded-md border border-border p-3 text-foreground">{current.content}</pre>
              {current.sources.length > 0 && <p className="text-muted-foreground">Used: {current.sources.join(', ')}</p>}
              <p className="text-muted-foreground">Check anything marked [to be confirmed] before you use it.</p>
              <div className="flex flex-wrap gap-1">
                <Button size="sm" variant="outline" disabled={busy || prompt.trim() === ''} onClick={() => void generate(current)}>Revise with my instructions</Button>
                <Button size="sm" variant="outline" onClick={() => void navigator.clipboard?.writeText(current.content)}>Copy</Button>
                <Button size="sm" variant="danger" onClick={() => void remove()}>Delete draft</Button>
              </div>
              {current.kind === 'tracker' && (
                <div className="flex items-end gap-4">
                  <Field id="st-proj" label="Project for the tasks" className="grow">
                    <Dropdown id="st-proj" value={projectId} onChange={(v) => setProjectId(v)} options={[{ value: '', label: 'Choose a project' }, ...editable.map((p) => ({ value: p.id, label: `${p.key} · ${p.name}` }))]} />
                  </Field>
                  <Button size="sm" disabled={projectId.trim() === ''} onClick={() => void tasks()}>Create tasks</Button>
                </div>
              )}
            </>
          )}
        </section>
      </div>
    </Page>
  );
}

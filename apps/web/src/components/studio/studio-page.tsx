'use client';

import { useEffect, useRef, useState } from 'react';
import { Badge, Button, Checkbox, Label, Textarea, toast } from '@company-brain/design-system';

import { errorMessage } from '@/lib/api';
import { listProjects } from '@/lib/work';
import { DRAFT_KINDS, deleteDraft, draftToTasks, generateDraft, getDrafts, getVersions, type Draft, type DraftKind } from '@/lib/insights-ai';
import { useData } from '@/lib/use-data';

const LABEL: Record<DraftKind, string> = {
  sop: 'Procedure (SOP)', policy: 'Policy', brief: 'Brief', email: 'Email', announcement: 'Announcement', agenda: 'Meeting agenda', report: 'Report',
  rewrite: 'Rewrite my text', translate: 'Translate my text', deck: 'Slide deck outline', tracker: 'Tracker (tasks)',
};
const field = 'w-full rounded border border-border bg-background px-2 py-1 text-xs';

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
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex h-12 shrink-0 items-center border-b border-border px-4"><h1 className="text-sm font-semibold text-foreground">Studio</h1></header>
      <div className="grid min-h-0 flex-1 gap-4 overflow-y-auto p-4 md:grid-cols-2">
        <section aria-label="Write something" className="space-y-2 text-xs">
          <div><Label htmlFor="st-kind">What to write</Label>
            <select id="st-kind" className={field} value={kind} onChange={(e) => setKind(e.target.value as DraftKind)}>
              {DRAFT_KINDS.map((k) => <option key={k} value={k}>{LABEL[k]}</option>)}
            </select></div>
          <div><Label htmlFor="st-prompt">What it should say</Label>
            <Textarea id="st-prompt" value={prompt} onChange={(e) => setPrompt(e.target.value)} rows={4} /></div>
          {needsText && <div><Label htmlFor="st-source">Your text</Label><Textarea id="st-source" value={sourceText} onChange={(e) => setSourceText(e.target.value)} rows={4} /></div>}
          <div className="grid grid-cols-3 gap-2">
            <div><Label htmlFor="st-tone">Tone</Label><input id="st-tone" className={field} value={tone} onChange={(e) => setTone(e.target.value)} /></div>
            <div><Label htmlFor="st-aud">Audience</Label><input id="st-aud" className={field} value={audience} onChange={(e) => setAudience(e.target.value)} /></div>
            <div><Label htmlFor="st-lang">Language</Label><input id="st-lang" className={field} value={language} onChange={(e) => setLanguage(e.target.value)} /></div>
          </div>
          <div className="flex items-center gap-2">
            <Checkbox id="st-know" checked={knowledge} onCheckedChange={(v) => setKnowledge(v === true)} />
            <Label htmlFor="st-know">Use company knowledge I can already read</Label>
          </div>
          <Button size="sm" disabled={busy || prompt.trim() === ''} onClick={() => void generate()}>Write draft</Button>
          <h2 className="pt-2 text-xs font-semibold text-foreground">Your drafts</h2>
          {list.length === 0 && <p className="text-muted-foreground">Nothing yet.</p>}
          <ul className="space-y-1">
            {list.map((d) => <li key={d.rootId}><Button size="sm" variant="link" onClick={() => void open(d)}>{d.title || LABEL[d.kind]} (v{d.version})</Button></li>)}
          </ul>
        </section>
        <section aria-label="Draft" className="space-y-2 text-xs">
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
                <div className="flex items-end gap-2">
                  <div className="grow">
                    <Label htmlFor="st-proj">Project for the tasks</Label>
                    <select id="st-proj" className={field} value={projectId} onChange={(e) => setProjectId(e.target.value)}>
                      <option value="">Choose a project</option>
                      {editable.map((p) => <option key={p.id} value={p.id}>{p.key} · {p.name}</option>)}
                    </select>
                  </div>
                  <Button size="sm" disabled={projectId.trim() === ''} onClick={() => void tasks()}>Create tasks</Button>
                </div>
              )}
            </>
          )}
        </section>
      </div>
    </div>
  );
}

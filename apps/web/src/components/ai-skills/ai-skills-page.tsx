'use client';

import { useState } from 'react';
import { Badge, Button, Input, Label, toast } from '@company-brain/design-system';

import { errorMessage } from '@/lib/api';
import { getCatalogue, runSkill, type RunResult } from '@/lib/skills';
import { useData } from '@/lib/use-data';

const KIND: Record<string, string> = { READ: 'Reads', DRAFT: 'Drafts', CHANGE: 'Changes data' };

/** Admin → AI skills: the reviewed skills and tools the AI can use, and a way to try a skill and see each step it took. */
export function AiSkillsPage() {
  const catalogue = useData('ai-skills', () => getCatalogue(), undefined);
  const skills = Array.isArray(catalogue.data?.skills) ? catalogue.data.skills : [];
  const tools = Array.isArray(catalogue.data?.tools) ? catalogue.data.tools : [];
  const [skill, setSkill] = useState('');
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<RunResult | null>(null);
  const chosen = skill || skills[0]?.name || '';

  const run = async () => {
    setBusy(true);
    try {
      setResult(await runSkill(chosen, input));
    } catch (e) {
      toast(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex h-12 shrink-0 items-center border-b border-border px-4"><h1 className="text-sm font-semibold text-foreground">AI skills and tools</h1></header>
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
        {catalogue.error && <p role="alert" className="text-sm text-destructive">{catalogue.error}</p>}
        <p className="text-xs text-muted-foreground">Skills are reviewed ways of asking the AI to do one job. Tools run as you, so they can never reach more than you can. Nothing here changes data.</p>
        <div className="grid gap-3 lg:grid-cols-2">
          <section aria-label="Skills" className="rounded-md border border-border p-3">
            <h2 className="mb-1 text-sm font-semibold text-foreground">Skills</h2>
            <ul className="space-y-2">
              {skills.map((s) => (
                <li key={s.name}>
                  <p className="text-xs font-semibold text-foreground">{s.name}</p>
                  <p className="text-xs text-muted-foreground">{s.description}</p>
                  <p className="text-xs text-muted-foreground">Uses: {s.tools.join(', ')}. Up to {s.maxSteps} steps.</p>
                </li>
              ))}
            </ul>
          </section>
          <section aria-label="Tools" className="rounded-md border border-border p-3">
            <h2 className="mb-1 text-sm font-semibold text-foreground">Tools</h2>
            <ul className="space-y-2">
              {tools.map((t) => (
                <li key={t.name}>
                  <p className="flex items-center gap-2 text-xs font-semibold text-foreground">{t.name}<Badge variant={t.kind === 'CHANGE' ? 'warning' : 'neutral'}>{KIND[t.kind] ?? t.kind}</Badge></p>
                  <p className="text-xs text-muted-foreground">{t.description}</p>
                </li>
              ))}
            </ul>
          </section>
        </div>
        <section aria-label="Try a skill" className="space-y-2 rounded-md border border-border p-3">
          <h2 className="text-sm font-semibold text-foreground">Try a skill</h2>
          <div className="grid gap-2 sm:grid-cols-[200px_1fr]">
            <div>
              <Label htmlFor="skill-pick">Skill</Label>
              <select id="skill-pick" className="w-full rounded border border-border bg-background px-2 py-1 text-xs" value={chosen} onChange={(e) => setSkill(e.target.value)}>
                {skills.map((s) => <option key={s.name} value={s.name}>{s.name}</option>)}
              </select>
            </div>
            <div><Label htmlFor="skill-input">What do you want done?</Label><Input id="skill-input" value={input} onChange={(e) => setInput(e.target.value)} /></div>
          </div>
          <Button size="sm" disabled={busy || !chosen || !input.trim()} onClick={() => void run()}>Run skill</Button>
          {result && (
            <div aria-live="polite" className="space-y-2 border-t border-border pt-2">
              <p className="whitespace-pre-wrap text-xs text-foreground">{result.text || 'No answer.'}</p>
              {!result.valid && <p role="alert" className="text-xs text-destructive">Not accepted: {result.problem}</p>}
              <ul aria-label="Steps" className="space-y-1">
                {result.steps.map((s, i) => (
                  <li key={`${s.name}-${i}`} className="text-xs text-muted-foreground">{s.kind} {s.name}: {s.ok ? 'ok' : (s.note ?? 'failed')}</li>
                ))}
              </ul>
              <p className="text-xs text-muted-foreground">{result.modelCalls} model call(s).</p>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

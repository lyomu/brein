'use client';

import { useEffect, useState } from 'react';
import { Badge, Button, Card, EmptyState, Page, Section, Switch, toast } from '@company-brain/design-system';
import type { Schema } from '@company-brain/api-client';

import { client, errorMessage, unwrap } from '@/lib/api';
import { preview } from '@/lib/api-call';
import { useData } from '@/lib/use-data';
import { pagePath } from '@/lib/company';

type Policy = Schema<'AiPolicyView'>;

const sample: Policy = { configuredProviders: ['anthropic', 'openai'] };

const NAMES: Record<string, { name: string; note: string }> = {
  anthropic: { name: 'Anthropic (Claude)', note: 'The default for answers, briefings and agents.' },
  openai: { name: 'OpenAI', note: 'Used only where it is allowed and set up.' },
  azure: { name: 'Azure OpenAI', note: 'Models hosted in your own Azure tenant.' },
  bedrock: { name: 'Amazon Bedrock', note: 'Models hosted in your own AWS account.' },
  google: { name: 'Google (Gemini)', note: 'Used only where it is allowed and set up.' },
  ollama: { name: 'Self-hosted models', note: 'Models running on your own servers.' },
};

const label = (id: string) => NAMES[id] ?? { name: id, note: '' };

/**
 * Administration → AI providers: which of the server's AI providers this workspace may use, or AI off entirely
 * (blueprint §10.4, "control over models"). Uses the provider policy the AI gateway already enforces.
 */
export function AiProvidersPage() {
  const loaded = useData('ai-policy', () => preview(sample, () => unwrap(client.GET('/api/v1/ai/policy'))), sample);
  const [allowed, setAllowed] = useState<string[] | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => setAllowed(loaded.data?.allowedProviders ?? null), [loaded.data]);

  if (loaded.error && !loaded.data) {
    return (
      <Page title="AI providers">
        <EmptyState icon="lock" title="Only owners and admins can choose AI providers" description={loaded.error} />
      </Page>
    );
  }

  const data = loaded.data ?? sample;
  const configured = data.configuredProviders;
  const off = allowed !== null && allowed.length === 0;
  const isOn = (id: string) => allowed === null || allowed.includes(id);
  const saved = data.allowedProviders ?? null;
  const dirty = JSON.stringify(allowed === null ? null : [...allowed].sort()) !== JSON.stringify(saved === null ? null : [...saved].sort());

  function toggle(id: string, on: boolean) {
    const current = allowed ?? configured;
    const next = on ? [...new Set([...current, id])] : current.filter((p) => p !== id);
    // Every provider allowed is the same as no limit, so new providers set up later are allowed too.
    setAllowed(configured.every((p) => next.includes(p)) ? null : next);
  }

  async function save() {
    setSaving(true);
    try {
      const view = await unwrap(client.PUT('/api/v1/ai/policy', { body: { allowedProviders: allowed ?? undefined } }));
      setAllowed(view.allowedProviders ?? null);
      loaded.reload();
      toast.success(off ? 'AI is off for this workspace.' : 'AI providers saved.');
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Page
      title="AI providers"
      description="Which AI providers this workspace may send work to. Turning one off stops every feature and agent from using it."
      actions={
        <Button onClick={() => void save()} disabled={!dirty || saving} loading={saving}>
          Save
        </Button>
      }
    >
      <div className="max-w-3xl space-y-6">
        <Section title="Providers">
          {configured.length === 0 ? (
            <EmptyState icon="smart_toy" title="No AI provider is set up on this installation" description="Your operator adds providers to the server; then they appear here." />
          ) : (
            <Card className="divide-y divide-border">
              {configured.map((id) => (
                <div key={id} className="flex items-center justify-between gap-4 p-4">
                  <div>
                    <p className="text-sm font-medium text-foreground">{label(id).name}</p>
                    {label(id).note && <p className="text-sm text-muted-foreground">{label(id).note}</p>}
                  </div>
                  <div className="flex items-center gap-3">
                    <Badge variant={isOn(id) && !off ? 'success' : 'neutral'}>{isOn(id) && !off ? 'Allowed' : 'Off'}</Badge>
                    <Switch aria-label={`Allow ${label(id).name}`} checked={isOn(id) && !off} disabled={off} onCheckedChange={(v) => toggle(id, v)} />
                  </div>
                </div>
              ))}
            </Card>
          )}
        </Section>

        <Section title="Turn AI off">
          <Card className="flex items-start justify-between gap-4 p-4">
            <div>
              <p className="text-sm font-medium text-foreground">AI off for the whole workspace</p>
              <p className="text-sm text-muted-foreground">
                Company AI, briefings, writing help and agents stop until it is turned back on. Nothing is deleted.
              </p>
            </div>
            <Switch aria-label="Turn AI off for the whole workspace" checked={off} onCheckedChange={(v) => setAllowed(v ? [] : null)} />
          </Card>
        </Section>

        <p className="text-sm text-muted-foreground">
          Spending limits are under <a href={pagePath('/admin/ai-usage')} className="underline underline-offset-2">AI usage</a>; which tools agents may call is
          under <a href={pagePath('/admin/ai-skills')} className="underline underline-offset-2">AI skills</a>.
        </p>
      </div>
    </Page>
  );
}

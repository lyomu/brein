'use client';

import { useEffect, useState } from 'react';
import { Badge, Card, EmptyState, Page, Section, Switch, toast } from '@company-brain/design-system';

import { errorMessage } from '@/lib/api';
import { getAiFeatures, saveAiFeatures, type AiFeaturesView } from '@/lib/ai-controls';
import { useData } from '@/lib/use-data';

/**
 * Administration → AI features (AC-3): the guest switch, then a switch for each AI feature with what it reads and what
 * happens when it's off. Changes apply at once. A feature waiting on decision d-06 stays off whatever its switch says.
 */
export function AiFeaturesPage() {
  const loaded = useData('ai-features', getAiFeatures, null);
  const [v, setV] = useState<AiFeaturesView | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    if (loaded.data) setV(loaded.data);
  }, [loaded.data]);

  if (loaded.error && !v) {
    return (
      <Page title="AI features">
        <EmptyState icon="toggle_on" title="Only people who manage AI can see this" description={loaded.error} />
      </Page>
    );
  }
  if (!v) return <Page title="AI features">{null}</Page>;

  const change = async (key: string, body: Parameters<typeof saveAiFeatures>[0]) => {
    setBusy(key);
    try {
      setV(await saveAiFeatures(body));
      toast('Saved.');
    } catch (e) {
      toast(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  return (
    <Page title="AI features" description="Choose which AI features this workspace uses. In every case the AI reads only what the person asking may open.">
      <Section title="Guests">
        <Card className="flex items-start justify-between gap-4 p-4">
          <div>
            <p className="text-sm font-medium text-foreground">Guests may use AI</p>
            <p className="text-sm text-muted-foreground">
              Guests can ask the assistant and use AI on pages, projects and meetings shared with them. Off removes AI from every guest’s screens and the
              server refuses their calls; their pages, projects and meetings still work.
            </p>
          </div>
          <Switch aria-label="Guests may use AI" checked={v.guestsMayUseAi} disabled={!v.canEdit || busy !== null}
            onCheckedChange={(on) => void change('guests', { guestsMayUseAi: on })} />
        </Card>
      </Section>

      <Section title="Features">
        <Card className="divide-y divide-border p-0">
          {v.features.map((f) => (
            <div key={f.key} className="flex items-start justify-between gap-4 p-4">
              <div className="min-w-0 space-y-1">
                <p className="flex flex-wrap items-center gap-2 text-sm font-medium text-foreground">
                  {f.name}
                  {f.serverOff && <Badge variant="neutral">Off until the data terms are agreed</Badge>}
                </p>
                <p className="text-sm text-muted-foreground"><span className="text-foreground">Reads: </span>{f.reads}</p>
                <p className="text-sm text-muted-foreground"><span className="text-foreground">When it’s off: </span>{f.whenOff}</p>
              </div>
              <Switch aria-label={f.name} checked={f.on} disabled={!v.canEdit || f.serverOff || busy !== null}
                onCheckedChange={(on) => void change(f.key, { features: { [f.key]: on } })} />
            </div>
          ))}
        </Card>
      </Section>
    </Page>
  );
}

'use client';

import { useEffect, useState } from 'react';
import { Button, Card, Combobox, Field, FormRow, Section, toast } from '@company-brain/design-system';

import { FormError } from '@/components/auth/auth-card';
import { errorMessage } from '@/lib/api';
import { setWorkspaceCurrency } from '@/lib/money';
import { financeSettings, setHomeCurrency, type FinanceSettings } from '@/lib/operations';
import { useData } from '@/lib/use-data';

/** Every ISO currency as a searchable option; those without a daily ECB rate say finance must set one. */
export function currencyOptions(settings: FinanceSettings, except?: string) {
  return (settings.currencyOptions ?? [])
    .filter((c) => c.code !== except)
    .map((c) => ({
      value: c.code,
      label: `${c.code}: ${c.name}`,
      hint: c.referenceRate ? undefined : 'No daily rate; finance sets one',
      keywords: [c.code, c.name],
    }));
}

/**
 * Workspace settings → Currency (ADR 0049): the one currency budgets, spending, approval limits, the ledger and every
 * amount without its own currency are shown in. It can only change while every record is still in it.
 */
export function CurrencySection() {
  const s = useData('finance-settings', () => financeSettings(), null);
  const settings = s.data;
  const [value, setValue] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  useEffect(() => { if (settings) setValue(settings.homeCurrency); }, [settings]);
  if (!settings) return null;

  const save = async () => {
    setSaving(true);
    try {
      await setHomeCurrency(value);
      setWorkspaceCurrency(value);
      setError(null);
      toast(`The workspace currency is now ${value}.`);
      await s.reload();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Section id="currency" title="Currency" description="Budgets, spending, approval limits, the ledger and amounts across the workspace are shown in it. It can only change while every record is still in it.">
      <Card className="space-y-2 p-4">
        <FormRow>
          <Field id="ws-currency" label="Workspace currency" className="min-w-64 flex-1">
            <Combobox id="ws-currency" aria-label="Workspace currency" value={value} disabled={!settings.canEdit} onChange={setValue}
              options={currencyOptions(settings)} placeholder="Choose a currency" searchPlaceholder="Search by code or name" emptyText="No currency matches." />
          </Field>
          {settings.canEdit && (
            <Button variant="secondary" disabled={!value || value === settings.homeCurrency} loading={saving} onClick={() => void save()}>Change</Button>
          )}
        </FormRow>
        {!settings.canEdit && <p className="text-xs text-muted-foreground">Finance managers can change it.</p>}
        <FormError message={error} />
      </Card>
    </Section>
  );
}

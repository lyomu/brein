'use client';

import Link from '@/lib/nav';
import { useEffect, useState } from 'react';
import {
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Dropdown,
  EmptyState,
  Field,
  Icon,
  Input,
  Page,
  Section,
} from '@company-brain/design-system';

import { FormError } from '@/components/auth/auth-card';
import { ActionMenu, rows, useAct } from '@/components/records/parts';
import { RecordForm } from '@/components/records/record-form';
import { errorMessage } from '@/lib/api';
import {
  addClientDocument,
  addDocumentTemplate,
  archiveDocumentTemplate,
  clientDocuments,
  type ClientDocument,
  deleteClientDocument,
  type DocumentDraft,
  type DocumentInput,
  type DocumentTemplate,
  documentTemplates,
  fieldLabel,
  ownFields,
  previewClientDocument,
  STANDARD_FIELDS,
  TARGET_FIELDS,
  updateDocumentTemplate,
} from '@/lib/business';
import { shortDate } from '@/lib/dates';
import { useData } from '@/lib/use-data';

const STATUS: Record<string, string> = { draft: 'Draft', active: 'Active', ended: 'Ended', terminated: 'Ended', expired: 'Ended' };

/** A client's documents, made from the company's templates, with the response targets they set (ADR 0055). */
export function ClientDocumentsSection({ customerId, customerName, archived, opened, onChanged }: {
  customerId: string;
  customerName: string;
  archived: boolean;
  /** A document to open at once, from a link such as an approved AI card. */
  opened?: string | null;
  onChanged?: () => Promise<void>;
}) {
  const docs = useData(`customer-${customerId}-documents`, () => clientDocuments(customerId), []);
  const [adding, setAdding] = useState(false);
  const [open, setOpen] = useState<string | null>(opened ?? null);
  const act = useAct(docs.reload, ...(onChanged ? [onChanged] : []));
  const items = rows(docs.data);

  return (
    <Section
      title="Documents"
      description="Agreements and other documents made from your company's templates."
      actions={<Button size="sm" variant="outline" disabled={archived} onClick={() => setAdding(true)}><Icon name="add" size={16} /> New document</Button>}
    >
      {docs.error && <p role="alert" className="text-sm text-destructive">{docs.error}</p>}
      {docs.data && items.length === 0 && <p className="text-sm text-muted-foreground">No documents for {customerName} yet.</p>}
      <ul className="divide-y divide-border rounded-lg border border-border">
        {items.map((d) => (
          <li key={d.id} className="p-3">
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" className="min-w-0 flex-1 text-left text-sm font-medium hover:underline" aria-expanded={open === d.id} onClick={() => setOpen(open === d.id ? null : d.id)}>
                {d.title}
              </button>
              {d.contractStatus && <Badge variant={d.contractStatus === 'active' ? 'success' : 'neutral'}>Contract {STATUS[d.contractStatus]?.toLowerCase() ?? d.contractStatus}</Badge>}
              {d.canDelete && (
                <Button size="icon-sm" variant="ghost" aria-label={`Delete ${d.title}`}
                  onClick={() => { if (window.confirm(`Delete “${d.title}”${d.contractId ? ' and its draft contract' : ''}?`)) void act(() => deleteClientDocument(d.id), 'Document deleted.'); }}>
                  <Icon name="delete" size={16} />
                </Button>
              )}
            </div>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {d.templateName ? `From ${d.templateName}` : 'From a template that was removed'} · {d.createdByName} · <time dateTime={d.createdAt}>{shortDate(d.createdAt)}</time>
            </p>
            {d.targets && <TargetsLine targets={d.targets} />}
            {open === d.id && <DocumentText body={d.body} />}
          </li>
        ))}
      </ul>
      {adding && <NewDocumentDialog customerId={customerId} onClose={() => setAdding(false)} onSaved={async (d) => { setOpen(d.id); await docs.reload(); await onChanged?.(); }} />}
    </Section>
  );
}

function TargetsLine({ targets: t }: { targets: NonNullable<ClientDocument['targets']> }) {
  return (
    <p className="mt-1 text-xs text-muted-foreground">
      <span className="font-medium text-foreground">Response targets {STATUS[t.status]?.toLowerCase()}:</span> first reply within {t.firstResponse}
      {t.resolution && <>, resolved within {t.resolution}</>}, {t.supportHours}.
      {t.status === 'draft' && ' They start when the contract is marked active.'}
    </p>
  );
}

/** A document's text, with what is still to be confirmed picked out. */
export function DocumentText({ body }: { body: string }) {
  const parts = body.split(/(\[to be confirmed: [^\]]+\])/g);
  return (
    <div className="mt-2 max-h-[28rem] overflow-y-auto whitespace-pre-wrap rounded-md border border-border bg-secondary/40 p-3 text-sm">
      {parts.map((p, i) => (p.startsWith('[to be confirmed:') ? <mark key={i} className="rounded bg-warning-subtle px-0.5 text-foreground">{p}</mark> : <span key={i}>{p}</span>))}
    </div>
  );
}

function NewDocumentDialog({ customerId, onClose, onSaved }: { customerId: string; onClose: () => void; onSaved: (d: ClientDocument) => Promise<void> }) {
  const templates = useData('crm-document-templates', () => documentTemplates(), []);
  const list = rows(templates.data);
  const [templateId, setTemplateId] = useState('');
  const [title, setTitle] = useState('');
  const [fields, setFields] = useState<Record<string, string>>({});
  const [targets, setTargets] = useState({ firstResponse: '', resolution: '', supportHours: 'Mon-Fri 08:00-17:00', timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone, startsOn: '', endsOn: '' });
  const [draft, setDraft] = useState<DocumentDraft | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const t = list.find((x) => x.id === templateId);

  const input = (): DocumentInput => ({
    templateId,
    title: title.trim() || null,
    fields: Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, v.trim()]).filter(([, v]) => v)),
    targets: t?.setsResponseTargets
      ? { ...targets, resolution: targets.resolution.trim() || null, endsOn: targets.endsOn || null }
      : null,
  });
  const targetsReady = !t?.setsResponseTargets || (targets.firstResponse.trim() && targets.supportHours.trim() && targets.timeZone.trim() && targets.startsOn);

  // The preview follows what is typed, a moment after typing stops.
  const key = JSON.stringify(input());
  useEffect(() => {
    if (!t || !targetsReady) { setDraft(null); return; }
    let live = true;
    const timer = setTimeout(() => {
      previewClientDocument(customerId, JSON.parse(key) as DocumentInput)
        .then((d) => { if (live) { setDraft(d); setError(null); } })
        .catch((err) => { if (live) { setDraft(null); setError(errorMessage(err)); } });
    }, 400);
    return () => { live = false; clearTimeout(timer); };
  }, [key, customerId, t, targetsReady]);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    e.stopPropagation();
    setBusy(true);
    setError(null);
    try {
      const made = await addClientDocument(customerId, input());
      await onSaved(made);
      onClose();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  const setTarget = (k: keyof typeof targets) => (e: React.ChangeEvent<HTMLInputElement>) => setTargets((s) => ({ ...s, [k]: e.target.value }));

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
        <form onSubmit={save}>
          <DialogHeader>
            <DialogTitle>New document</DialogTitle>
            <DialogDescription>Start from one of your company's templates. Anything you leave empty is marked to be confirmed.</DialogDescription>
          </DialogHeader>
          <div className="space-y-5 py-4">
            {templates.data && list.length === 0 ? (
              <EmptyState icon="description" title="No templates yet" description="Add your company's wording first." action={<Button asChild size="sm" variant="outline"><Link href="/operations/crm/templates">Document templates</Link></Button>} />
            ) : (
              <Field id="doc-template" label="Template">
                <Dropdown id="doc-template" value={templateId} onChange={(v) => { setTemplateId(v); setFields({}); }}
                  options={[{ value: '', label: 'Choose…', disabled: true }, ...list.map((x) => ({ value: x.id, label: x.name }))]} />
              </Field>
            )}
            {t && (
              <>
                <Field id="doc-title" label={<>Title <span className="font-normal text-muted-foreground">(optional)</span></>}>
                  <Input id="doc-title" maxLength={160} placeholder={`${t.name} for the client`} value={title} onChange={(e) => setTitle(e.target.value)} />
                </Field>
                {ownFields(t).length > 0 && (
                  <fieldset className="grid gap-4 sm:grid-cols-2">
                    <legend className="mb-2 text-sm font-medium">The template's fields</legend>
                    {ownFields(t).map((f) => (
                      <Field key={f} id={`doc-f-${f}`} label={fieldLabel(f)}>
                        <Input id={`doc-f-${f}`} maxLength={5000} value={fields[f] ?? ''} onChange={(e) => setFields((s) => ({ ...s, [f]: e.target.value }))} />
                      </Field>
                    ))}
                  </fieldset>
                )}
                {t.setsResponseTargets && (
                  <fieldset className="grid gap-4 sm:grid-cols-2">
                    <legend className="mb-2 text-sm font-medium">Response targets</legend>
                    <Field id="doc-first" label="First reply within" hint="Such as 4 hours"><Input id="doc-first" value={targets.firstResponse} onChange={setTarget('firstResponse')} /></Field>
                    <Field id="doc-res" label={<>Resolved within <span className="font-normal text-muted-foreground">(optional)</span></>} hint="Such as 3 days"><Input id="doc-res" value={targets.resolution} onChange={setTarget('resolution')} /></Field>
                    <Field id="doc-hours" label="Support hours" hint="Such as Mon-Fri 08:00-17:00, or 24/7"><Input id="doc-hours" value={targets.supportHours} onChange={setTarget('supportHours')} /></Field>
                    <Field id="doc-zone" label="Time zone"><Input id="doc-zone" value={targets.timeZone} onChange={setTarget('timeZone')} /></Field>
                    <Field id="doc-start" label="Starts on"><Input id="doc-start" type="date" value={targets.startsOn} onChange={setTarget('startsOn')} /></Field>
                    <Field id="doc-end" label={<>Ends on <span className="font-normal text-muted-foreground">(optional)</span></>}><Input id="doc-end" type="date" value={targets.endsOn} onChange={setTarget('endsOn')} /></Field>
                    <p className="text-xs text-muted-foreground sm:col-span-2">A draft contract is made with the document. The targets start only when someone marks that contract active.</p>
                  </fieldset>
                )}
                {draft && (
                  <section aria-label="Preview">
                    <h3 className="text-sm font-medium">{draft.title}</h3>
                    {draft.missing.length > 0 && <p className="text-xs text-muted-foreground">Still to be confirmed: {draft.missing.map(fieldLabel).join(', ')}.</p>}
                    <DocumentText body={draft.body} />
                  </section>
                )}
              </>
            )}
            <FormError message={error} />
          </div>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={busy || !t || !targetsReady}>Save document</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Operations → CRM → Document templates: the company's own wording, with {{fields}} to fill for each client. */
export function DocumentTemplatesPage() {
  const [archived, setArchived] = useState(false);
  const t = useData(archived ? 'crm-document-templates-archived' : 'crm-document-templates', () => documentTemplates(archived), []);
  const [form, setForm] = useState<{ template?: DocumentTemplate } | null>(null);
  const act = useAct(t.reload);
  const items = rows(t.data);
  const crumb = <Link href="/operations/crm" className="hover:underline">CRM</Link>;

  if (t.error && !t.data) {
    return <Page title="Document templates" breadcrumb={crumb}><EmptyState icon="lock" title="Templates aren't available to you" description="Ask an owner or admin for the customer relationships permission." /></Page>;
  }

  return (
    <Page
      title="Document templates"
      breadcrumb={crumb}
      description="Your company's wording for agreements, proposals and other client documents. The AI fills only what someone gives it."
      actions={
        <>
          <Button size="sm" variant="outline" aria-pressed={archived} onClick={() => setArchived(!archived)}>{archived ? 'Show templates in use' : 'Show archived'}</Button>
          <Button size="sm" onClick={() => setForm({})}><Icon name="add" size={16} /> New template</Button>
        </>
      }
    >
      {t.data && items.length === 0 && (
        <EmptyState icon="description" title={archived ? 'No archived templates' : 'No templates yet'}
          description={archived ? 'Archived templates appear here.' : 'Paste your agreement or proposal, and put {{fields}} where each client\'s details go.'} />
      )}
      <ul className="divide-y divide-border rounded-lg border border-border">
        {items.map((x) => (
          <li key={x.id} className="flex flex-wrap items-start gap-3 p-3">
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium">{x.name}</p>
              {x.description && <p className="text-sm text-muted-foreground">{x.description}</p>}
              <p className="mt-1 text-xs text-muted-foreground">
                {ownFields(x).length ? `Fields: ${ownFields(x).map(fieldLabel).join(', ')}` : 'No fields to fill'}
                {x.setsResponseTargets ? ' · Sets response targets' : x.makesContract ? ' · Makes a draft contract' : ''} · Version {x.version}, {x.updatedByName}, {shortDate(x.updatedAt)}
              </p>
            </div>
            <ActionMenu label={`More for ${x.name}`} actions={[
              { label: 'Edit', icon: 'edit', hidden: x.archived, onSelect: () => setForm({ template: x }) },
              { label: 'Archive', icon: 'inventory_2', hidden: x.archived, onSelect: () => void act(() => archiveDocumentTemplate(x.id, true), `${x.name} is archived. Documents already made keep their text.`) },
              { label: 'Restore', icon: 'unarchive', hidden: !x.archived, onSelect: () => void act(() => archiveDocumentTemplate(x.id, false), `${x.name} is restored.`) },
            ]} />
          </li>
        ))}
      </ul>
      {form && (
        <RecordForm
          title={form.template ? 'Edit template' : 'New template'}
          description="Write the fields in double braces, such as {{service credits}}. Documents already made keep their text when you change it."
          submitLabel={form.template ? 'Save' : 'Add template'}
          initial={form.template
            ? { name: form.template.name, description: form.template.description, body: form.template.body, kind: form.template.setsResponseTargets ? 'targets' : form.template.makesContract ? 'contract' : 'document' }
            : { kind: 'document' }}
          fields={[
            { key: 'name', label: 'Name', required: true, maxLength: 120, placeholder: 'Service agreement' },
            { key: 'description', label: 'When to use it', maxLength: 500 },
            { key: 'kind', label: 'What it makes', type: 'select', required: true, options: [
              { value: 'document', label: 'Only the document' },
              { value: 'contract', label: 'The document and a draft contract' },
              { value: 'targets', label: 'A contract and response targets (an SLA)' },
            ] },
            { key: 'body', label: 'Text', type: 'textarea', required: true, maxLength: 50000,
              hint: `Filled for you: ${STANDARD_FIELDS.map((f) => `{{${f}}}`).join(', ')}. With response targets also ${TARGET_FIELDS.map((f) => `{{${f}}}`).join(', ')}.` },
          ]}
          onSubmit={async (v) => {
            const b = { name: v.name ?? '', description: v.description || null, body: v.body ?? '', makesContract: v.kind !== 'document', setsResponseTargets: v.kind === 'targets' };
            if (form.template) await updateDocumentTemplate(form.template.id, { ...b, version: form.template.version });
            else await addDocumentTemplate(b);
            await t.reload();
          }}
          onClose={() => setForm(null)}
        />
      )}
    </Page>
  );
}

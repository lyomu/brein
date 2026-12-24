'use client';

import { toast } from '@company-brain/design-system';

import { RecordForm, type FormFieldSpec } from '@/components/records/record-form';
import { rows } from '@/components/records/parts';
import {
  addContract,
  addCustomer,
  addLead,
  addOpportunity,
  crmOwners,
  setContract,
  updateContract,
  updateCustomer,
  updateLead,
  updateOpportunity,
  type Contract,
  type Customer,
  type Lead,
  type Opportunity,
} from '@/lib/business';
import { fromCents, toCents } from '@/lib/money';
import { useMe } from '@/lib/session';
import { useData } from '@/lib/use-data';

type Close = { onClose: () => void; onSaved: () => void };

/** Who can own a customer record: only people who can open it. */
function useOwners() {
  const me = useMe();
  const owners = rows(useData('crm-owners', () => crmOwners(), []).data).map((o) => ({ value: o.id, label: o.name }));
  return owners.some((o) => o.value === me.user.membershipId) ? owners : [{ value: me.user.membershipId, label: me.user.name }, ...owners];
}

const ownerField = (options: { value: string; label: string }[]): FormFieldSpec => ({ key: 'ownerId', label: 'Owner', type: 'select', required: true, options });

export function LeadForm({ lead, onClose, onSaved }: Close & { lead?: Lead }) {
  const owners = useOwners();
  return (
    <RecordForm
      title={lead ? 'Edit lead' : 'New lead'}
      description="Someone who might become a customer."
      submitLabel={lead ? 'Save' : 'Add lead'}
      initial={lead && { name: lead.name, company: lead.company, email: lead.email, source: lead.source, ownerId: lead.ownerId }}
      fields={[
        { key: 'name', label: 'Name', required: true, maxLength: 120 },
        { key: 'company', label: 'Company', maxLength: 120 },
        { key: 'email', label: 'Email', type: 'email', maxLength: 254, hint: 'Mail from this address is linked to the lead.' },
        { key: 'source', label: 'Where they came from', maxLength: 60, placeholder: 'Referral, event, website' },
        ...(lead ? [ownerField(owners)] : []),
      ]}
      onSubmit={async (v) => { await (lead ? updateLead(lead.id, v) : addLead(v)); onSaved(); }}
      onClose={onClose}
    />
  );
}

export function CustomerForm({ customer, onClose, onSaved }: { customer?: Customer; onClose: () => void; onSaved: (id: string) => void }) {
  const owners = useOwners();
  return (
    <RecordForm
      title={customer ? 'Edit customer' : 'New customer'}
      submitLabel={customer ? 'Save' : 'Add customer'}
      initial={customer && { name: customer.name, website: customer.website, notes: customer.notes, ownerId: customer.ownerId }}
      fields={[
        { key: 'name', label: 'Name', required: true, maxLength: 120 },
        { key: 'website', label: 'Website', maxLength: 200, placeholder: 'example.com' },
        ...(customer ? [ownerField(owners), { key: 'notes', label: 'Notes', type: 'textarea', maxLength: 5000 } as FormFieldSpec] : []),
      ]}
      onSubmit={async (v) => {
        if (customer) {
          await updateCustomer(customer.id, v);
          onSaved(customer.id);
        } else onSaved((await addCustomer(v)).id);
      }}
      onClose={onClose}
    />
  );
}

export function OpportunityForm({ opportunity, customerId, customers = [], onClose, onSaved }: Close & { opportunity?: Opportunity; customerId?: string; customers?: Customer[] }) {
  const owners = useOwners();
  return (
    <RecordForm
      title={opportunity ? 'Edit opportunity' : 'New opportunity'}
      description="A deal you are working on. Winning it drafts a contract and starts onboarding."
      submitLabel={opportunity ? 'Save' : 'Add opportunity'}
      initial={{ customerId: customerId ?? '', ...(opportunity && { name: opportunity.name, amount: fromCents(opportunity.amountCents), expectedClose: opportunity.expectedClose ?? '', ownerId: opportunity.ownerId }) }}
      fields={[
        ...(opportunity || customerId ? [] : [{ key: 'customerId', label: 'Customer', type: 'select', required: true, options: customers.map((c) => ({ value: c.id, label: c.name })) } as FormFieldSpec]),
        { key: 'name', label: 'Name', required: true, maxLength: 120, placeholder: 'Yearly plan' },
        { key: 'amount', label: 'Value', type: 'money', required: true, half: true },
        { key: 'expectedClose', label: 'Expected to close', type: 'date', half: true },
        ...(opportunity ? [ownerField(owners)] : []),
      ]}
      onSubmit={async (v) => {
        const body = { name: v.name, amountCents: toCents(v.amount) ?? 0, expectedClose: v.expectedClose || null };
        await (opportunity ? updateOpportunity(opportunity.id, { ...body, ownerId: v.ownerId }) : addOpportunity({ ...body, customerId: customerId ?? v.customerId }));
        onSaved();
      }}
      onClose={onClose}
    />
  );
}

export function ContractForm({ contract, customerId, customers = [], onClose, onSaved }: Close & { contract?: Contract; customerId?: string; customers?: Customer[] }) {
  return (
    <RecordForm
      title={contract ? 'Edit contract' : 'New contract'}
      description={contract ? undefined : 'It starts as a draft. The owner of the customer is reminded 30 days before an active contract ends.'}
      submitLabel={contract ? 'Save' : 'Add contract'}
      initial={contract && { title: contract.title, value: fromCents(contract.valueCents), startsOn: contract.startsOn ?? '', endsOn: contract.endsOn ?? '' }}
      fields={[
        ...(contract || customerId ? [] : [{ key: 'customerId', label: 'Customer', type: 'select', required: true, options: customers.map((c) => ({ value: c.id, label: c.name })) } as FormFieldSpec]),
        { key: 'title', label: 'Title', required: true, maxLength: 160 },
        { key: 'value', label: 'Value', type: 'money', required: true },
        { key: 'startsOn', label: 'Starts', type: 'date', half: true },
        { key: 'endsOn', label: 'Ends', type: 'date', half: true },
      ]}
      onSubmit={async (v) => {
        const body = { title: v.title, valueCents: toCents(v.value) ?? 0, startsOn: v.startsOn || null, endsOn: v.endsOn || null };
        await (contract ? updateContract(contract.id, body) : addContract({ ...body, customerId: customerId ?? v.customerId }));
        onSaved();
      }}
      onClose={onClose}
    />
  );
}

/** Making a contract active needs its dates, so they are asked for here. Also used to renew one that has ended. */
export function ActivateContract({ contract, onClose, onSaved }: Close & { contract: Contract }) {
  return (
    <RecordForm
      title={contract.status === 'draft' ? 'Start contract' : 'Renew contract'}
      description={contract.title}
      submitLabel={contract.status === 'draft' ? 'Start' : 'Renew'}
      initial={contract.status === 'draft' ? { startsOn: contract.startsOn ?? '', endsOn: contract.endsOn ?? '' } : { startsOn: contract.endsOn ?? '' }}
      fields={[
        { key: 'startsOn', label: 'Starts', type: 'date', required: true, half: true },
        { key: 'endsOn', label: 'Ends', type: 'date', required: true, half: true },
      ]}
      onSubmit={async (v) => {
        await setContract(contract.id, { status: 'active', startsOn: v.startsOn, endsOn: v.endsOn });
        toast('The contract is active.');
        onSaved();
      }}
      onClose={onClose}
    />
  );
}

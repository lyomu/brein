-- Client documents from company templates, response targets per client, and the reply clock on client
-- email conversations (ADR 0055). Additive: nothing existing changes for workspaces without templates.

create table document_templates (
  id                    uuid primary key,
  tenant_id             uuid not null references tenants (id),
  name                  text not null check (length(name) between 1 and 120),
  description           text not null default '' check (length(description) <= 500),
  body                  text not null check (length(body) between 1 and 50000),
  makes_contract        boolean not null default false,
  sets_response_targets boolean not null default false,
  version               integer not null default 1,
  archived_at           timestamptz,
  created_by            uuid not null,
  updated_by            uuid not null,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  unique (tenant_id, id),
  check (not sets_response_targets or makes_contract),
  foreign key (tenant_id, created_by) references memberships (tenant_id, id),
  foreign key (tenant_id, updated_by) references memberships (tenant_id, id)
);
create unique index document_templates_name on document_templates (tenant_id, lower(name)) where archived_at is null;

create table client_documents (
  id          uuid primary key,
  tenant_id   uuid not null references tenants (id),
  customer_id uuid not null,
  template_id uuid,
  contract_id uuid,
  title       text not null check (length(title) between 1 and 160),
  body        text not null check (length(body) <= 60000),
  created_by  uuid not null,
  created_at  timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, customer_id) references crm_customers (tenant_id, id) on delete cascade,
  foreign key (tenant_id, template_id) references document_templates (tenant_id, id) on delete set null (template_id),
  foreign key (tenant_id, contract_id) references crm_contracts (tenant_id, id) on delete set null (contract_id),
  foreign key (tenant_id, created_by) references memberships (tenant_id, id)
);
create index client_documents_customer on client_documents (customer_id, created_at desc);

create table crm_response_targets (
  id                     uuid primary key,
  tenant_id              uuid not null references tenants (id),
  customer_id            uuid not null,
  contract_id            uuid not null,
  document_id            uuid,
  first_response_minutes integer not null check (first_response_minutes between 1 and 43200),
  resolution_minutes     integer check (resolution_minutes is null or resolution_minutes between 1 and 525600),
  time_zone              text not null check (length(time_zone) between 1 and 60),
  round_the_clock        boolean not null default false,
  support_days           smallint[] not null default '{1,2,3,4,5}',
  support_from           time,
  support_to             time,
  starts_on              date not null,
  ends_on                date,
  status                 text not null default 'draft' check (status in ('draft', 'active', 'ended')),
  created_at             timestamptz not null default now(),
  unique (tenant_id, id),
  check (round_the_clock or (support_from is not null and support_to is not null and support_from < support_to)),
  check (ends_on is null or ends_on >= starts_on),
  foreign key (tenant_id, customer_id) references crm_customers (tenant_id, id) on delete cascade,
  foreign key (tenant_id, contract_id) references crm_contracts (tenant_id, id) on delete cascade,
  foreign key (tenant_id, document_id) references client_documents (tenant_id, id) on delete set null (document_id)
);
create unique index crm_response_targets_one_active on crm_response_targets (tenant_id, customer_id) where status = 'active';
create index crm_response_targets_contract on crm_response_targets (contract_id);

-- The reply clock on a client's email conversation, like the service desk's.
alter table mail_threads
  add column customer_id           uuid,
  add column first_response_due_at timestamptz,
  add column first_responded_at    timestamptz,
  add column response_warned_at    timestamptz,
  add column waiting_since         timestamptz,
  add foreign key (tenant_id, customer_id) references crm_customers (tenant_id, id) on delete set null (customer_id);
create index mail_threads_reply_due on mail_threads (first_response_due_at) where first_responded_at is null and first_response_due_at is not null;

do $$
declare t text;
begin
  foreach t in array array['document_templates', 'client_documents', 'crm_response_targets'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy tenant_isolation on %I using (tenant_id = cb_current_tenant()) with check (tenant_id = cb_current_tenant())', t);
  end loop;
end $$;

grant select, insert, update, delete on document_templates, client_documents, crm_response_targets to ${app_role};

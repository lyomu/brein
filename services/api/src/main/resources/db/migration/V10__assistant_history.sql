-- Company AI chat history. Each conversation belongs to the person who had it and is read only
-- by them (the queries filter on their membership); row-level security keeps workspaces apart.
-- What is stored is what they were told: the question, the answer and the sources it cited.

create table ai_conversations (
  id            uuid primary key,
  tenant_id     uuid not null references tenants (id),
  membership_id uuid not null,
  title         text not null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, membership_id) references memberships (tenant_id, id) on delete cascade
);
create index ai_conversations_member on ai_conversations (membership_id, updated_at desc);

create table ai_messages (
  seq             bigint generated always as identity primary key,
  id              uuid not null unique,
  tenant_id       uuid not null references tenants (id),
  conversation_id uuid not null,
  role            text not null check (role in ('user', 'assistant')),
  body            text not null,
  -- Only the sources the answer cites, numbered as in the answer's [n] markers.
  sources         jsonb not null default '[]',
  grounded        boolean not null default false,
  created_at      timestamptz not null default now(),
  foreign key (tenant_id, conversation_id) references ai_conversations (tenant_id, id) on delete cascade
);
create index ai_messages_conversation on ai_messages (conversation_id, seq);

do $$
declare t text;
begin
  foreach t in array array['ai_conversations', 'ai_messages'] loop
    execute format('alter table %I enable row level security', t);
    execute format(
      'create policy tenant_isolation on %I using (tenant_id = cb_current_tenant()) with check (tenant_id = cb_current_tenant())',
      t);
  end loop;
end $$;

grant select, insert, update, delete on ai_conversations, ai_messages to ${app_role};

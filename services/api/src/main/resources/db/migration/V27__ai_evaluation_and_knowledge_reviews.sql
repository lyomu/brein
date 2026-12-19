-- Phase 4 (ADR 0030): AI evaluation history, and review dates for knowledge maintenance.

-- Each run of the evaluation suite, so a change of model or prompt can be compared with before.
create table ai_eval_runs (
  id                uuid primary key,
  tenant_id         uuid not null references tenants (id),
  started_by        uuid not null,
  route             text not null default '',
  passed            integer not null,
  total             integer not null,
  groundedness      double precision,
  citation_accuracy double precision,
  tool_behaviour    double precision,
  model_calls       integer not null default 0,
  cases             jsonb not null default '[]',
  created_at        timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, started_by) references memberships (tenant_id, id)
);
create index ai_eval_runs_time on ai_eval_runs (created_at desc);

-- A wiki page's last human review, how often it should be reviewed, and when its owner was last prompted.
create table wiki_reviews (
  tenant_id         uuid not null references tenants (id),
  page_id           uuid not null,
  reviewed_by       uuid,
  reviewed_at       timestamptz,
  review_every_days integer check (review_every_days is null or review_every_days between 7 and 1825),
  prompted_at       timestamptz,
  primary key (tenant_id, page_id),
  foreign key (tenant_id, page_id) references wiki_pages (tenant_id, id) on delete cascade,
  foreign key (tenant_id, reviewed_by) references memberships (tenant_id, id) on delete set null (reviewed_by)
);

do $$
declare t text;
begin
  foreach t in array array['ai_eval_runs', 'wiki_reviews'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy tenant_isolation on %I using (tenant_id = cb_current_tenant()) with check (tenant_id = cb_current_tenant())', t);
    execute format('grant select, insert, update, delete on %I to ${app_role}', t);
  end loop;
end $$;

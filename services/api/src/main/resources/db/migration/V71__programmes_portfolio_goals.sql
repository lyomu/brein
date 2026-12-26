-- Programmes and portfolio goals (ADR 0036 update, December 2026). A portfolio may sit inside one parent portfolio
-- (a programme, one level deep: a parent has no parent of its own), and a portfolio names the goals it serves.

alter table portfolios add column parent_id uuid;
alter table portfolios add constraint portfolios_parent_fk
  foreign key (tenant_id, parent_id) references portfolios (tenant_id, id) on delete set null (parent_id);
alter table portfolios add constraint portfolios_not_own_parent check (parent_id is null or parent_id <> id);
create index portfolios_parent on portfolios (parent_id) where parent_id is not null;

create table portfolio_goals (
  tenant_id    uuid not null references tenants (id),
  portfolio_id uuid not null,
  goal_id      uuid not null,
  linked_by    uuid not null,
  linked_at    timestamptz not null default now(),
  primary key (portfolio_id, goal_id),
  foreign key (tenant_id, portfolio_id) references portfolios (tenant_id, id) on delete cascade,
  foreign key (tenant_id, goal_id) references goals (tenant_id, id) on delete cascade,
  foreign key (tenant_id, linked_by) references memberships (tenant_id, id)
);
create index portfolio_goals_goal on portfolio_goals (goal_id);

do $$
declare t text;
begin
  foreach t in array array['portfolio_goals'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy tenant_isolation on %I using (tenant_id = cb_current_tenant()) with check (tenant_id = cb_current_tenant())', t);
    execute format('grant select, insert, update, delete on %I to ${app_role}', t);
  end loop;
end $$;

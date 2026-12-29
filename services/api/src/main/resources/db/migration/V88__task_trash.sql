-- Trash for tasks (B1-3). Deleting a task now moves it and its subtasks to the trash, all with the same deleted_at,
-- so a restore brings back exactly what went together. A daily job removes items for good after 30 days.
alter table tasks
  add column deleted_at timestamptz,
  add column deleted_by uuid,
  add foreign key (tenant_id, deleted_by) references memberships (tenant_id, id) on delete set null (deleted_by);

create index tasks_trash on tasks (tenant_id, deleted_at) where deleted_at is not null;

-- One rule instead of every query remembering: for the app, a task in the trash doesn't exist, in every list, count,
-- join, search refresh and AI answer. Only the trash itself (listing, restoring, removing for good) turns this off,
-- for one transaction, with set_config('cb.task_trash', 'on', true). Restrictive, so it narrows the tenant policy and
-- never widens it. Foreign-key cascades are not subject to it, so removing a task still removes its comments and files.
create policy hide_trashed on tasks as restrictive for select
  using (deleted_at is null or current_setting('cb.task_trash', true) = 'on');

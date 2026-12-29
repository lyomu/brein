-- B1-4: a task comment can be given to one person as a small to-do, then resolved or reopened.
-- Row-level security on task_comments already covers the new columns. A person who leaves keeps
-- the comment assigned (shown as unable to open it) until someone reassigns it; if the membership
-- row itself goes, the assignment is cleared.
alter table task_comments
  add column assignee_id uuid,
  add column assigned_by uuid,
  add column assigned_at timestamptz,
  add column resolved_at timestamptz,
  add column resolved_by uuid,
  add foreign key (tenant_id, assignee_id) references memberships (tenant_id, id) on delete set null (assignee_id),
  add foreign key (tenant_id, assigned_by) references memberships (tenant_id, id) on delete set null (assigned_by),
  add foreign key (tenant_id, resolved_by) references memberships (tenant_id, id) on delete set null (resolved_by),
  add constraint task_comments_resolved_needs_assignment check (resolved_at is null or assigned_at is not null);

create index task_comments_open_for on task_comments (tenant_id, assignee_id) where assignee_id is not null and resolved_at is null;

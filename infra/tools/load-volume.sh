#!/usr/bin/env bash
# Load test at realistic volume, without touching the demo workspace.
# Creates a throwaway workspace "loadvol", fills it with a large amount of data (PEOPLE people,
# PROJECTS projects, TASKS tasks each, PAGES wiki pages that are searchable), runs infra/tools/load-test.mjs
# against it, then deletes the workspace and every row it made. The stack must be running.
#   infra/tools/load-volume.sh [--keep]     (--keep leaves the data so you can look around; the owner is
#                                            owner@loadvol.example.com, password "volume load password 1")
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
dc() { docker compose -f "$HERE/../compose/docker-compose.yml" "$@"; }
psql_() { dc exec -T postgres sh -c 'psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d companybrain -At' ; }
# Size of the data. Defaults are a large company; try PEOPLE=100 PROJECTS=100 TASKS=100 PAGES=2000 for a small one.
PEOPLE="${PEOPLE:-500}"; PROJECTS="${PROJECTS:-400}"; TASKS="${TASKS:-375}"; PAGES="${PAGES:-20000}"; WORKERS="${WORKERS:-20}"
PASSWORD="volume load password 1"
KEEP=0; [ "${1:-}" = "--keep" ] && KEEP=1
cleanup() {
  [ "$KEEP" = 1 ] && return 0
  echo "4. delete the workspace and its data"
  psql_ <<'SQL'
-- Bulk-delete the big tables with foreign-key triggers off (safe: the whole workspace is going), because the
-- general routine checks every row one by one and takes many minutes at this size.
set session_replication_role = replica;
delete from search_documents where tenant_id = (select id from tenants where slug = 'loadvol');
delete from wiki_pages where tenant_id = (select id from tenants where slug = 'loadvol');
delete from tasks where tenant_id = (select id from tenants where slug = 'loadvol');
delete from projects where tenant_id = (select id from tenants where slug = 'loadvol');
set session_replication_role = origin;
select cb_delete_tenant(id) from tenants where slug = 'loadvol';
delete from users where email like '%@loadvol.example.com';
SQL
}
trap cleanup EXIT
BASE=http://loadvol.localhost:3000

echo "1. create the workspace"
curl -s -o /dev/null -w "   signup %{http_code}\n" -H "Host: localhost:3000" -H 'Content-Type: application/json' \
  -c /dev/null -b "XSRF-TOKEN=x" -H "X-XSRF-TOKEN: x" \
  -d "{\"organisationName\":\"Volume Load\",\"subdomain\":\"loadvol\",\"name\":\"Amara Okafor\",\"email\":\"owner@loadvol.example.com\",\"password\":\"$PASSWORD\"}" \
  http://localhost:3000/api/v1/auth/signup

echo "2. fill it with data (this takes a minute)"
sed -e "s/__PEOPLE__/$PEOPLE/g; s/__PROJECTS__/$PROJECTS/g; s/__TASKS__/$TASKS/g; s/__PAGES__/$PAGES/g" <<'SQL' | psql_
do $$
declare
  t uuid; org uuid; owner uuid; wf uuid;
begin
  select id into t from tenants where slug = 'loadvol';
  if t is null then raise exception 'workspace was not created'; end if;
  select id into org from organisations where tenant_id = t limit 1;
  select id into owner from memberships where tenant_id = t order by created_at limit 1;
  select id into wf from workflows where tenant_id = t and is_default limit 1;
  if wf is null then  -- a new workspace gets its default workflow the first time work is used
    wf := gen_random_uuid();
    insert into workflows (id, tenant_id, name, is_default) values (wf, t, 'Default', true);
    insert into workflow_statuses (id, tenant_id, workflow_id, key, name, kind, position) values
      (gen_random_uuid(), t, wf, 'backlog', 'Backlog', 'backlog', 0), (gen_random_uuid(), t, wf, 'todo', 'To do', 'unstarted', 1),
      (gen_random_uuid(), t, wf, 'in_progress', 'In progress', 'started', 2), (gen_random_uuid(), t, wf, 'in_review', 'In review', 'started', 3),
      (gen_random_uuid(), t, wf, 'done', 'Done', 'completed', 4);
  end if;
  -- people
  insert into users (id, email, name, password_hash)
    select gen_random_uuid(), 'person' || i || '@loadvol.example.com', 'Person ' || i, 'not-a-real-hash' from generate_series(1, __PEOPLE__) i;
  insert into memberships (id, tenant_id, user_id)
    select gen_random_uuid(), t, id from users where email like 'person%@loadvol.example.com';
  -- projects, each owned by the owner
  insert into projects (id, tenant_id, organisation_id, workflow_id, key, name, owner_id, created_by, next_number)
    select gen_random_uuid(), t, org, wf, 'P' || upper(lpad(to_hex(i), 4, '0')), 'Project ' || i, owner, owner, 376 from generate_series(1, __PROJECTS__) i;
  -- tasks per project
  insert into tasks (id, tenant_id, project_id, number, title, description, status, status_kind, priority, assignee_type, assignee_id, due_date, position, created_by)
    select gen_random_uuid(), t, p.id, g, 'Task ' || g || ' of ' || p.name, 'Generated for the load test',
           (array['backlog','todo','in_progress','in_review','done'])[1 + (g % 5)],
           (array['backlog','unstarted','started','started','completed'])[1 + (g % 5)], g % 5,
           'membership', m.id, current_date + (g % 60), g, owner
    from projects p cross join generate_series(1, __TASKS__) g
    cross join lateral (select id from memberships where tenant_id = t order by id offset (g % __PEOPLE__) limit 1) m
    where p.tenant_id = t;
  -- 20,000 wiki pages, findable by search
  insert into wiki_pages (id, tenant_id, title, position, content_text, created_by)
    select gen_random_uuid(), t, 'Handbook page ' || i, i, 'Plan for quarter ' || (i % 4) || ' covering onboarding, expenses and security topic ' || i, owner from generate_series(1, __PAGES__) i;
  insert into search_documents (id, tenant_id, source_type, source_id, title, body, link, access, required_permission)
    select gen_random_uuid(), t, 'page', id, title, content_text, '/knowledge/wiki/' || id, 'permission', 'members.view'
    from wiki_pages where tenant_id = t;
end $$;
analyze;
SQL
psql_ <<'SQL'
select 'tasks=' || count(*) from tasks where tenant_id = (select id from tenants where slug = 'loadvol');
SQL

echo "3. load test"
status=0
node "$HERE/load-test.mjs" --base "$BASE" --user owner@loadvol.example.com --password "$PASSWORD" --seconds 20 --workers "$WORKERS" || status=$?

exit $status

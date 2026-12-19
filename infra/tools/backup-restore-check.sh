#!/usr/bin/env bash
# Proves a backup can be restored: dumps the running database, restores it into a scratch
# database, and compares row counts, row-level security and migrations with the original.
# Reads nothing secret from the host: it runs inside the postgres container as its own owner.
# Usage: infra/tools/backup-restore-check.sh   (the compose stack must be running)
set -euo pipefail
COMPOSE="docker compose -f $(dirname "$0")/../compose/docker-compose.yml"
PG="$COMPOSE exec -T postgres"
DB=companybrain
SCRATCH=cb_restore_check
DUMP=/tmp/cb-backup.dump

psql_() { $PG sh -c "psql -v ON_ERROR_STOP=1 -U \"\$POSTGRES_USER\" -d $1 -At -c \"$2\""; }

echo "1. dump $DB (custom format, includes roles' grants)"
$PG sh -c "pg_dump -U \"\$POSTGRES_USER\" -Fc -d $DB -f $DUMP"
$PG sh -c "ls -l $DUMP | awk '{print \"   size: \" \$5 \" bytes\"}'"

echo "2. restore into scratch database $SCRATCH"
$PG sh -c "psql -U \"\$POSTGRES_USER\" -d postgres -c 'drop database if exists $SCRATCH' -c 'create database $SCRATCH'" >/dev/null
$PG sh -c "pg_restore -U \"\$POSTGRES_USER\" -d $SCRATCH --no-owner --exit-on-error $DUMP"

echo "3. compare"
counts_sql="select string_agg(relname || '=' || n_live_tup, ',' order by relname) from pg_stat_user_tables"
tables_sql="select count(*) from pg_tables where schemaname='public'"
rls_sql="select count(*) from pg_class where relrowsecurity and relkind='r'"
pol_sql="select count(*) from pg_policy"
mig_sql="select count(*) || ':' || coalesce(max(version::int),0) from flyway_schema_history where success"
exact() { # exact row counts, not statistics
  psql_ "$1" "select string_agg(format('%s=%s', t, (xpath('/row/c/text()', query_to_xml(format('select count(*) c from public.%I', t), false, true, '')))[1]::text), ',' order by t) from (select tablename t from pg_tables where schemaname='public') x"
}
fail=0
for q in "tables:$tables_sql" "rls_tables:$rls_sql" "policies:$pol_sql" "migrations:$mig_sql"; do
  name=${q%%:*}; sql=${q#*:}
  a=$(psql_ $DB "$sql"); b=$(psql_ $SCRATCH "$sql")
  if [ "$a" = "$b" ]; then echo "   ok   $name ($a)"; else echo "   FAIL $name: original=$a restored=$b"; fail=1; fi
done
a=$(exact $DB); b=$(exact $SCRATCH)
if [ "$a" = "$b" ]; then echo "   ok   row counts for every table"; else echo "   FAIL row counts differ"; diff <(echo "$a" | tr ',' '\n') <(echo "$b" | tr ',' '\n') || true; fail=1; fi

echo "4. clean up"
$PG sh -c "psql -U \"\$POSTGRES_USER\" -d postgres -c 'drop database $SCRATCH'; rm -f $DUMP" >/dev/null
[ $fail -eq 0 ] && echo "RESTORE CHECK PASSED" || { echo "RESTORE CHECK FAILED"; exit 1; }

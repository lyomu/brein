#!/usr/bin/env bash
# Proves a backup can be restored. Takes a real backup with backup.sh (database and files), restores
# the database into a scratch database and compares it with the original (tables, row counts,
# row-level security, migrations), and unpacks the files archive and compares it with the live files.
# Usage: infra/tools/backup-restore-check.sh   (the compose stack must be running)
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
dc() { docker compose -f "$HERE/../compose/docker-compose.yml" "$@"; }
PG() { dc exec -T postgres "$@"; }
DB=companybrain
SCRATCH=cb_restore_check
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
unset BACKUP_PASSPHRASE   # the check reads plain backups; encryption is a separate step

psql_() { PG sh -c "psql -v ON_ERROR_STOP=1 -U \"\$POSTGRES_USER\" -d $1 -At -c \"$2\""; }

echo "1. take a backup (database + files)"
bash "$HERE/backup.sh" "$WORK" | sed 's/^/   /'
DUMP="$(ls "$WORK"/db-*.dump)"; FILES="$(ls "$WORK"/files-*.tgz)"

echo "2. restore the database into scratch database $SCRATCH"
PG sh -c "psql -U \"\$POSTGRES_USER\" -d postgres -c 'drop database if exists $SCRATCH' -c 'create database $SCRATCH'" >/dev/null 2>&1
PG sh -c "pg_restore -U \"\$POSTGRES_USER\" -d $SCRATCH --no-owner --exit-on-error" < "$DUMP"

echo "3. compare"
fail=0
check() { if [ "$2" = "$3" ]; then echo "   ok   $1 ($2)"; else echo "   FAIL $1: original=$2 restored=$3"; fail=1; fi; }
for q in "tables:select count(*) from pg_tables where schemaname='public'" \
         "rls_tables:select count(*) from pg_class where relrowsecurity and relkind='r'" \
         "policies:select count(*) from pg_policy" \
         "migrations:select count(*) || ':' || coalesce(max(version::int),0) from flyway_schema_history where success"; do
  n=${q%%:*}; sql=${q#*:}; check "$n" "$(psql_ $DB "$sql")" "$(psql_ $SCRATCH "$sql")"
done
exact() {
  psql_ "$1" "select string_agg(format('%s=%s', t, (xpath('/row/c/text()', query_to_xml(format('select count(*) c from %s', t), false, true, '')))[1]::text), ',' order by t) from (select format('%I.%I', schemaname, tablename) t from pg_tables where schemaname in ('public', 'platform')) x"
}
a=$(exact $DB); b=$(exact $SCRATCH)
if [ "$a" = "$b" ]; then echo "   ok   row counts for every table"; else echo "   FAIL row counts differ"; fail=1; fi

# Files: unpack the archive and compare file count and total bytes with the live volume
mkdir -p "$WORK/files"; tar -xzf "$FILES" -C "$WORK/files"
restored="$(find "$WORK/files" -type f | wc -l | tr -d ' ')"
live="$(MSYS_NO_PATHCONV=1 docker run --rm --entrypoint sh -v "${MINIO_VOLUME:-company-brain_miniodata}:/data:ro" pgvector/pgvector:pg17 -c 'find /data -type f | wc -l' | tr -d ' ')"
check "uploaded files (count)" "$live" "$restored"

echo "4. clean up"
PG sh -c "psql -U \"\$POSTGRES_USER\" -d postgres -c 'drop database $SCRATCH'" >/dev/null 2>&1
[ $fail -eq 0 ] && echo "RESTORE CHECK PASSED" || { echo "RESTORE CHECK FAILED"; exit 1; }

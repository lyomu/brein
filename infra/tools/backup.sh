#!/usr/bin/env bash
# Takes one backup of everything that matters: the database and the uploaded files.
#   infra/tools/backup.sh [backup-dir]       (defaults to ./backups, which is git-ignored)
# Environment:
#   BACKUP_PASSPHRASE  if set, every file is encrypted with it (AES-256, openssl). Keep it OUTSIDE the backup.
#   KEEP_DAYS          how many days of backups to keep (default 30)
# Schedule it daily (cron, Task Scheduler, a Kubernetes CronJob) and copy the directory OFF this machine.
# Files: MinIO has no copy tool in its image, so this copies its data volume while mounted read-only
# from a throwaway container. That is consistent for a single-node MinIO that is not mid-upload; for
# a busy install stop writes first or use `mc mirror` against a real object store.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
dc() { docker compose -f "$HERE/../compose/docker-compose.yml" "$@"; }
OUT="${1:-./backups}"
KEEP_DAYS="${KEEP_DAYS:-30}"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
VOLUME="${MINIO_VOLUME:-company-brain_miniodata}"
TOOLS_IMAGE=pgvector/pgvector:pg17   # already on the machine; has tar
mkdir -p "$OUT"

seal() { # encrypt a file in place when a passphrase is set
  if [ -n "${BACKUP_PASSPHRASE:-}" ]; then
    openssl enc -aes-256-cbc -pbkdf2 -salt -pass env:BACKUP_PASSPHRASE -in "$1" -out "$1.enc" && rm -f "$1"
    echo "$1.enc"
  else
    echo "$1"
  fi
}

echo "database ..."
dc exec -T postgres sh -c 'pg_dump -U "$POSTGRES_USER" -Fc -d companybrain' > "$OUT/db-$STAMP.dump"
DB_FILE="$(seal "$OUT/db-$STAMP.dump")"

echo "files ..."
MSYS_NO_PATHCONV=1 docker run --rm --entrypoint tar -v "$VOLUME:/data:ro" "$TOOLS_IMAGE" -C /data -czf - . > "$OUT/files-$STAMP.tgz"
FILES_FILE="$(seal "$OUT/files-$STAMP.tgz")"

echo "pruning backups older than $KEEP_DAYS days ..."
find "$OUT" -maxdepth 1 -type f \( -name 'db-*' -o -name 'files-*' \) -mtime +"$KEEP_DAYS" -delete

echo "done:"
ls -l "$DB_FILE" "$FILES_FILE" | awk '{print "  " $5 " bytes  " $9}'
[ -n "${BACKUP_PASSPHRASE:-}" ] && echo "encrypted with BACKUP_PASSPHRASE" || echo "WARNING: not encrypted (set BACKUP_PASSPHRASE)"

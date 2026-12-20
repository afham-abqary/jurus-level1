#!/usr/bin/env bash
# db backup every 4 h, 7 day retention
set -euo pipefail

BACKUP_DIR="${BACKUP_DIR:-/opt/healthcare/backups/postgres}"
CONTAINER="${PG_CONTAINER:-healthcare-app-postgres-1}"
DB="${POSTGRES_DB:-healthcare}"
DB_USER="${POSTGRES_SUPERUSER:-postgres}"
ENV_FILE="${ENV_FILE:-/opt/healthcare/server1-app/.env}"
RETENTION_DAYS=7

# cron has no env, so read the password from .env
PGPASSWORD="${POSTGRES_SUPERUSER_PASSWORD:-$(grep -E '^POSTGRES_SUPERUSER_PASSWORD=' "$ENV_FILE" | cut -d= -f2-)}"
if [ -z "${PGPASSWORD:-}" ]; then
  echo "[!] No POSTGRES_SUPERUSER_PASSWORD found (env or $ENV_FILE)"; exit 1
fi

mkdir -p "$BACKUP_DIR"
TS="$(date +%Y%m%d_%H%M%S)"
OUT="${BACKUP_DIR}/${DB}_${TS}.sql.gz"

echo "[*] $(date) Backing up ${DB} -> ${OUT}"
docker exec -e PGPASSWORD="$PGPASSWORD" "$CONTAINER" pg_dump -U "$DB_USER" "$DB" | gzip > "$OUT"

# fail if the dump is empty
gzip -t "$OUT"
echo "[+] Backup OK ($(du -h "$OUT" | cut -f1))"

find "$BACKUP_DIR" -name "*.sql.gz" -mtime +"$RETENTION_DAYS" -delete
echo "[*] Pruned backups older than ${RETENTION_DAYS} days."

#!/usr/bin/env bash
# usage: ./restore-postgres.sh <file.sql.gz>
set -euo pipefail

FILE="${1:?Usage: restore-postgres.sh <backup.sql.gz>}"
CONTAINER="${PG_CONTAINER:-healthcare-app-postgres-1}"
DB="${POSTGRES_DB:-healthcare}"
DB_USER="${POSTGRES_SUPERUSER:-postgres}"

echo "[!] This will restore ${FILE} into ${DB}. Existing data may be overwritten."
gunzip -c "$FILE" | docker exec -i "$CONTAINER" psql -U "$DB_USER" -d "$DB"
echo "[+] Restore complete."

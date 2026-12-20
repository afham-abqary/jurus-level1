#!/usr/bin/env bash
# daily LDAP backup with slapcat, 7 day retention
set -euo pipefail

BACKUP_DIR="${BACKUP_DIR:-/opt/healthcare/backups/ldap}"
CONTAINER="${LDAP_CONTAINER:-healthcare-app-openldap-1}"
RETENTION_DAYS=7

mkdir -p "$BACKUP_DIR"
TS="$(date +%Y%m%d_%H%M%S)"
OUT="${BACKUP_DIR}/ldap_${TS}.ldif.gz"

echo "[*] $(date) Exporting LDAP directory -> ${OUT}"
docker exec "$CONTAINER" slapcat -n 1 | gzip > "$OUT"

gzip -t "$OUT"
echo "[+] LDAP backup OK ($(du -h "$OUT" | cut -f1))"

find "$BACKUP_DIR" -name "*.ldif.gz" -mtime +"$RETENTION_DAYS" -delete
echo "[*] Pruned LDAP backups older than ${RETENTION_DAYS} days."

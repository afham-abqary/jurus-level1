#!/usr/bin/env bash
# daily wazuh config backup, 7 day retention
set -euo pipefail

BACKUP_DIR="${BACKUP_DIR:-/opt/healthcare/backups/wazuh}"
# container name, override if different
MANAGER="${WAZUH_MANAGER_CONTAINER:-server2-siem-wazuh.manager-1}"
RETENTION_DAYS=7

mkdir -p "$BACKUP_DIR"
TS="$(date +%Y%m%d_%H%M%S)"
OUT="${BACKUP_DIR}/wazuh_manager_${TS}.tar.gz"

echo "[*] $(date) Backing up Wazuh Manager config -> ${OUT}"
# config, rules and agent keys. stock ruleset comes with the image
docker exec "$MANAGER" tar czf - /var/ossec/etc > "$OUT"

gzip -t "$OUT" 2>/dev/null || tar tzf "$OUT" >/dev/null
echo "[+] Wazuh backup OK ($(du -h "$OUT" | cut -f1))"

find "$BACKUP_DIR" -name "*.tar.gz" -mtime +"$RETENTION_DAYS" -delete
echo "[*] Pruned Wazuh backups older than ${RETENTION_DAYS} days."
echo "[i] For full index snapshots, register an OpenSearch snapshot repo and"
echo "    trigger _snapshot here (see DR runbook)."

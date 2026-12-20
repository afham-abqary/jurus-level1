#!/usr/bin/env bash
# make nginx config and certs read-only on the host, run as root
set -euo pipefail

APP_DIR="${APP_DIR:-/opt/healthcare/server1-app}"

echo "[*] Setting root ownership + read-only perms on Nginx config & certs..."
# config: root-owned, read-only
chown -R root:root "$APP_DIR/nginx"
find "$APP_DIR/nginx" -type d -exec chmod 0555 {} \;
find "$APP_DIR/nginx" -type f -exec chmod 0444 {} \;

# key: root only
chown -R root:root "$APP_DIR/certs/out"
chmod 0500 "$APP_DIR/certs/out"
chmod 0444 "$APP_DIR/certs/out/"*.crt 2>/dev/null || true
chmod 0400 "$APP_DIR/certs/out/"*.key 2>/dev/null || true

# immutable, undo with chattr -i
if command -v chattr >/dev/null 2>&1; then
  chattr +i "$APP_DIR/nginx/nginx.conf" "$APP_DIR/nginx/conf.d/"*.conf 2>/dev/null || true
  echo "[*] Set immutable (+i) flag on config files. Unset with: chattr -i <file>"
fi

echo "[+] Done. Nginx config is now read-only at the host level too."
echo "    To edit later: chattr -i the file, change it, chmod 0444, chattr +i."

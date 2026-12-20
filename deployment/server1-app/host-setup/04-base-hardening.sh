#!/usr/bin/env bash
# auto updates, disable unused services
set -euo pipefail

apt-get update
apt-get install -y unattended-upgrades apt-listchanges

# auto security patches
cat > /etc/apt/apt.conf.d/20auto-upgrades <<'EOF'
APT::Periodic::Update-Package-Lists "1";
APT::Periodic::Unattended-Upgrade "1";
APT::Periodic::AutocleanInterval "7";
EOF

systemctl enable --now unattended-upgrades

# disable unused services
for svc in avahi-daemon cups bluetooth; do
  systemctl disable --now "$svc" 2>/dev/null || true
done

echo "[+] Base hardening applied (auto security patches enabled)."

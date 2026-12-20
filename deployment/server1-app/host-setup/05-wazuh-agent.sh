#!/usr/bin/env bash
# wazuh agent, reports to server 2 on 1514
set -euo pipefail

WAZUH_MANAGER="${SERVER2_IP:-10.10.99.2}"
# repo path uses "4.x", not "4.9"
WAZUH_REPO="${WAZUH_REPO:-4.x}"
# match the manager version
AGENT_PKG_VERSION="${AGENT_PKG_VERSION:-4.9.2-1}"

curl -s https://packages.wazuh.com/key/GPG-KEY-WAZUH | gpg --dearmor -o /usr/share/keyrings/wazuh.gpg
echo "deb [signed-by=/usr/share/keyrings/wazuh.gpg] https://packages.wazuh.com/${WAZUH_REPO}/apt/ stable main" \
  > /etc/apt/sources.list.d/wazuh.list

apt-get update
WAZUH_MANAGER="$WAZUH_MANAGER" apt-get install -y "wazuh-agent=${AGENT_PKG_VERSION}"

# file integrity monitoring paths
cat > /var/ossec/etc/shared/agent.conf.local <<'EOF'
<!-- merge these into ossec.conf <syscheck> -->
<!-- watching /etc, /usr/bin and the app dir -->
EOF

sed -i "s|<address>.*</address>|<address>${WAZUH_MANAGER}</address>|" /var/ossec/etc/ossec.conf || true

systemctl daemon-reload
systemctl enable --now wazuh-agent
echo "[+] Wazuh agent installed, manager=${WAZUH_MANAGER}. Configure FIM in ossec.conf <syscheck>."

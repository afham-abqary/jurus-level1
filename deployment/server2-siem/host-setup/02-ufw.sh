#!/usr/bin/env bash
# default deny, open 443 and 2222, agent ports from the LAN only
set -euo pipefail

LAN_SUBNET="${LAN_SUBNET:-10.10.99.0/24}"

ufw --force reset
ufw default deny incoming
ufw default allow outgoing

ufw allow 443/tcp  comment 'Wazuh SOC dashboard'
ufw allow 2222/tcp comment 'SSH admin (key-only)'
ufw allow from "$LAN_SUBNET" to any port 1514 proto tcp comment 'Wazuh agent events'
ufw allow from "$LAN_SUBNET" to any port 1515 proto tcp comment 'Wazuh enrollment'

ufw --force enable
ufw status verbose

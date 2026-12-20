#!/usr/bin/env bash
# default deny, open 80, 443 and 2222
set -euo pipefail

SERVER2_IP="${SERVER2_IP:-10.10.99.2}"   # server 2

ufw --force reset
ufw default deny incoming
ufw default allow outgoing

ufw allow 80/tcp    comment 'HTTP (redirects to HTTPS)'
ufw allow 443/tcp   comment 'HTTPS public portal'
ufw allow 2222/tcp  comment 'SSH admin (key-only)'

# agent to manager
ufw allow out to "$SERVER2_IP" port 1514 proto tcp comment 'Wazuh telemetry'
ufw allow out to "$SERVER2_IP" port 1515 proto tcp comment 'Wazuh enrollment'

ufw --force enable
ufw status verbose

#!/usr/bin/env bash
# ban after 5 failed tries (ssh, nginx)
set -euo pipefail

apt-get update && apt-get install -y fail2ban

cat > /etc/fail2ban/jail.d/healthcare.conf <<'EOF'
[DEFAULT]
bantime  = 1h
findtime = 10m
maxretry = 5
banaction = ufw

[sshd]
enabled = true
port    = 2222
logpath = %(sshd_log)s
backend = systemd

[nginx-http-auth]
enabled  = true
port     = http,https
logpath  = /opt/healthcare/server1-app/nginx-logs/access.log

[nginx-limit-req]
enabled  = true
port     = http,https
logpath  = /opt/healthcare/server1-app/nginx-logs/error.log
EOF

systemctl enable --now fail2ban
systemctl restart fail2ban
fail2ban-client status
echo "[+] Fail2ban active. (logpath has to point at the bind-mounted nginx logs)"

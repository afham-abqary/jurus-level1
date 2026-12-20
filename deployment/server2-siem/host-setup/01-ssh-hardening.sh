#!/usr/bin/env bash
# same as server 1: keys only, no root, port 2222. add an ssh key first
set -euo pipefail

DROPIN=/etc/ssh/sshd_config.d/99-hardening.conf
cat > "$DROPIN" <<'EOF'
Port 2222
PermitRootLogin no
PasswordAuthentication no
PubkeyAuthentication yes
KbdInteractiveAuthentication no
ChallengeResponseAuthentication no
PermitEmptyPasswords no
PubkeyAcceptedAlgorithms ssh-ed25519
HostKeyAlgorithms ssh-ed25519
X11Forwarding no
MaxAuthTries 3
LoginGraceTime 30
ClientAliveInterval 300
ClientAliveCountMax 2
AllowTcpForwarding no
EOF

sshd -t
# 24.04: disable ssh.socket so Port works
systemctl disable --now ssh.socket 2>/dev/null || true
systemctl enable ssh.service
systemctl restart ssh.service
ss -tlnp | grep -E ':2222' || echo "  WARNING: not listening on 2222 — check 'journalctl -u ssh'"
echo "[+] SSH hardened on Server 2. Test a new session before logging out."

#!/usr/bin/env bash
# ssh: keys only, no root, port 2222. add an ssh key first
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

echo "[*] Validating sshd config..."
sshd -t

# 24.04: ssh.socket ignores Port, use ssh.service instead
echo "[*] Disabling SSH socket activation so the Port directive applies..."
systemctl disable --now ssh.socket 2>/dev/null || true
systemctl enable ssh.service
systemctl restart ssh.service

echo "[*] Listening sockets:"
ss -tlnp | grep -E ':2222' || echo "  WARNING: not listening on 2222 — check 'journalctl -u ssh'"
echo "[+] SSH hardened. Connect with: ssh -p 2222 -i <ed25519_key> user@host"
echo "[!] Keep this session open and test a new SSH session before logging out."

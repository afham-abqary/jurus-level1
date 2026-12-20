# Smart Healthcare Appointment Management Platform: Deployment

Production-ready deployment artefacts for the JURUS Level 1 challenge.
Two-host architecture: **Server 1** (application stack) + **Server 2**
(Wazuh SIEM) on an isolated private LAN.

```
deployment/
├── server1-app/        # Nginx, Next.js, FastAPI, PostgreSQL, Keycloak, OpenLDAP
│   ├── docker-compose.yml
│   ├── .env.example
│   ├── nginx/          # reverse proxy, TLS 1.3, security headers, admin ACL
│   ├── certs/          # gen-certs.sh (self-signed local CA)
│   ├── frontend/       # Next.js citizen portal
│   ├── backend/        # FastAPI + JWT/OIDC validation + least-priv DB
│   ├── postgres/init/  # schema + least-privilege app_user
│   ├── keycloak/       # realm + OpenLDAP federation
│   ├── openldap/       # staff identity seed
│   ├── backups/        # pg_backup.sh, ldap_backup.sh, restore-postgres.sh
│   └── host-setup/     # SSH, UFW, Fail2ban, patching, Wazuh agent, cron
└── server2-siem/       # Wazuh Manager + Indexer + Dashboard
    ├── docker-compose.yml
    ├── backups/wazuh_backup.sh
    └── host-setup/     # SSH, UFW, cron
```

## Prerequisites (both hosts)
- Ubuntu Server 24.04 LTS, Docker Engine + Compose plugin
- Private LAN between the two hosts (e.g. `10.10.99.0/24`)
- Your Ed25519 public key already in `~/.ssh/authorized_keys`

---

## Server 1: Application

```bash
sudo cp -r server1-app /opt/healthcare/server1-app && cd /opt/healthcare/server1-app

# 1. Secrets
cp .env.example .env && nano .env          # fill every CHANGE_ME
chmod 600 .env

# 2. TLS certificates (self-signed local CA)
bash certs/gen-certs.sh healthcare.local

# 3. Host hardening (run as root, in order)
sudo SERVER2_IP=10.10.99.2 bash host-setup/04-base-hardening.sh
sudo bash host-setup/01-ssh-hardening.sh   # keep an open session to test!
sudo SERVER2_IP=10.10.99.2 bash host-setup/02-ufw.sh
sudo bash host-setup/03-fail2ban.sh
sudo SERVER2_IP=10.10.99.2 bash host-setup/05-wazuh-agent.sh

# 4. Bring up the stack
docker compose up -d --build
docker compose ps

# 5. Schedule backups
crontab host-setup/crontab.txt
```

Add `127.0.0.1 healthcare.local` to `/etc/hosts` (or real DNS), then browse
to `https://healthcare.local`. First Keycloak login: admin console at
`https://healthcare.local/auth/admin/` (allowed only from the IT subnet ACL).

---

## Server 2: Wazuh SIEM

```bash
sudo cp -r server2-siem /opt/healthcare/server2-siem && cd /opt/healthcare/server2-siem
cp .env.example .env && nano .env && chmod 600 .env

# Generate Wazuh certs (see Wazuh single-node docs) into
#   config/wazuh_indexer_ssl_certs/  before first start.
sudo sysctl -w vm.max_map_count=262144   # required by the indexer

sudo bash host-setup/01-ssh-hardening.sh
sudo LAN_SUBNET=10.10.99.0/24 bash host-setup/02-ufw.sh

docker compose up -d
crontab host-setup/crontab.txt
```

SOC dashboard: `https://<server2>:443`.

---

## Security control map (for the defence)
| Control | Where | Reference |
|---|---|---|
| SSH key-only, no root, port 2222 | `host-setup/01-ssh-hardening.sh` | CIS 5.2.x |
| UFW default-deny | `host-setup/02-ufw.sh` | CIS 3.5.1 |
| Fail2ban (5 attempts) | `host-setup/03-fail2ban.sh` | - |
| Auto security patches | `host-setup/04-base-hardening.sh` | CIS 1.9 |
| TLS 1.3 only + headers | `nginx/` | OWASP A02/A05 |
| Keycloak OIDC + RBAC | `keycloak/`, `backend/app/auth.py` | OWASP A01/A07 |
| Least-privilege DB user | `postgres/init/01-init.sh` | OWASP A01 |
| No published app ports | `docker-compose.yml` (internal net) | CIS Docker 2.1 |
| Containers non-root | `*/Dockerfile` | CIS Docker |
| FIM + central logging | `host-setup/05-wazuh-agent.sh`, Server 2 | OWASP A09 |
| Backups (4h/24h, 7-day) | `backups/` + `crontab.txt` | RPO 4h |

## Notes / things to verify before the demo
- Replace every `CHANGE_ME` and the placeholder LDAP password hashes.
- Set the **IT subnet** in `nginx/conf.d/app.conf` (`/auth/admin/` ACL).
- Container names in backup scripts assume compose project names
  (`healthcare-app-*`, `wazuh-siem-*`): confirm with `docker ps`.
- The Wazuh stack needs its cert generator run once (see Wazuh docs).
- Test a restore (`backups/restore-postgres.sh`) to prove the RTO.

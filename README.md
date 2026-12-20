# JURUS Level 1: Smart Healthcare Platform

A secure clinic appointment platform I built in 3 weeks for the JURUS Level 1 (Analyst) challenge by rawSEC and CYRES USM, then defended live in front of industry assessors. It earned me the [JURUS Analyst certification](https://jurus.mcco.org.my/badges/046b0d0a-612d-45d7-a884-58376353b15d), awarded on stage at the National Cyber Security Summit (NCSS) 2026. Two Ubuntu servers: one runs the app, the other runs a Wazuh SIEM that watches it. Synthetic data only.

**Docker Compose, Nginx, Next.js, FastAPI, PostgreSQL, Keycloak, OpenLDAP, Wazuh, UFW, fail2ban**

## Architecture

![JURUS Level 1 architecture](docs/architecture.svg)

- **Server 1:** only Nginx is reachable. Everything else sits on an internal Docker network with no route to the internet.
- **Server 2:** the SIEM, on its own host so monitoring survives if the app server is compromised. Agent traffic stays on the private LAN.

## API

| Endpoint | Who |
|---|---|
| `GET /health`, `GET /notices` | anyone |
| `GET /me` | logged-in user |
| `GET, POST /appointments`, `POST /appointments/{id}/cancel` | logged-in user, own records only |
| `GET, POST /assistance` | logged-in user, own records only |
| `GET /staff/appointments`, `GET /staff/assistance`, `POST /staff/assistance/{id}/resolve` | clinical staff and admins |

The API takes the user from the Keycloak token, never from the request body. Another patient's record returns **404**, so the API doesn't reveal it exists.

## Security controls

| Layer | Control |
|---|---|
| Network | UFW default deny. Server 1 opens 80, 443 and 2222. Server 2 takes agent ports from the LAN only |
| Admin access | SSH on 2222, keys only, no root, fail2ban bans after 5 failed tries |
| Web | Nginx with TLS 1.3 only, security headers, HTTP redirected to HTTPS, rate limiting, unprivileged image, read-only config |
| Identity | Keycloak issues JWTs, OpenLDAP holds staff accounts over LDAPS, admin console limited to the IT subnet |
| Data | PostgreSQL on an internal network, scram-sha-256 logins, the app user can't drop or delete |
| Monitoring | Wazuh agent sends system, SSH and Nginx logs plus file integrity alerts to Server 2 |
| Recovery | Database backup every 4 h, LDAP and Wazuh daily, kept 7 days, restore tested |

## Validation

All 12 checks passed. The commands are in [VALIDATION_RUNBOOK.md](VALIDATION_RUNBOOK.md).

| # | Check | Result |
|---|---|---|
| V1 | Only intended ports exposed | pass |
| V2 | TLS 1.3 enforced, weak protocols refused | pass |
| V3 | HTTP redirects to HTTPS, security headers present | pass |
| V4 | SSH accepts keys only, root and passwords denied | pass |
| V5 | fail2ban bans a brute-force source | pass |
| V6 | PostgreSQL not reachable from the network | pass |
| V7 | App database user can't run destructive SQL | pass |
| V8 | Keycloak admin console blocked outside the IT subnet | pass |
| V9 | Disabled staff account can't log in | pass |
| V10 | Wazuh agent registered and active | pass |
| V11 | File integrity monitoring raises a real-time alert | pass |
| V12 | Backups are valid and restore cleanly | pass |

| Measure | Target | Measured |
|---|---|---|
| Most data that could be lost (RPO) | 4 h | 4 h backup interval |
| Restore time (RTO) | 30 min | **1.4 s** database restore |

## Found and fixed during testing

- **Docker skipped the firewall.** nmap showed the Wazuh ports open on the LAN even though UFW blocked them, because Docker publishes ports underneath UFW. Fixed by binding them to the private IP and localhost.
- **The backup was failing quietly.** pg_dump needed a password that cron didn't have, so the dumps were empty. Fixed by reading it from the protected `.env` file, and the script now fails if the dump is empty.

## Trade-offs

| Choice | Why | Cost |
|---|---|---|
| Local VMs, not cloud | full control, no cost, data stays local | no cloud scaling |
| SIEM on its own server | monitoring survives an app compromise | more memory |
| Wazuh | most security features for the cost | the indexer needs a lot of RAM |
| Keycloak in front of OpenLDAP | standard logins, disabling a staff account works instantly | more moving parts |
| One Nginx entry point | one hardened place to audit | single point of failure |
| Cron backups | simple and easy to restore | up to 4 h of data loss |
| Self-signed internal CA | right trust model without a public domain | certificates renewed by hand |

## Weak spots

What the assessors pushed on, and what I'd add next (more in [my blog post](https://afhamabqary.hashnode.dev/how-i-designed-and-secured-a-healthcare-infrastructure-in-3-weeks)):

- **No WAF.** Input is validated in the app, but nothing like ModSecurity filters traffic before it reaches Nginx.
- **Manual deploys.** No pipeline for secret scanning, image scanning or signed builds.
- **Too much trust inside.** Containers can reach each other freely, and there's no outbound filtering or IDS.
- **No incident response plan.** I could restore, but I had no written steps for detecting, containing and investigating a breach.
- **No MFA.** A single stolen password is enough to log in, even though Keycloak supports one-time codes out of the box.
- **IoT not covered.** A real clinic has kiosks and devices that would need their own network segment.
- **CSP still allows inline scripts** because of Next.js. The fix is per-request nonces.

I tackled the pipeline gap in my next project, [JURUS-lite](https://github.com/afham-abqary/jurus-lite): signed images, CI scanning and approval-gated deploys on Azure.

## Docs

- [Full report](report/Report_FULL.md), including the [threat model](report/Report_S4_Threat_Model.md), [validation](report/Report_S9_Validation_Testing.md) and [design decisions](report/Report_S11_Engineering_Decisions.md)
- [Features](FEATURES.md) and [concepts explained](CONCEPTS_EXPLAINED.md)
- [Blog post: How I designed and secured a healthcare infrastructure in 3 weeks](https://afhamabqary.hashnode.dev/how-i-designed-and-secured-a-healthcare-infrastructure-in-3-weeks)- [5-minute demo script](DEMO_SCRIPT_5MIN.md)

## Run it yourself

Needs two Ubuntu 24.04 servers with Docker and a private LAN between them. Full steps are in [deployment/docs/VM_SETUP.md](deployment/docs/VM_SETUP.md).

1. **Server 1:** copy `deployment/server1-app/.env.example` to `.env`, fill in every `CHANGE_ME`, run `certs/gen-certs.sh`, the `host-setup/` scripts in order, then `docker compose up -d --build`.
2. **Server 2:** copy `.env.example` to `.env`, generate the Wazuh certificates, replace the placeholder hashes in `config/wazuh_indexer/internal_users.yml`, run the `host-setup/` scripts, then `docker compose up -d`.
3. Install both `crontab.txt` files for backups.

Owner: [@afham-abqary](https://github.com/afham-abqary)

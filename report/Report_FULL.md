# Smart Healthcare Appointment Management Platform
### JURUS Level 1 (Analyst) Cyber Engineering Challenge: Technical Submission
**Prepared by:** Afham Abqary Bin Afriezul
**Role:** Lead Cyber Engineering Analyst

---

## 1.0 Executive Summary

This report covers how I designed, built, secured and tested the Smart Healthcare
Appointment Management Platform for the National Community Healthcare Agency. The
platform is a web portal where patients book appointments, get reminders, read health
notices, send medical assistance requests and check the clinic queue.

It runs on two servers. Server 1 holds the application: the portal, the API, the
database and identity management. Server 2 runs a separate Wazuh SIEM for monitoring.
I put the SIEM on its own server on purpose. If Server 1 is compromised, the logs and
alerts on Server 2 stay intact and can still be trusted during an incident.

The report follows the security work in order. Section 4 lists the threats I designed
against, Section 6 the controls I put in place, Section 9 the tests I ran to check
those controls, and Section 11 why I made my main decisions. Where it fits, controls
are mapped to the CIS Benchmarks, the OWASP Top 10 (2025), ISO 27001, the Malaysian
PDPA 2010 and the Cyber Security Act 2024.

My aim was a system that is actually secure and that I can run and recover with
confidence, not the most complex setup possible.

---

## 2.0 Purpose & Scope

This report explains what I built and why. It covers:

- the threats the platform faces (assets, entry points, actors and likely attacks);
- the controls I applied at the OS, network, identity, database, application and
  monitoring layers, and why I chose each one;
- the tests I ran to check those controls work;
- how backups and recovery work, with proof that a restore succeeds; and
- how the solution lines up with the relevant frameworks and Malaysian law.

I didn't try to fully solve large-scale problems like volumetric DDoS or social
engineering. The point of this system is to show how I approach securing a platform,
not to harden it against every large-scale threat. Where it matters, I note what I
would add in production.

---

## 3.0 Background & Problem Statement

The National Community Healthcare Agency is upgrading its public clinic services. A
review of the current setup found it fragmented, with no central monitoring, and
short of the security and resilience needed for healthcare data and public services.

The agency needs an environment that runs the new platform, stays available, keeps
admin activity accountable and can recover when something goes wrong. Healthcare is a
common target: patient records are sensitive personal data, and when the booking
system is down, real people can't get care. I built it as one connected system around
those needs, not as a set of separate tools.

---

## 4.0 Threat Model

Before choosing controls, I looked at the platform from an attacker's point of view,
so every control traces back to a real risk. I listed the assets, entry points and
actors, then the attacks that could hit the confidentiality, integrity and
availability (CIA) of those assets.

### 4.1 Assets

| Asset | Why it matters | Main CIA concern |
|-------|----------------|------------------|
| Patient data in PostgreSQL (appointments, requests, accounts) | Regulated personal and health data, the agency's core duty | Confidentiality, Integrity |
| Staff identities and roles (OpenLDAP + Keycloak) | A compromise gives privileged access | Confidentiality, Integrity |
| Login tokens and sessions (JWTs) | A stolen token lets someone impersonate a user | Confidentiality, Integrity |
| The public portal (Next.js + FastAPI behind Nginx) | Public service; downtime blocks citizens | Availability |
| Monitoring evidence (Wazuh indexer) | Logs must be trustworthy for detection and accountability | Integrity, Availability |
| Host servers and admin access (SSH, sudo) | Full host compromise defeats every app control | All three |
| Credentials and secrets (.env, DB users, certs) | One leak can lead to a wider compromise | Confidentiality |

The most important assets are patient data and the identity and admin layer. The SIEM
matters too, because its logs have to stay trustworthy during an incident.

### 4.2 Entry Points

| Entry point | Exposure | Control |
|-------------|----------|---------|
| Public web (Nginx 80/443) | Internet-facing | TLS 1.3, security headers, HTTP to HTTPS, one hardened entry point |
| Keycloak admin console (`/auth/admin/`) | Through the web path | Nginx ACL, IT subnet only |
| SOC dashboard (Server 2, 443) | Operators | TLS, login, roles |
| SSH (2222) | Both servers | Ed25519 keys only, no root, fail2ban, UFW |
| Wazuh agent channel (1514/1515) | Server to server | Private LAN only |
| Internal Docker network | After a compromise | Service isolation; Postgres has no host port |
| Secrets and backups at rest | Local | chmod 600 .env, restricted folders |

The public surface is kept small on purpose: in practice only Nginx on 80/443. That is
the most important design choice in the whole system.

### 4.3 Actors

| Actor | Normal role | Threat if abused or compromised |
|-------|-------------|---------------------------------|
| Patient | Books appointments, reads notices | Account takeover, injection, endpoint abuse |
| Clinical staff | Logged-in clinical access | Too much access, data misuse |
| Administrator / IT | Manages Keycloak, servers, SSH and sudo | Highest-value target; full control if compromised |
| SOC analyst | Read-only monitoring | Must never change data or evidence |
| External attacker | None | Scanning, brute force, injection, DoS, phishing |
| Insider (malicious or careless) | Some legitimate access | Abusing access, leaking data, deleting by accident |

Roles are separate (Admin, Clinical Staff and Patient from LDAP groups; SOC analyst
read-only), so one compromised account can only do what its role allows.

### 4.4 Potential Attacks and Mitigations

| # | Threat | CIA | Mitigation in place | Remaining risk |
|---|--------|-----|---------------------|----------------|
| T1 | Web injection (SQLi, XSS, path traversal) | C, I | Pydantic validation; parameterised queries; least-privilege DB user; CSP and security headers | Logic flaws that pass validation |
| T2 | Password guessing on SSH or login | C | SSH keys only on 2222, no root; fail2ban; Keycloak login | A stolen valid key or token |
| T3 | Stolen or replayed JWT | C, I | Short expiry and refresh rotation; TLS 1.3; checked on every endpoint | Theft within the token's lifetime |
| T4 | Privilege escalation or broken access control | C, I | Roles from LDAP groups; least-privilege DB; read-only SOC; admin console ACL | A wrong role mapping |
| T5 | Personal data exposed at rest or in transit | C | TLS 1.3 and LDAPS; Postgres internal only; chmod 600 secrets | Full host compromise |
| T6 | Moving sideways after a container breach | C, I | Docker isolation; no Postgres host port; read-only configs; non-root containers | Container escape bugs |
| T7 | Tampering with or disabling logs | I, A | Logs shipped off the host in real time to the separate SIEM; private LAN; FIM | Outbound traffic blocked before detection |
| T8 | Denial of service | A | Small, firewalled surface; one entry point (production: rate limit, WAF, load balancer) | Volumetric DDoS beyond one host |
| T9 | Unauthorised config or file changes | I | Real-time FIM; read-only configs; CIS checks (SCA) | Changes in paths that aren't monitored |
| T10 | Data loss from deletion or failure | A, I | Cron backups (DB every 4 h; LDAP and Wazuh daily; 7 days kept); restore steps | Loss within the backup interval |
| T11 | Phishing an admin | C, I | Small admin surface; instant account disable; login events monitored | Human error |
| T12 | Insider misuse or accidental deletion | C, I, A | Least privilege; separate roles; Wazuh audit trail; backups | An authorised person acting badly |

Every control in Section 6 is there to reduce one or more of T1 to T12, and Section 9
tests them.

---

## 5.0 Solution Architecture

![Solution architecture](architecture.png)

**Server 1: application.** Nginx is the only public entry point (80/443). Behind it,
on Docker's internal network, run the Next.js frontend, the FastAPI backend,
PostgreSQL (no host port), Keycloak (identity broker) and OpenLDAP (staff accounts). A
Wazuh agent and Rsyslog send events to Server 2. Fail2ban and UFW protect the host,
and cron runs the database and LDAP backups.

**Server 2: SIEM.** Three Wazuh containers: the Manager (processes events), the
Indexer (OpenSearch storage and search, 9200) and the Dashboard (SOC view, 443). UFW,
Rsyslog and a cron backup run on the host. Server 2 also monitors itself.

**Network.** A private LAN (`10.10.99.0/24`) carries encrypted Wazuh traffic (1514)
and agent enrolment (1515) between the servers, away from the internet. The only
public part of the application is Nginx.

**Application traffic.** Nginx handles TLS on 443 and routes by path to the internal
services. Only Nginx is published; everything else stays on the internal Docker
network:

- `/` goes to the Next.js frontend (`frontend:3000`), the patient portal
- `/api/` goes to FastAPI (`backend:8000`), which talks to PostgreSQL (`5432`, internal only)
- `/auth/` goes to Keycloak (`8080`); the admin console `/auth/admin/` is limited to
  the IT subnet

Login: a user signs in through Keycloak (OIDC/OAuth2). Keycloak checks staff against
OpenLDAP over LDAPS (636) and issues a JWT. FastAPI checks that token against
Keycloak's keys on every protected endpoint before it reads or writes patient data.
Keycloak keeps its own data in a separate database on the same PostgreSQL server.

**Monitoring traffic.** OS, login and Docker events on Server 1 go to the Wazuh agent,
then encrypted over the private LAN (port 1514) to the Wazuh Manager on Server 2, then
to the Indexer and the Dashboard. The diagram above shows both flows.

---

## 6.0 Security Controls

Each control below lists the threats it counters, what I did and why, with framework
references. Threat numbers come from Section 4.4 and test numbers (V) from Section 9.

### 6.1 OS hardening *(counters T2, T11)*
- SSH only accepts Ed25519 keys on port 2222. Password and root login are off
  (`PermitRootLogin no`).
- `unattended-upgrades` installs security patches automatically.
- All Docker containers run as non-root users.
- `sudo` is limited to named admins, never service accounts.
- Unused services are turned off on first boot.

*Why:* without passwords or root SSH, there's nothing to brute force and no default
login to abuse. Automatic patching shortens the time known CVEs stay open.
**Refs:** CIS Ubuntu 24.04 L1 5.2.8, 5.2.9, 1.9, 5.4. **Tested by:** V4, V5.

### 6.2 Network security *(counters T6, T7, T8)*
- UFW denies all inbound traffic by default on both servers.
- Server 1 allows only 80, 443 and 2222. Server 2 allows 443 (SOC), 2222, and
  1514/1515 from the private subnet only.
- Fail2ban bans an IP through UFW after 5 failed SSH or Nginx attempts.
- Wazuh traffic between the servers stays on the private LAN. Docker publishes ports
  underneath UFW, so I bound the SIEM's sensitive ports directly to the private IP
  (`10.10.99.2` for 1514/1515/514) or to `127.0.0.1` (9200/55000) instead of
  `0.0.0.0`. That way UFW isn't the only thing keeping them off the LAN (see 9.10).
- Docker's internal network keeps FastAPI and PostgreSQL out of reach from outside.

*Why:* with an allow list, any new or forgotten service is closed by default, and
keeping SIEM traffic on the private subnet keeps it off the internet.
**Refs:** CIS Ubuntu L1 3.5.1, CIS Docker 2.1. **Tested by:** V1, V5, V6.

### 6.3 Central identity management *(counters T3, T4, T11)*
- OpenLDAP stores staff accounts, roles and groups.
- Keycloak is the identity broker. It connects to LDAP over LDAPS (636) and issues
  OAuth2/OIDC JWTs, which FastAPI checks on every protected endpoint.
- Three roles (Admin, Clinical Staff, Patient) come from LDAP groups.
- An Nginx ACL on `/auth/admin/` limits the Keycloak admin console to the IT subnet.
- Disabling an account in Keycloak takes effect straight away.

*Why:* a well-tested, standards-based login system is much safer than writing my own,
and instant account disabling limits the damage from insiders and lost passwords.
**Refs:** OWASP A07. **Tested by:** V8, V9.

### 6.4 Database security *(counters T1, T4, T5)*
- PostgreSQL runs in Docker with no host port. Only FastAPI can reach it, over the
  internal network.
- The app's database user only has SELECT, INSERT and UPDATE on specific tables. It
  can't DROP, DELETE or read system tables.
- `pg_hba.conf` only accepts local connections.
- Credentials come from `.env` files with chmod 600, never hardcoded.
- Nginx configs are mounted read-only, so a compromised container can't change the
  routing.

*Why:* with little network access and few SQL rights, even a breached app container
can't wipe or dump the whole database.
**Refs:** OWASP A01, A05. **Tested by:** V6, V7.

### 6.5 Application security *(counters T1, T3, T5)*
- Nginx is the only public entry point; no other container is reachable directly.
- TLS 1.3 only, with TLS 1.0 and 1.1 off. All HTTP redirects to HTTPS.
- Security headers: `Strict-Transport-Security`, `X-Frame-Options`,
  `Content-Security-Policy`, `X-Content-Type-Options`.
- `server_tokens off` hides the Nginx version.
- FastAPI validates all input with Pydantic before it reaches the database.
- JWTs expire quickly, and refresh tokens are rotated.

**OWASP Top 10 2025:** A01 (roles in the JWT), A02 (Nginx hardening,
`server_tokens off`), A05 (TLS 1.3, no plaintext secrets), A07 (Keycloak OIDC),
A09 (Wazuh and Rsyslog). **Tested by:** V2, V3, V7.

### 6.6 Security monitoring *(counters T7, T9)*
- A Wazuh agent on Server 1 collects system, login and Docker logs and sends them
  encrypted to Server 2 over the private LAN (1514).
- Server 2 runs the Manager, Indexer (OpenSearch, 9200) and Dashboard (443).
- File Integrity Monitoring alerts in real time on changes to `/etc`, `/usr/bin` and
  the application folder.
- Rsyslog on both servers forwards OS and SSH events to the Manager. Server 2 also
  monitors itself.
- Dashboard access is by role (Admin, read-only SOC analyst, IT Manager).

*Why:* sending events to a separate SIEM in real time keeps the evidence safe even if
the app server is compromised. That's the main reason for using two servers.
**Refs:** OWASP A09. **Tested by:** V10, V11.

---

## 7.0 Monitoring & Detection

Detection comes from several sources: host logs (Rsyslog), the Wazuh agent, FIM, and
SCA (Wazuh's CIS policy checks). They all feed the Manager and can be searched in the
dashboard. In testing, changing a monitored file raised a real-time `syscheck` alert
with the changed content (V11), and `agent_control -l` showed the agent as Active
(V10). That gives admins what the brief asked for: login events, system activity,
file changes and security incidents in one place.

---

## 8.0 Backup & Recovery (BCP / DR)

Three cron scripts back up the system, each keeping 7 days:

| Script | How often | Method | Output |
|--------|-----------|--------|--------|
| `pg_backup.sh` | every 4 h | `pg_dump` through docker exec | timestamped `.sql.gz` |
| `ldap_backup.sh` | every 24 h | `slapcat` through docker exec | timestamped `.ldif` |
| `wazuh_backup.sh` | every 24 h | config and index snapshot through docker exec | `.tar.gz` archive |

**Recovery targets**

| Metric | Meaning | Target | How it's met |
|--------|---------|--------|--------------|
| RPO | Most data we can afford to lose | 4 hours | The database is backed up every 4 h (V12) |
| RTO | Time to get the service back | 30 minutes | Database restore took about 1.4 s in V12, far under target |
| MTO | Longest outage the agency can tolerate | 4 hours | Met, because recovery takes minutes |
| MTD | Longest downtime the agency can tolerate | 8 hours | Met, because recovery plus catch-up work is well under 8 h |

The targets follow the required order, RPO/RTO ≤ MTO ≤ MTD (30 min ≤ 4 h ≤ 8 h). RPO
and RTO are technical targets that I tested (Section 9, V12). MTO and MTD are business
limits, based on a simple impact analysis of a booking service. A short outage is
inconvenient but not dangerous, since this is scheduling, not emergency care. A few
hours is acceptable; a full day would disrupt clinics and patients too much. These two
aren't measured with a timer. They're met because the real recovery (minutes to
restore, at most 4 h of data at risk) sits well inside them.

**Restoring PostgreSQL.** Decompress the latest `.sql.gz`, pipe it into the database
with `docker exec … psql`, check the row counts, and record how long it took against
the RTO. LDAP restores with `slapadd` from the `.ldif`, and the Wazuh config restores
by extracting the archive into the Manager. The database is backed up every 4 h
because appointment data changes far more often than the directory or SIEM config.

---

## 9.0 Validation & Testing

A control that's set up but never tested is just an assumption. Each test below has
an objective, a method, an expected result and the threat it checks. The outputs and
screenshots were collected for the submission appendix.

| Test | Objective | Checks | Result |
|------|-----------|--------|--------|
| V1 | Only the intended ports are open | T6, T7 | Pass |
| V2 | TLS 1.3 enforced, older versions refused | T5 | Pass |
| V3 | HTTP redirects to HTTPS; security headers present | T1, T5 | Pass |
| V4 | SSH keys only; root and passwords refused | T2 | Pass |
| V5 | fail2ban bans a brute-force source | T2 | Pass |
| V6 | PostgreSQL can't be reached from the network | T5, T6 | Pass |
| V7 | The app's DB user can't run destructive SQL | T1, T4 | Pass |
| V8 | Admin console blocked outside the IT subnet | T4 | Pass |
| V9 | A disabled staff account can't log in | T4, T11 | Pass |
| V10 | Wazuh agent registered and Active | T7 | Pass |
| V11 | FIM raises a real-time alert | T9 | Pass |
| V12 | Backups are valid and restore cleanly | T10 | Pass |

Example commands:

```bash
# V1: exposure
nmap -Pn -p- <S1>        # expect 80,443,2222 only
nmap -Pn -p- <S2>        # expect 443,2222 (1514/1515 private LAN only)

# V2/V3: transport
curl -vk --tls-max 1.3 https://<S1> 2>&1 | grep -i TLSv1.3      # success
curl -vk --tls-max 1.1 https://<S1> 2>&1 | grep -i "handshake"  # refused
curl -sI http://<S1> | grep -i location                        # 301/302 to https
curl -skI https://<S1> | grep -iE "strict-transport|x-frame|content-security|server"

# V4/V5: admin access
ssh -p 2222 -o PreferredAuthentications=password -o PubkeyAuthentication=no jurus@<S1>  # denied
sudo fail2ban-client status sshd

# V6/V7: database
nmap -Pn -p 5432 <S1>                                           # refused/filtered
docker exec -it healthcare-app-postgres-1 psql -U <app_user> -d <app_db> -c "DROP TABLE appointments;"  # permission denied

# V8/V9: identity
curl -skI https://<S1>/auth/admin/   # 403 from outside the IT subnet; disabled account can't log in

# V10/V11: monitoring
docker exec server2-siem-wazuh.manager-1 /var/ossec/bin/agent_control -l
echo "integrity test $(date)" | sudo tee -a /etc/fim_demo/patient_records.conf  # syscheck alert

# V12: recovery (also measures RTO)
bash /opt/healthcare/server1-app/backups/pg_backup.sh
time gunzip -c <latest>.sql.gz | docker exec -i healthcare-app-postgres-1 psql -U <admin_user> -d scratch_restore
```

### 9.10 Problems found and fixed during testing

Testing found two real problems.

**1. The backup was failing quietly (V12).**

- **What happened:** `pg_backup.sh` failed with `fe_sendauth: no password supplied`.
- **Cause:** PostgreSQL uses `scram-sha-256` logins (a hardening choice, see 6.4), so
  `pg_dump` needs a password even over the local socket. The script ran
  `docker exec … pg_dump -U postgres` without one. That meant the scheduled cron
  backup had been failing the whole time without anyone noticing.
- **Fix:** the script now reads `POSTGRES_SUPERUSER_PASSWORD` from the chmod 600
  `.env`, passes it with `docker exec -e PGPASSWORD=…`, and stops if the password is
  missing. After that, V12 produced a valid backup and a clean restore into a scratch
  database.

Finding a broken backup before it was needed, not during a real incident, is exactly
why I tested recovery instead of assuming it worked.

**2. Docker skipped the firewall (V1).**

- **What happened:** a scan of Server 2 from another LAN machine showed ports 1514
  (agent traffic) and 9200 (OpenSearch indexer) open, even though UFW only allowed them
  from the private `10.10.99.0/24` subnet.
- **Cause:** Docker adds its own iptables rules ahead of UFW's, so a port published on
  `0.0.0.0` (`1514:1514`, `9200:9200`) is reachable on every interface whatever UFW
  says. UFW looked right but was never checked for those ports, so the indexer and the
  manager's intake port were open to the bridged LAN.
- **Fix:** I bound the published ports to specific interfaces instead of all of them.
  1514, 1515 and 514 go to the private LAN IP (`10.10.99.2`), so the agent and rsyslog
  still work but the rest of the LAN can't reach them. 9200 and 55000 go to
  `127.0.0.1`, since only the dashboard uses them over the internal Docker network. The
  SOC dashboard (443) stays reachable from the LAN on purpose. After recreating the
  containers, the LAN scan showed 1514, 9200 and 55000 closed, and the agent was still
  Active.

UFW's status output gave a false sense of security here; only a scan from outside
showed the gap. The lesson for me: firewall rules aren't the same as firewall
enforcement when a container runtime manages its own networking.

**Not fully tested:** volumetric DDoS (T8) and social engineering (T11) can't be
properly tested at Level 1 scope, so I describe how I'd handle them in production
instead of claiming they're solved.

---

## 10.0 Compliance & Framework Mapping

| Framework / Law | How it's used here |
|-----------------|--------------------|
| CIS Ubuntu 24.04 L1 | Baseline for all OS hardening; each step maps to a control number (5.2.8, 5.2.9, 1.9, 5.4, 3.5.1) |
| CIS Docker Benchmark | Container hardening: non-root users, read-only mounts, network isolation (2.1) |
| OWASP Top 10 2025 | Application risks: A01, A02, A05, A07, A09 |
| ISO/IEC 27001:2022 Annex A | Reference for choosing and documenting controls |
| PDPA 2010 (Security Principle) | "Practical steps" to protect personal data, met by the hardening, encryption and access controls in this report |
| Cyber Security Act 2024 (Act 854) | The portal is close to critical national infrastructure, so NACSA incident reporting applies |
| NACSA National Cyber Security Policy | The national framework behind the overall approach |

---

## 11.0 Engineering Decisions & Trade-offs

For each decision I looked at the problem, the options, what I chose and what I gave
up.

| # | Decision | Why | Trade-off |
|---|----------|-----|-----------|
| 11.1 | Local VMs, not cloud | Full OS and network control, no cost, data stays local (safer under PDPA) | No cloud scaling; limited host resources |
| 11.2 | SIEM on its own host | Monitoring and evidence survive an app compromise (OWASP A09) | More memory; can't run both full stacks at once |
| 11.3 | Wazuh over ELK, Splunk or Graylog | Most security features for the cost: FIM, HIDS, SCA and a dashboard in one open-source product | The OpenSearch indexer needs a lot of memory |
| 11.4 | Keycloak + OpenLDAP | Standard logins and instant account disabling; FastAPI never sees passwords | More moving parts; Keycloak is slow on first start |
| 11.5 | One Nginx entry point | One hardened place for TLS, headers and ACLs | Single point of failure (load balancer in production) |
| 11.6 | SSH keys only, port 2222, fail2ban | Removes password guessing | Slightly less convenient for admins |
| 11.7 | Default-deny UFW + private LAN | Closed by default; monitoring traffic off the internet | Each new service needs its own rule |
| 11.8 | Cron backups at different intervals | Simple, portable, easy to restore; a 4 h RPO fits how often the data changes | Up to 4 h of data loss, compared with live replication |
| 11.9 | Limit SIEM resources | Stable through planning, not more hardware | Less headroom at very high log volumes |
| 11.10 | Self-signed internal CA | The right trust model for an internal agency system | Certificates renewed by hand; browser warning |

> **More on 11.9.** While putting everything together, the indexer's default memory
> plus both VMs used up all the host's RAM and caused CPU soft lockups in the guests.
> I worked out it was memory, CPU and disk contention, not a software bug, then
> limited the SIEM: indexer heap fixed at 1 GB with a 2 GB cap, manager 512 MB,
> dashboard 700 MB, and the SIEM VM at 4.5 GB. After that it stayed stable. I first
> tried a 512 MB heap, but the security plugin kept crash-looping, so I went back to
> the supported 1 GB. Some things you can't cut.

---

## 12.0 Summary

This submission is a Smart Healthcare Appointment Management Platform on a hardened
two-server setup. The design starts from a threat model (Section 4). Each control
(Section 6) counters specific risks, is compared with alternatives (Section 11) and is
tested (Section 9). Backups and recovery are in place and tested against set RPO and
RTO targets (Section 8), and the solution is mapped to CIS, OWASP, ISO 27001 and
Malaysian law (Section 10).

What I aimed for: a small public attack surface, least privilege everywhere,
monitoring that survives a compromise, and recovery that has actually been tested,
written up clearly enough that an assessor who has never seen the setup can follow
every decision.

---

## 13.0 Infrastructure Requirements

**Server 1, application:** Ubuntu Server 24.04 LTS; 2 vCPU, 4 GB RAM, 100 GB SSD;
Docker Engine and Compose, UFW, Fail2ban, Rsyslog, Wazuh agent, cron. Containers:
Nginx, Next.js, FastAPI, PostgreSQL, Keycloak, OpenLDAP.

**Server 2, SIEM:** Ubuntu Server 24.04 LTS; 2 vCPU, 6 GB RAM (cut to 4.5 GB in the
lab, see 11.9), 200 GB SSD; Docker Engine and Compose, UFW, Rsyslog, cron. Containers:
Wazuh Manager, Indexer, Dashboard.

**Network:** a private LAN between Server 1 and Server 2, kept off the public
internet.

---

## References

1. CIS Ubuntu Linux 24.04 LTS Benchmark, Level 1. Center for Internet Security.
2. CIS Docker Benchmark. Center for Internet Security.
3. OWASP Top 10 (2025). Open Worldwide Application Security Project.
4. ISO/IEC 27001:2022, Annex A: Information Security Controls.
5. Personal Data Protection Act 2010 (Malaysia), Security Principle.
6. Cyber Security Act 2024 (Act 854, Malaysia) and NACSA guidance.
7. Wazuh 4.9 documentation, wazuh.com/docs.
8. Keycloak documentation: OAuth2, OIDC and LDAP federation.
9. NGINX security hardening and TLS configuration guidance.
10. PostgreSQL documentation: roles, privileges, `pg_hba.conf`.

---

## Appendices

- **Appendix A:** solution architecture diagram (Section 5).
- **Appendix B:** test evidence (command outputs and dashboard screenshots for V1 to
  V12), included in the submitted PDF.
- **Appendix C:** key configuration excerpts (below).
- **Appendix D:** backup scripts in `deployment/server1-app/backups/`; the sample
  restore log is in the submitted PDF.

---

## Appendix C: Configuration Excerpts

These are the configurations used on the servers, each with the control it implements
and the test that checks it.

### C.1 SSH hardening: `/etc/ssh/sshd_config.d/99-hardening.conf` (Server 1 & 2)
*Implements 6.1; tested by V4. CIS Ubuntu 24.04 L1 5.2.x.*
```conf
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
```
> Ubuntu 24.04 starts SSH through `ssh.socket`, which ignores the `Port` line. The
> hardening script turns off the socket and runs `ssh.service`, so port 2222 actually
> works.

### C.2 Host firewall: UFW rules (Server 1)
*Implements 6.2; tested by V1. CIS Ubuntu 24.04 L1 3.5.1.*
```bash
ufw default deny incoming
ufw default allow outgoing
ufw allow 80/tcp      # HTTP (redirects to HTTPS)
ufw allow 443/tcp     # HTTPS public portal
ufw allow 2222/tcp    # SSH admin (key-only)
# Wazuh agent to manager, private LAN only
ufw allow out to 10.10.99.2 port 1514 proto tcp   # telemetry
ufw allow out to 10.10.99.2 port 1515 proto tcp   # enrollment
```
*Server 2 is the same idea: it allows 443 (SOC), 2222, and 1514/1515 inbound from
`10.10.99.0/24` only.*

### C.3 Fail2ban jail: `/etc/fail2ban/jail.d/healthcare.conf` (Server 1)
*Implements 6.2; tested by V5.*
```ini
[DEFAULT]
bantime  = 1h
findtime = 10m
maxretry = 5
banaction = ufw

[sshd]
enabled = true
port    = 2222
backend = systemd

[nginx-http-auth]
enabled = true
port    = http,https
```

### C.4 Nginx: TLS, hardening and rate limiting (`nginx.conf`)
*Implements 6.5; tested by V2, V3. OWASP A02/A05.*
```nginx
server_tokens off;                 # A02, hide version
ssl_protocols TLSv1.3;             # A05, TLS 1.3 only
ssl_prefer_server_ciphers on;
limit_req_zone $binary_remote_addr zone=req_per_ip:10m rate=10r/s;  # rate limit
```

### C.5 Nginx: security headers and admin console ACL (`conf.d/app.conf`)
*Implements 6.3/6.5; tested by V3, V8.*
```nginx
# all HTTP redirected to HTTPS
location / { return 301 https://$host$request_uri; }

# security headers (HTTPS server)
add_header Strict-Transport-Security "max-age=63072000; includeSubDomains" always;
add_header X-Frame-Options "SAMEORIGIN" always;   # SAMEORIGIN for Keycloak's silent SSO iframe
add_header X-Content-Type-Options "nosniff" always;
add_header Referrer-Policy "strict-origin-when-cross-origin" always;
add_header Content-Security-Policy "default-src 'self'; img-src 'self' data:; \
  style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'; \
  connect-src 'self'; frame-ancestors 'self'" always;

# Keycloak admin console, IT subnet only
location /auth/admin/ {
    allow 10.10.20.0/24;     # IT subnet
    deny  all;
    proxy_pass http://keycloak:8080;
}
```
> Two known trade-offs: `X-Frame-Options: SAMEORIGIN` (not `DENY`) is needed for
> Keycloak's SSO iframe, and `script-src 'unsafe-inline'` is needed for Next.js inline
> scripts. Framing from other sites is still blocked (`frame-ancestors 'self'`). A
> stricter production setup would use per-request CSP nonces. The demo-only `allow`
> rules for the Docker bridge and my LAN are removed in production.

### C.6 Wazuh agent: File Integrity Monitoring (`/var/ossec/etc/ossec.conf`, Server 1)
*Implements 6.6; tested by V11.*
```xml
<syscheck>
  <!-- real-time monitoring of a sensitive config folder -->
  <directories realtime="yes" check_all="yes" report_changes="yes" whodata="yes">/etc/fim_demo</directories>
  <alert_new_files>yes</alert_new_files>
  <!-- the default scheduled scan also covers /etc, /usr/bin, /bin, /sbin -->
</syscheck>
```
> By default Wazuh doesn't alert on new files, and `/etc` is only scanned every 12
> hours. I added `alert_new_files` and a `realtime` folder so changes to sensitive
> paths alert within seconds, which is what V11 shows.

### C.7 Database isolation: `docker-compose.yml` (Server 1, excerpt)
*Implements 6.4; tested by V6/V7. OWASP A05; CIS Docker 2.1.*
```yaml
postgres:
  image: postgres:16-alpine
  env_file: .env                       # credentials from .env (chmod 600), never hardcoded
  environment:
    POSTGRES_HOST_AUTH_METHOD: scram-sha-256
  volumes:
    - pg_data:/var/lib/postgresql/data
    - ./postgres/pg_hba.conf:/etc/postgresql/pg_hba.conf:ro   # read-only, local auth only
  command: ["postgres", "-c", "hba_file=/etc/postgresql/pg_hba.conf"]
  expose: ["5432"]                     # internal network only, never published
  networks: [internal]
  security_opt: ["no-new-privileges:true"]
```
> Only `nginx` has a `ports:` mapping (`80:8080`, `443:8443`), on the `edge` network.
> `frontend`, `backend`, `postgres`, `keycloak` and `openldap` use `expose` only and
> sit on the `internal` network, so the host and LAN can't reach them. Every service
> runs with `no-new-privileges:true`, and config mounts (`nginx.conf`, `pg_hba.conf`,
> certs, realm export) are read-only (`:ro`). *(Implements 6.2/6.4; CIS Docker
> Benchmark.)*

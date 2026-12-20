# 4.0 Threat Model

Before choosing controls, I looked at the platform from an attacker's point of view.
A clinic portal is an attractive target. It holds personal and health data covered by
the PDPA 2010, and it's a public service, so downtime hurts real people. Healthcare is
one of the most targeted sectors worldwide, and ransomware and data theft against
hospitals and clinics regularly cause both breaches and outages. This threat model
works out what's worth protecting, where it can be reached, who uses it and what can
realistically go wrong, so every control in this report traces back to a real risk.

I kept the process simple: list the assets, the entry points and the actors, then the
attacks that could hit the confidentiality, integrity and availability (CIA) of those
assets, each linked to the control that handles it.

---

## 4.1 Assets

| Asset | Why it matters | Main CIA concern |
|-------|----------------|------------------|
| Patient data in PostgreSQL (appointments, assistance requests, account info) | Regulated personal and health data, the agency's core responsibility | Confidentiality, Integrity |
| Staff identities and roles (OpenLDAP + Keycloak) | A compromise gives privileged access to the whole platform | Confidentiality, Integrity |
| Login tokens and sessions (JWTs) | A stolen token lets someone impersonate a user or abuse their rights | Confidentiality, Integrity |
| The public portal (Next.js + FastAPI behind Nginx) | Public service; downtime stops people booking care | Availability |
| Monitoring evidence (Wazuh indexer data) | Logs must be tamper-proof for detection and accountability | Integrity, Availability |
| Host servers and admin access (SSH, sudo) | Full host compromise defeats every app control | All three |
| Credentials and secrets (.env files, DB users, certificates) | One leak can lead to a wider compromise | Confidentiality |

The most important assets are patient data and the identity and admin layer that
protects it. The SIEM matters too, because its logs have to stay trustworthy during an
incident.

---

## 4.2 Entry Points

| Entry point | Exposure | Control |
|-------------|----------|---------|
| Public web (Nginx 80/443) | Internet-facing | TLS 1.3, security headers, HTTP to HTTPS, one hardened entry point |
| Keycloak admin console (`/auth/admin/`) | Through the web path | Nginx ACL, IT subnet only |
| SOC dashboard (Server 2, 443) | Operators | TLS, login, roles |
| SSH admin access (2222) | Both servers | Ed25519 keys only, no root, fail2ban, UFW |
| Wazuh agent channel (1514/1515) | Server to server | Private LAN only, off the internet |
| Internal Docker network | After a compromise | Service isolation; PostgreSQL has no host port |
| Backups and credentials at rest | Local | chmod 600 .env, restricted folders |

The public surface is kept small on purpose: in practice only Nginx on 80/443.
Everything else is private LAN only, limited to a subnet, or not on a host port at
all. That's the most important design choice in the system.

---

## 4.3 Actors

| Actor | Normal role | Threat if abused or compromised |
|-------|-------------|---------------------------------|
| Patient (public user) | Books appointments, reads notices | Account takeover, abuse of public endpoints, injection attempts |
| Clinical staff | Logged-in clinical access | Too much access, misuse of patient data |
| Administrator / IT | Manages Keycloak, servers, SSH and sudo | Highest-value target; full control if compromised |
| SOC analyst | Read-only monitoring on the dashboard | Must never be able to change data or evidence |
| External attacker | None | Scanning, brute force, injection, DoS, phishing for admin logins |
| Malicious or careless insider | Some legitimate access | Abusing access, leaking data, deleting by accident |

Roles are kept separate (Admin, Clinical Staff and Patient from LDAP groups; SOC
analyst read-only), so one compromised account can only do what its role allows.

---

## 4.4 Potential Attacks and Mitigations

Putting the assets, entry points and actors together, these are the attacks that
matter most for this platform. Each has its main CIA impact, the control in place and
the risk that's left.

| # | Threat | CIA | Mitigation in place | Remaining risk |
|---|--------|-----|---------------------|----------------|
| T1 | Web injection (SQLi, XSS, path traversal) against the portal | C, I | Pydantic input validation; parameterised queries; least-privilege DB user (no DROP or DELETE); Nginx security headers and CSP | Logic flaws that pass validation |
| T2 | Password guessing on SSH or login | C | SSH keys only on 2222, no root; fail2ban bans after 5 fails; Keycloak handles logins | A stolen valid key or token |
| T3 | Stolen or replayed session token (JWT) | C, I | Short expiry and refresh rotation; TLS 1.3; token checked on every endpoint | Theft within the token's lifetime |
| T4 | Privilege escalation or broken access control (OWASP A01) | C, I | Roles from LDAP groups; least-privilege DB user; read-only SOC analyst; admin console limited to the IT subnet | A wrong role mapping |
| T5 | Personal data exposed at rest or in transit (OWASP A05) | C | TLS 1.3 and LDAPS; PostgreSQL on the internal network only; secrets in chmod 600 .env, not hardcoded | Full host compromise reading memory or disk |
| T6 | Moving sideways after a container breach | C, I | Docker network isolation; no PostgreSQL host port; read-only Nginx config; non-root containers | Kernel or container escape bugs |
| T7 | Tampering with or disabling logs to hide activity (OWASP A09) | I, A | Wazuh agent sends events off the host in real time to a separate SIEM; private LAN; FIM on /etc, /usr/bin and the app folder | Outbound traffic blocked before detection |
| T8 | Denial of service against the portal | A | One hardened entry point; firewalled surface (production: upstream rate limiting, WAF, load balancer) | Volumetric DDoS beyond one host |
| T9 | Unauthorised config or file changes on the host | I | Real-time FIM alerts; read-only and immutable configs; CIS checks (SCA) | Changes in paths that aren't monitored |
| T10 | Data loss from deletion, corruption or failure | A, I | Cron backups (DB every 4 h, LDAP and Wazuh daily, 7 days kept); written restore steps; RPO 4 h | Loss within the backup interval |
| T11 | Phishing an administrator | C, I | Small admin surface (SSH keys only, admin console locked to a subnet); instant account disable in Keycloak; login events monitored | Human error, which technology alone can't fix |
| T12 | Insider misuse or accidental deletion | C, I, A | Least privilege; separate roles; Wazuh audit trail; backups | An authorised person acting badly |

### Mapping to CIA and standards

- **Confidentiality:** encryption in transit (TLS 1.3 and LDAPS), network isolation,
  least-privilege data access and careful secret handling. Covers the PDPA Security
  Principle and OWASP A05.
- **Integrity:** input validation, limited DB permissions, read-only config, File
  Integrity Monitoring, and logs kept on a separate server. Covers OWASP A01, A08 and
  A09.
- **Availability:** a small, firewalled attack surface and tested backups with a set
  RPO. Covers the agency's need to keep running.

Every control in Section 6 is there to reduce one or more of T1 to T12, and Section 9
tests that those controls work.

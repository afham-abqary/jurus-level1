# Smart Healthcare Appointment Management Platform
## Technical Implementation Companion Document

This document supplements the main design report with implementation-level
detail and evidence: application functionality, request/data flows, the RBAC
model, certificate and secrets management, security-header rationale, the
read-only Nginx hardening, and compliance mappings. It reflects the system
**as actually built and tested**, not just as designed.

---

## 1. Application Functionality

The platform is a citizen-facing web portal with role-separated features.

| Feature | Who | Endpoint(s) | Notes |
|---|---|---|---|
| Health notices | Public (no login) | `GET /api/notices` | Open to everyone |
| Book / view / cancel appointments | Patient | `GET/POST /api/appointments`, `POST /api/appointments/{id}/cancel` | Patient sees only their own |
| Submit / track assistance requests | Patient | `GET/POST /api/assistance` | Patient sees only their own |
| Profile & password | Any user | Keycloak Account Console `/auth/realms/healthcare/account` | Self-service via IdP |
| Appointment schedule (all patients) | Staff | `GET /api/staff/appointments` | Role-gated |
| Assistance triage + resolve | Staff | `GET /api/staff/assistance`, `POST /api/staff/assistance/{id}/resolve` | Role-gated |

Cancellations and resolutions are **status changes, never hard deletes**: the
application database role has no `DELETE` privilege, preserving an audit trail.

---

## 2. Request / Data Flow (end-to-end)

**Authentication (login):**
1. Browser opens `https://healthcare.local` (Next.js SPA via Nginx).
2. User clicks Sign in and is redirected to Keycloak (`/auth`): OAuth2 Authorization
   Code + PKCE flow.
3. Keycloak authenticates the user:
   - **Patients**: against Keycloak's own store (self-registered).
   - **Staff**: against **OpenLDAP** via LDAPS (user federation).
4. Keycloak issues a signed JWT (RS256). Realm roles are embedded
   (`realm_access.roles`), including roles mapped from LDAP groups for staff.
5. SPA stores the token and silently refreshes it (short 5-min access token,
   refresh-token rotation).

**Authorised API call (e.g. book appointment):**
1. SPA calls `POST /api/appointments` with `Authorization: Bearer <JWT>`.
2. Nginx terminates TLS 1.3 and proxies to FastAPI on the internal network.
3. FastAPI (`auth.py`) fetches Keycloak's JWKS (cached) and verifies the JWT
   **signature, expiry, and audience/authorized-party**.
4. Pydantic validates the request body.
5. The handler writes via the least-privilege `app_user` over the internal-only
   Docker network to PostgreSQL (scram-sha-256 auth).
6. Ownership is enforced by filtering on the token's `sub` claim: a patient can
   never read another patient's records (OWASP A01).

```
Browser ──TLS1.3──> Nginx ──/api──> FastAPI ──JWT verify (JWKS from Keycloak)
                      │                 └── SQLAlchemy (app_user, SELECT/INSERT/UPDATE)
                      │                          └──> PostgreSQL (internal net, scram)
                      └──/auth──> Keycloak ──LDAPS──> OpenLDAP (staff identities)
```

---

## 3. Role-Based Access Control (RBAC) Matrix

Three realm roles. Patients self-register (default `patient`); staff roles are
derived from OpenLDAP group membership (`cn=clinical-staff`, `cn=admin`).

| Action | patient | clinical-staff | admin |
|---|:--:|:--:|:--:|
| View public health notices | yes | yes | yes |
| Book / cancel **own** appointments | yes | yes | yes |
| Submit / view **own** assistance requests | yes | yes | yes |
| View **all** appointments (schedule) | no | yes | yes |
| View / resolve **all** assistance requests | no | yes | yes |
| Keycloak admin console (`/auth/admin/`) | no | no | yes (IT subnet only) |

Enforcement is layered: Nginx ACL (admin console), JWT validation (every
protected endpoint), `require_role()` dependency (function level), and
`subject_id` ownership filters (row level). Verified: a patient token against
`/staff/*` returns **HTTP 403**; a staff token returns **200**.

Demo accounts:

| Username | Source | Password | Role |
|---|---|---|---|
| `patient1` | Keycloak | `Patient#123` | patient |
| `dr.lim` | OpenLDAP | `Ldap#12345` | clinical-staff |
| `it.admin` | OpenLDAP | `Ldap#12345` | admin |

---

## 4. Identity & Federation

- **Keycloak** is the identity broker (OAuth2/OIDC, JWT issuance).
- **OpenLDAP** is the authoritative staff directory.
- Keycloak federates OpenLDAP over **LDAPS (port 636)**. Trust is established
  with a CA-signed LDAP certificate (`CN=openldap`) and our local CA imported
  into Keycloak's truststore (`KC_TRUSTSTORE_PATHS`).
- A **role-ldap-mapper** maps LDAP `groupOfNames` groups to realm roles, so
  `cn=clinical-staff` to `clinical-staff` and `cn=admin` to `admin` automatically.
- Federation is `READ_ONLY`: staff are managed in LDAP, never edited in Keycloak.
- Setup is reproducible via `keycloak/setup-ldap-federation.sh`.

---

## 5. Certificate / TLS Management

| Cert | Purpose | Issuer | Lifetime |
|---|---|---|---|
| `ca.crt` | Local root CA | self | 10 years |
| `healthcare.local.crt` | Nginx public TLS (TLS 1.3) | local CA | 825 days |
| `ldap.crt` (`CN=openldap`) | OpenLDAP LDAPS | local CA | 825 days |

- Generated by `certs/gen-certs.sh` (and an openssl container for LDAP).
- TLS 1.3 only at Nginx; TLS 1.0/1.1/1.2 disabled.
- **Production path**: replace the self-signed local CA with Let's Encrypt
  (public domain) or an internal enterprise PKI. The Nginx server block and the
  Keycloak truststore are the only touch points.
- Renewal: regenerate certs and reload Nginx (`nginx -s reload`); for LDAP,
  restart the OpenLDAP container.

---

## 6. Secrets Management

- All credentials live in `.env` (DB, Keycloak admin, LDAP, OIDC): **never**
  hardcoded in images or compose. `.env` is `chmod 600` and git-ignored;
  only `.env.example` (with `CHANGE_ME` placeholders) is tracked.
- Injected into containers via `env_file` / `environment`.
- The PostgreSQL application user holds least privilege (SELECT/INSERT/UPDATE).
- **Rotation procedure**: update the value in `.env`, update the corresponding
  secret in the service (e.g. `ALTER ROLE … PASSWORD` for DB, or Keycloak admin
  console for client secrets), then `docker compose up -d` to re-inject.
- Production hardening: migrate to Docker secrets / HashiCorp Vault so secrets
  are not present on disk in plaintext.

---

## 7. Security Headers (rationale)

Set by Nginx on every response (verified live):

| Header | Value | Why |
|---|---|---|
| `Strict-Transport-Security` | `max-age=63072000; includeSubDomains` | Force HTTPS (OWASP A05) |
| `X-Frame-Options` | `SAMEORIGIN` | Block cross-site framing/clickjacking |
| `Content-Security-Policy` | `default-src 'self'; … frame-ancestors 'self'` | Restrict sources |
| `X-Content-Type-Options` | `nosniff` | Stop MIME sniffing |
| `Referrer-Policy` | `strict-origin-when-cross-origin` | Limit referrer leakage |
| `server_tokens off` | - | Hide Nginx version (OWASP A02) |

**Deliberate trade-offs (documented, not accidental):**
- `X-Frame-Options: SAMEORIGIN` and `frame-ancestors 'self'` (rather than
  `DENY`/`'none'`) are **required** so the Keycloak JS adapter can load its
  same-origin silent-SSO iframe. Cross-origin framing is still blocked, so
  clickjacking protection holds.
- `script-src 'unsafe-inline'` is **required** by Next.js App Router's inline
  hydration/streaming scripts. A stricter alternative is per-request nonces via
  Next middleware, noted as a future enhancement.
- On the `/auth/` paths, the framing headers are intentionally relaxed to
  `SAMEORIGIN` so the Keycloak login/account consoles render correctly.

---

## 8. Nginx Configuration: Read-Only at Three Layers

The design claim "config cannot be modified even if the container is
compromised" is enforced in depth:

1. **Mount**: config + certs bind-mounted `:ro` (read-only inside container).
2. **Container filesystem**: `read_only: true` makes the *entire* root FS
   immutable; only `/tmp` and `/var/cache/nginx` are tmpfs. Proven: an in-container
   `echo >> /etc/nginx/nginx.conf` returns *"Read-only file system."*
3. **Host**: `host-setup/06-config-readonly.sh` sets root ownership, `0444`
   perms, and optional `chattr +i` immutability on the Ubuntu VM (the
   "outside the container" layer).

Additionally, Nginx runs from the **unprivileged image as uid 101** (non-root),
listening on 8080/8443 internally (mapped to host 80/443).

---

## 9. Database Security (as implemented)

- PostgreSQL has **no published host ports**; it is reachable only by the backend
  and Keycloak on the internal-only Docker network.
- Authentication is **scram-sha-256** (no trust/md5). `pg_hba.conf` permits only
  loopback and the private Docker subnet (`172.16.0.0/12`); everything else is
  rejected. *(This is the accurate control, the original "localhost only"
  wording did not fit a multi-container deployment; network isolation +
  subnet-scoped scram is the real mechanism.)*
- The application role `app_user` has **SELECT/INSERT/UPDATE only**: no DELETE,
  DROP, DDL, or system-catalog access.
- Separate least-privilege database/role for Keycloak.

---

## 10. Container Privilege Posture

| Container | Runs as | Notes |
|---|---|---|
| nginx | **non-root (uid 101)** | unprivileged image, read-only FS |
| backend (FastAPI) | **non-root (uid 10001)** | `no-new-privileges` |
| frontend (Next.js) | **non-root (uid 10002)** | multi-stage build |
| postgres | postmaster runs as **`postgres`** | official image drops privileges via gosu |
| keycloak | **non-root (uid 1000)** | official image default |
| openldap | root | slapd needs privileged bind; isolated, internal-only |

*(Corrected from the original blanket "all containers non-root", application
containers and Keycloak run non-root; OpenLDAP's slapd runs as root by image
design and is mitigated by network isolation + `no-new-privileges`.)*

---

## 11. Compliance Mapping

### OWASP Top 10 2025
| Risk | Control |
|---|---|
| A01 Broken Access Control | JWT + RBAC + row-level ownership; admin-console ACL |
| A02 Security Misconfiguration | Nginx hardening, `server_tokens off`, read-only FS |
| A05 Cryptographic Failures | TLS 1.3 only, LDAPS, scram-sha-256, no plaintext secrets |
| A07 Auth Failures | Keycloak OIDC, brute-force lockout, refresh-token rotation |
| A09 Logging/Monitoring | Wazuh agent + SIEM (Server 2), rsyslog, FIM |

### ISO/IEC 27001:2022 Annex A (representative)
| Control | Where |
|---|---|
| A.5.15 Access control | RBAC matrix, Keycloak |
| A.5.17 Authentication information | Keycloak, scram, `.env` 600 |
| A.8.9 Configuration management | Read-only configs, version-controlled compose |
| A.8.24 Use of cryptography | TLS 1.3, LDAPS, CA management |
| A.8.13 Information backup | pg/ldap/wazuh cron backups, 7-day retention |
| A.5.24/.25 Incident management | Wazuh alerting + reporting procedure (below) |

### Malaysian legal
- **PDPA 2010 (Security Principle)**: encryption in transit, least privilege,
  access control, backups satisfy the practical-steps requirement.
- **Cyber Security Act 2024 (Act 854)**: NCII-adjacent; see incident reporting.

---

## 12. Incident Response & NACSA Reporting (procedure)

1. **Detect**: Wazuh SIEM (Server 2) raises an alert (auth anomaly, FIM change,
   failed-login spike). Fail2ban auto-bans brute-force sources.
2. **Triage**: SOC analyst reviews on the Wazuh dashboard; classify severity.
3. **Contain**: isolate Server 1 (UFW), revoke affected Keycloak sessions /
   disable accounts (effective immediately), rotate credentials.
4. **Eradicate / Recover**: restore from backups (see DR), patch root cause.
5. **Report**: for NCII-adjacent incidents, notify **NACSA** within the
   statutory timeframe under the Cyber Security Act 2024; record evidence from
   Wazuh and rsyslog.
6. **Review**: post-incident review; update controls.

---

## 13. Validation Evidence (collected so far)

- TLS 1.3 + HTTP/2 negotiated; HTTP to HTTPS 301; security headers present.
- Public `/api/notices` returns 200 with **no** token.
- Patient booked appointment (id=1); patient blocked from `/staff/*` (**403**).
- LDAP staff (`dr.lim`) login gives a token with `clinical-staff`, so `/staff/*` returns **200**.
- LDAP to role mapping: `dr.lim` is clinical-staff, `it.admin` is admin.
- Postgres `app_user` privileges = SELECT/INSERT/UPDATE only.
- Nginx config write blocked by read-only FS; Nginx runs as uid 101.
- Postgres enforces scram-sha-256, subnet-restricted pg_hba.

> **Pending (to be completed after full VM setup):** formal VAPT (nmap,
> testssl.sh/SSL Labs grade, OWASP ZAP) and DR restore timing (RTO/MTD/MTO
> evidence). These map to report sections 5.0 (VAPT) and the DR metrics table.

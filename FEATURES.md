# System Features: A to Z

A complete inventory of every feature in the Smart Healthcare Appointment
Management Platform (JURUS Level 1), from the big architectural pieces down to
the small implementation details. Grouped by area, nothing left out.

---

## 1. Identity & Authentication

- **Keycloak as the identity provider**: OIDC / OAuth2, runs the `healthcare` realm.
- **OpenLDAP user federation**: staff accounts live in LDAP, federated into Keycloak.
- **LDAPS (LDAP over TLS)**: federation connects over `ldaps://openldap:636`, not plaintext 389.
- **CA-validated LDAPS**: Keycloak trusts the local CA so the OpenLDAP cert (CN=openldap) actually validates; truststore SPI set to `always`.
- **Two user sources, by design:**
  - **Patients**: created directly in Keycloak (self-service / seeded).
  - **Staff** (clinical-staff, admin): sourced from OpenLDAP via federation only.
- **LDAP group to realm role mapping**: `role-ldap-mapper` maps LDAP `groupOfNames` groups to Keycloak realm roles, so group membership drives access.
- **Read-only LDAP federation**: `editMode=READ_ONLY`, `importEnabled=true`; users import lazily on first login.
- **Full LDAP sync on setup**: `triggerFullSync` pulls staff in up front; falls back to lazy import if the endpoint errors.
- **Idempotent federation setup**: re-running the setup script deletes any existing `openldap-staff` provider first.
- **Demo seed account**: `patient1` seeded into the realm for demos; staff deliberately *not* seeded (they come from LDAP).
- **Silent SSO**: Keycloak JS adapter uses a same-origin hidden iframe (`silent-check-sso`) to refresh session state without a full redirect.
- **Hostname-correct redirects**: `KC_HOSTNAME` set to the full public HTTPS URL incl. `/auth` so Keycloak builds absolute redirects on :443, not its internal :8443.

## 2. Token Handling & Authorization (API)

- **JWT bearer auth**: every protected endpoint requires a Keycloak-issued JWT.
- **RS256 signature verification**: tokens validated against the realm JWKS.
- **JWKS caching**: keys fetched once and cached for 1 hour, re-fetched on expiry.
- **Issuer-pinned validation**: JWKS pulled from the configured `OIDC_ISSUER`.
- **Audience check**: token must carry the expected `aud` (`healthcare-api`)…
- **…with azp fallback**: or an authorized party (`azp`) in the allow-list (`healthcare-frontend`, `healthcare-api`), since Keycloak doesn't always stamp `aud`.
- **Signature + expiry always enforced**: `aud` handled manually, but sig/exp never bypassed.
- **Role-based access control**: `require_role(...)` dependency requires at least one matching realm role.
- **Realm-role extraction**: roles read from `realm_access.roles` in the token.
- **Clear auth failures**: 401 for invalid/wrong-audience tokens, 403 for insufficient role.

## 3. Application Features (API endpoints)

- **Health check**: `GET /health` returns service status.
- **Current user profile**: `GET /me`; **auto-creates the patient row on first login** (upsert keyed on `subject_id`), derives display name from token claims.
- **Public health notices**: `GET /notices`, intentionally **no authentication**, ordered newest first.
- **List my appointments**: `GET /appointments`, scoped to the caller's `subject_id`, ordered by schedule.
- **Book an appointment**: `POST /appointments`; **rejects bookings in the past** (422).
- **Cancel an appointment**: soft-cancel (status flip to `cancelled`, **never a hard DELETE**, preserves audit trail).
  - **Ownership enforced**: a patient can only cancel their own; returns **404 (not 403) to avoid leaking existence** of others' records.
- **List my assistance requests**: `GET /assistance`, scoped to caller, newest first.
- **Submit assistance request**: `POST /assistance` with category + details.
- **Staff: full appointment schedule**: `GET /staff/appointments`, role-gated (`clinical-staff` / `admin`), joins patient names across all patients.
- **Staff: triage queue**: `GET /staff/assistance`, all requests, role-gated.
- **Staff: resolve a request**: `POST /staff/assistance/{id}/resolve`, flips status to `resolved`.
- **Patient data isolation**: every patient-facing path keys off `subject_id` *from the token*, never an ID from the request body.

## 4. Input Validation

- **Pydantic schemas** on all write paths.
- **Field constraints**: clinic name 2–120 chars; assistance category 2–80; details 2–2000.
- **Request body size cap**: Nginx `client_max_body_size 5m`.
- **Past-date guard** on appointment booking.
- **API docs disabled**: `docs_url`/`redoc_url` turned off (no public Swagger/Redoc).

## 5. Frontend

- **Next.js (standalone output)**: minimal runtime image.
- **`poweredByHeader` disabled**: no `X-Powered-By` leak.
- **Single Keycloak instance** for the whole SPA.
- **Origin-derived auth URL**: Keycloak URL built from `window.location.origin + /auth`, so no build-time hostname baking; works behind Nginx on any host.
- **Thin fetch wrapper** (`api()`): central place for all backend calls via `/api`.
- **Automatic token refresh**: refreshes the token if it's within 30s of expiry before each call.
- **Bearer header injection**: attaches the token automatically when present.
- **Structured error surfacing**: non-2xx responses throw with status + body; 204 handled as null.

## 6. Data Layer (PostgreSQL)

- **Four core tables**: `patients`, `appointments`, `assistance_requests`, `health_notices`.
- **Identity columns**: `BIGINT GENERATED ALWAYS AS IDENTITY` primary keys.
- **Timestamps**: `TIMESTAMPTZ DEFAULT now()` on all tables.
- **Seeded notices**: clinic hours + vaccination drive inserted on init.
- **Least-privilege app role**: `app_user` has **SELECT / INSERT / UPDATE only**: no DELETE, no DROP, no DDL. Even if the app is popped it can't wipe or reshape the schema.
- **Default privileges set**: grants extended to future tables/sequences in `public`.
- **Separate Keycloak DB role**: Keycloak gets its own role + database, isolated from the app DB.
- **SCRAM-SHA-256 auth**: enforced via `POSTGRES_HOST_AUTH_METHOD` and `initdb` args; no trust/md5.
- **Custom `pg_hba.conf`**: connections restricted to loopback + the internal Docker subnet (`172.16.0.0/12`); everything else rejected by default.
- **No published DB port**: Postgres only `expose`d on the internal network, never bound to the host.
- **First-run init script**: runs once on first Postgres start with access to the real env passwords.
- **DB healthcheck**: `pg_isready` gate so dependents wait for a healthy DB.

## 7. Reverse Proxy & Web Security (Nginx)

- **Single ingress**: Nginx is the only publicly exposed service (80/443); everything else is internal.
- **HTTP to HTTPS redirect**: all :80 traffic 301'd to HTTPS.
- **TLS 1.3 only**: no downgrade to older protocols; server cipher preference on.
- **HTTP/2** enabled on the HTTPS listener.
- **HSTS**: `max-age=63072000; includeSubDomains`.
- **Content-Security-Policy**: `default-src 'self'`, scoped img/style/script/connect, `frame-ancestors 'self'`.
- **X-Frame-Options: SAMEORIGIN**: clickjacking protection, tuned to still allow Keycloak's same-origin SSO iframe.
- **X-Content-Type-Options: nosniff**.
- **Referrer-Policy: strict-origin-when-cross-origin**.
- **Header re-declaration handled**: headers restated inside location blocks (since `add_header` in a location drops server-level ones).
- **Rate limiting**: `limit_req` zone, 10 r/s per IP with burst 20, in front of Fail2ban.
- **Server token suppression**: `server_tokens off`, no version banner.
- **Keycloak admin console IP allow-list**: `/auth/admin/` restricted to the IT subnet (`10.10.20.0/24`); demo-only LAN/bridge ranges flagged for removal in prod.
- **Public auth endpoints**: `/auth/` login/token paths proxied with their own framing/HSTS headers.
- **API proxying**: `/api/` goes to FastAPI with `X-Real-IP` / `X-Forwarded-For` / `X-Forwarded-Proto` set.
- **Frontend proxying**: everything else goes to Next.js.
- **Health endpoints**: `/healthz` on both HTTP and HTTPS for probes/healthchecks.
- **SSL session cache**: shared 10m cache, 10m timeout.

## 8. Container Hardening (Docker)

- **Two isolated networks**: `edge` (public) and `internal` (`internal: true`, no route out).
- **No published app ports**: only Nginx publishes; backend/frontend/keycloak/postgres/ldap are `expose`-only.
- **Non-root containers**: backend (uid 10001), frontend (uid 10002), Nginx unprivileged image (uid 101).
- **Read-only root filesystem**: Nginx container `read_only: true`; only writable paths are tmpfs (`/tmp`, `/var/cache/nginx`).
- **`no-new-privileges`**: set on every service.
- **Cert bootstrap container**: one-shot `cert-init` copies certs into a Linux-native volume owned by uid 101 (works around Windows bind-mount perms; harmless on Linux).
- **Read-only mounts**: config, certs, init scripts and pg_hba all mounted `:ro`.
- **Dependency ordering**: `depends_on` with health/started conditions (Nginx waits on cert-init + frontend + backend + keycloak; backend waits on healthy Postgres).
- **Container healthchecks**: Nginx (`wget /healthz`), Postgres (`pg_isready`), backend (httpx `/health`).
- **Restart policies**: `unless-stopped` on long-running services, `no` on the one-shot.
- **Named volumes**: `pg_data`, `ldap_data`, `ldap_config`, `nginx_certs`.
- **Multi-stage frontend build**: separate build and runtime stages, only build artifacts copied into the runner.
- **Pinned base images**: explicit tags (postgres:16-alpine, keycloak:26.0, node:20-slim, python:3.12-slim, nginx-unprivileged:1.27-alpine, openldap:1.5.0).

## 9. Host Hardening (both servers)

- **UFW default-deny inbound**: explicit allow-list only.
  - **Server 1:** 80, 443 (public), 2222 (SSH); outbound 1514/1515 to Wazuh only.
  - **Server 2:** 443 (SOC dashboard), 2222 (SSH); 1514/1515 restricted to the private LAN subnet.
- **Fail2ban**: bans after 5 failed attempts (1h ban, 10m window), banned via UFW.
  - Jails: `sshd` (port 2222, systemd backend), `nginx-http-auth`, `nginx-limit-req`: pointed at the bind-mounted Nginx logs.
- **SSH hardening** (drop-in config, both servers):
  - Custom port **2222**.
  - **Ed25519 keys only** (`PubkeyAcceptedAlgorithms` / `HostKeyAlgorithms`).
  - **Root login disabled**, **password auth disabled**, empty passwords denied.
  - Keyboard-interactive / challenge-response off.
  - X11 forwarding off, TCP forwarding off.
  - `MaxAuthTries 3`, `LoginGraceTime 30`, `ClientAliveInterval 300`, `ClientAliveCountMax 2`.
  - **`sshd -t` config validation** before applying.
  - **ssh.socket disabled**: Ubuntu 24.04 socket activation ignores the `Port` directive, so it's switched to the traditional service.
  - Listening-socket verification + safety reminder to test a new session before logging out.
- **Automatic security patching**: `unattended-upgrades` enabled with periodic update/autoclean.
- **Service attack-surface reduction**: `avahi-daemon`, `cups`, `bluetooth` disabled if present.
- **Config read-only at host level**: Nginx config + certs set `root:root`, dirs `0555`, files `0444`.
- **Private key lockdown**: cert dir `0500`, `.crt` `0444`, `.key` `0400` (root-only).
- **Immutable config**: `chattr +i` on Nginx config so even root can't rewrite it without explicitly clearing the flag.

## 10. TLS / PKI

- **Local CA**: 4096-bit RSA CA, 10-year validity.
- **Server certificate**: 2048-bit key, signed by the local CA, 825-day validity, SHA-256.
- **SAN-based cert**: Subject Alternative Name for the domain (modern browser requirement).
- **Proper cert extensions**: `serverAuth` EKU, `digitalSignature`/`keyEncipherment`, `CA:FALSE`.
- **Key permission hygiene**: private keys `chmod 600`; CSR/ext scratch files cleaned up after signing.
- **CA distributable**: `ca.crt` exported for client trust stores to clear browser warnings.
- **Configurable domain**: defaults to `healthcare.local`, overridable as an argument.

## 11. SIEM / Monitoring (Wazuh, Server 2)

- **Dedicated isolated SIEM VM**: Wazuh runs on Server 2; if Server 1 is compromised, the logs/SIEM aren't.
- **Wazuh Manager + Indexer + Dashboard** stack.
- **Wazuh agent on Server 1**: ships logs encrypted over the private LAN (1514).
- **File Integrity Monitoring (FIM)**: watches `/etc`, `/usr/bin`, and the app directory.
- **Private-LAN-only telemetry**: agent ports (1514 events / 1515 enrollment) restricted to the LAN subnet at the firewall.
- **Version pinning**: agent pinned to the manager/indexer version (4.9.2) to keep them in lockstep; repo keyed to the `4.x` line.
- **GPG-verified package source**: Wazuh apt repo added with a signed keyring.

## 12. Backup & Disaster Recovery

- **PostgreSQL backups**: every 4 hours via cron (drives the 4h RPO); compressed timestamped `.sql.gz`, 7-day retention.
  - **Password-aware**: loads the superuser password from the chmod-600 `.env` and passes it via `PGPASSWORD` (needed because scram-sha-256 demands a password even on the local socket).
  - **Guard rail**: aborts if no password is found (the bug that previously produced silent empty dumps).
  - **Integrity check**: `gzip -t` verifies the dump is a valid, non-empty archive.
- **PostgreSQL restore script**: documented, single-command restore; this is the step timed for the RTO figure.
- **OpenLDAP backups**: daily `slapcat` export to compressed LDIF, 7-day retention, integrity-checked.
- **Wazuh backups**: daily tar of `/var/ossec/etc` (config, custom rules/decoders, shared agent config, `client.keys`); stock ruleset deliberately excluded (ships with the image); pointer to OpenSearch snapshot repo for full index snapshots.
- **Consistent backup hygiene**: all backup jobs: timestamped output, integrity verification, automated retention pruning, status logging.
- **Recovery objectives defined**: RPO 4h, RTO 30min, MTO 4h, MTD 8h (documented in the DR runbook).

## 13. Architecture & Documentation

- **Two-VM split**: Server 1 (app stack) and Server 2 (isolated SIEM).
- **Defense in depth**: network isolation, firewall, reverse proxy, container hardening, app-level authz and a least-privilege DB.
- **CIA triad coverage**: confidentiality (TLS, RBAC, least-priv), integrity (FIM, audit-preserving soft deletes, immutable config), availability (backups, healthchecks, rate limiting, Fail2ban).
- **Threat model**: T1–T12 documented threats mapped to controls.
- **Compliance mapping**: controls mapped to OWASP Top 10, CIS Benchmarks, and Malaysian law (Computer Crimes Act 1997, PDPA 2010/2024, Cyber Security Act 2024 / NCII) plus international benchmarks (ISO 27799, NIST CSF, GDPR).
- **Validation testing**: documented test procedures (V-tests) for each control, incl. firewall verification and backup restore timing.
- **Engineering decision records**: justifications for each major stack choice (Wazuh, Keycloak+OpenLDAP, single Nginx ingress, default-deny UFW, tiered cron backups).
- **Deployment runbooks**: README + DOCUMENTATION covering setup and operations.
</content>
</invoke>

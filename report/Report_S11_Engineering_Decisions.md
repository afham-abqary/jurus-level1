# 11.0 Engineering Decisions & Trade-offs

This section covers the main decisions I made while designing and building the Smart
Healthcare Appointment Management Platform, the options I looked at, and what I gave
up. The challenge values engineering over complexity, so the aim isn't to show the
most complex solution. It's to show that each choice was made on purpose, fits the
scope and can be defended. Each decision covers the problem, the options, what I chose
and the trade-off.

---

## 11.1 Deployment platform: local VMs, not cloud

**Problem.** I needed infrastructure fully under my control for hardening, monitoring
and recovery, within three weeks and with no budget.

**Options.** (a) Public cloud (AWS or Azure free tier); (b) one host running
everything; (c) two local VirtualBox VMs on a private LAN.

**Decision.** Two Ubuntu Server 24.04 LTS VMs in VirtualBox, `Server 1` (application)
and `Server 2` (SIEM), joined by a private network (`10.10.99.0/24`) and bridged to
the LAN for access.

**Why.** Local VMs give me full control of the OS, kernel settings, firewall and
network, with no running cost and no patient data sent to a third-party cloud during
development, which is the safer default under PDPA 2010. It also meant I practised
the same setup, hardening and recovery steps an assessor can repeat.

**Trade-off.** No cloud scaling (auto-scaling, availability zones), and limited host
resources. That's fine for a Level 1 build in one region. The design notes where a
production setup would change (managed database, load balancer, multiple zones)
without changing the security model.

---

## 11.2 Two servers: keeping the SIEM away from the app

**Problem.** The agency needs monitoring that can still be trusted if the app is
breached. If the logs and the log collector sit on the same host an attacker takes
over, the evidence can be changed or deleted.

**Options.** (a) One host running both the app and Wazuh; (b) a separate monitoring
host.

**Decision.** `Server 2` runs the whole Wazuh stack. `Server 1` only runs a small
Wazuh agent that sends events out over the private LAN.

**Why.** Keeping them apart protects the monitoring. Breaking into the public app
doesn't give an attacker the SIEM, the stored evidence or the SOC dashboard. This
covers OWASP A09 (Security Logging and Monitoring Failures) and helps with
accountability after an incident.

**Trade-off.** Two hosts use more memory and take more work than one, and my laptop
can't run both full stacks at the same time (see 11.9). I decided a separate SIEM was
worth more than the convenience of one host.

---

## 11.3 SIEM: Wazuh over ELK, Splunk or Graylog

**Problem.** The platform needs central logging, host intrusion detection, file
integrity monitoring and a SOC dashboard, with no licence cost or trial limit.

**Options.** Elastic (ELK), Splunk Free, Graylog, UTMStack, Wazuh.

**Decision.** Wazuh 4.9.2 (Manager, Indexer and Dashboard).

**Why.** Wazuh includes agent log collection, FIM, rootcheck and SCA (CIS policy
checks) on top of an OpenSearch indexer and a dashboard, all in one open-source
product. Splunk's free tier is capped at 500 MB a day and isn't open source. ELK and
Graylog give you search but need detection and FIM added separately, and they use
just as much RAM, since they run the same kind of search engine Wazuh uses. UTMStack
is newer and heavier. Wazuh gave me the most security features for the effort and
cost.

**Trade-off.** Wazuh's indexer (OpenSearch/Lucene) needs a lot of memory, so I had to
tune resources (11.9). That was worth it to get FIM, HIDS and SCA out of the box.

---

## 11.4 Identity: Keycloak in front of OpenLDAP

**Problem.** Staff logins need central accounts, roles and instant account disabling,
while patients use the public portal. Writing my own login system would be the bigger
risk (OWASP A07).

**Options.** (a) Usernames and passwords inside the app; (b) OpenLDAP only; (c)
Keycloak as an OIDC/OAuth2 broker, backed by OpenLDAP.

**Decision.** OpenLDAP stores staff accounts. Keycloak handles logins and issues JWTs
through OIDC, and FastAPI checks them on every protected endpoint. Roles (Admin,
Clinical Staff, Patient) come from LDAP groups.

**Why.** This separates where accounts are stored from how people log in, the same
way real company identity systems work. Keycloak gives standard tokens, refresh token
rotation and instant account disabling (tested: a disabled account can't log back
in). LDAP is the one source of truth for staff. FastAPI never handles passwords.

**Trade-off.** Two identity services mean more moving parts and a slower start
(Keycloak takes a while to set up its database on first run, which I noted in the
docs). I accepted that because a well-tested, standards-based login system is far
safer than writing my own.

---

## 11.5 One public entry point: Nginx reverse proxy

**Problem.** Users need to reach several containers (Next.js, FastAPI, Keycloak)
without each one being exposed to the internet.

**Decision.** Nginx is the only public container (ports 80/443). Everything else only
listens on Docker's internal network, and PostgreSQL has no host port at all.

**Why.** One entry point shrinks the attack surface to a single hardened process.
TLS 1.3 only, security headers, the HTTP to HTTPS redirect, `server_tokens off` and
the ACL limiting `/auth/admin/` to the IT subnet are all set in one place. This covers
OWASP A02 (Security Misconfiguration) and A05 (Cryptographic Failures). The Nginx
config is mounted read-only, so a compromised container can't change its own routing.

**Trade-off.** Nginx becomes a single point of failure; in production it would sit
behind a load balancer. For this scope, one well-hardened gateway is easier to secure
and understand than many exposed services.

---

## 11.6 Admin access: SSH keys only on 2222, with fail2ban

**Problem.** Admins need remote access, but it has to hold up against password
guessing and stolen credentials.

**Decision.** SSH only accepts Ed25519 keys on port 2222, with root and password
logins turned off. fail2ban bans an IP through UFW after 5 failed attempts.

**Why.** With keys only, there's no password to guess. Moving off port 22 cuts out
most random scanner noise, and fail2ban handles whatever is left. This maps to CIS
Ubuntu 24.04 L1 5.2.8/5.2.9 and the PDPA "practical steps" requirement.

**Trade-off.** Port 2222 and keys are a bit less convenient (keys have to be set up,
and the port has to be remembered). That small cost buys a big cut in exposure.

---

## 11.7 Network: default-deny UFW and a private monitoring LAN

**Problem.** Only the services the platform really needs should be reachable, and
monitoring traffic should never cross the public network.

**Decision.** UFW denies all inbound traffic by default on both servers. Server 1
allows only 80, 443 and 2222. Server 2 allows 443 (SOC), 2222, and 1514/1515 (agent)
only from the private `10.10.99.0/24` subnet. Wazuh traffic only uses the private LAN.

**Why.** With an allow list, any new or forgotten service is closed by default (CIS L1
3.5.1). Keeping agent enrolment (1515) and agent traffic (1514) on the private subnet
keeps the SIEM's intake ports off the internet.

**Trade-off.** Each new service needs its own rule. That's a little extra work, but
it's the right secure default.

---

## 11.8 Backups: scheduled dumps, not live replication

**Problem.** The agency needs critical data and services to be recoverable after
deletion, failure or disruption, with a set RPO.

**Options.** (a) Continuous replication or point-in-time recovery; (b) scheduled
dumps kept for a set time.

**Decision.** Three cron scripts: `pg_backup.sh` every 4 h (pg_dump to a timestamped
`.sql.gz`), and `ldap_backup.sh` and `wazuh_backup.sh` every 24 h, all kept for 7
days. That gives the patient database an RPO of 4 h.

**Why.** Dumps are simple, portable, easy to check and easy to restore into a scratch
database, which fits the brief's focus on simple operations and recovery that
actually works. The database is backed up every 4 h because appointment data changes
far more often than the directory or SIEM config.

**Trade-off.** Up to 4 hours of data could be lost, where live replication would lose
almost nothing. For this kind of data, and for how much simpler it is, a clearly
stated 4 h RPO is acceptable.

---

## 11.9 Resource tuning: sizing the SIEM to the host

**Problem.** While putting everything together, the Wazuh indexer's default Java
memory plus both VMs used up all the host's RAM and caused CPU soft lockups in the
guests.

**Decision.** I limited the SIEM instead of adding hardware: indexer heap fixed at
1 GB with a 2 GB container cap, the manager at 512 MB, the dashboard at 700 MB, and
the SIEM VM cut to 4.5 GB. I also made a rule to run only one full stack at a time,
since the host can't handle both plus the demo tools.

**Why.** I worked out the cause (memory, CPU and disk contention, not a software
bug), set limits so the SIEM can't starve the host, and checked it stayed stable. I
didn't cut the heap below what the security plugin needs: a 512 MB heap kept crashing
on startup, so I went back to the supported 1 GB. Some things you can't cut.

**Trade-off.** Less headroom for very high log volumes. For a demo with one agent,
this sizing is right, and the way to scale (more RAM, bigger heap) is written down.

---

## 11.10 Transport security: self-signed internal CA

**Problem.** All traffic (public HTTPS, LDAPS, Wazuh traffic, the indexer) has to be
encrypted, but there's no public domain or budget for a public CA here.

**Decision.** A self-signed internal CA issues the TLS, LDAPS and Wazuh certificates,
and Nginx enforces TLS 1.3.

**Why.** Traffic is encrypted and protected from end to end (OWASP A05). For an
internal system the agency controls, a private CA is the right trust model and avoids
managing public certificates for a system with no public domain.

**Trade-off.** Browsers show a warning until the CA is installed, and certificates are
renewed by hand. In production this would move to Let's Encrypt (ACME) or the
agency's own PKI without changing the design.

---

### Summary of decisions

| # | Decision | Why | Trade-off |
|---|----------|-----|-----------|
| 11.1 | Local VMs, not cloud | Full control, no cost, data stays local | No cloud scaling |
| 11.2 | SIEM on its own host | Monitoring survives an app compromise | More memory and work |
| 11.3 | Wazuh SIEM | Most security features for the cost | The indexer needs a lot of memory |
| 11.4 | Keycloak + OpenLDAP | Standard logins, instant account disabling | More moving parts |
| 11.5 | One Nginx entry point | One hardened place to audit | Single point of failure (load balancer in production) |
| 11.6 | SSH keys only, port 2222, fail2ban | No password guessing | Slightly less convenient |
| 11.7 | Default-deny UFW + private LAN | Closed by default, monitoring off the internet | A rule for each new service |
| 11.8 | Scheduled backups | Simple, portable, easy to restore; RPO 4 h | Up to 4 h of data loss |
| 11.9 | Limit SIEM resources | Stable through planning | Less headroom at scale |
| 11.10 | Self-signed internal CA | Right trust model, no public domain needed | Certificates renewed by hand |

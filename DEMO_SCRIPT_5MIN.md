# 5-Minute Live Demo & Defence: Running Order

## The hard constraint
The laptop cannot run both full stacks at once (CPU/disk/RAM contention causes freezes).
So the demo uses the **light combo that is proven stable**:
**Server 2 (SIEM) live + Server 1 running its agent only (app stack stopped).**
Anything that needs Server 1's *app* (portal, Keycloak, DB) is shown via the
**screenshots captured during validation**: not live. This is reliable and honest.

## Pre-stage BEFORE the clock starts (do this 10 min early)
1. Boot **Server 2**; wait until `docker compose ps` shows all 3 Wazuh containers Up.
2. Boot **Server 1**; do **not** start the app stack (`docker compose stop` if needed).
   Confirm the agent is up: it should show Active on Server 2.
3. On the laptop, in a browser (incognito): log into the Wazuh dashboard
   `https://192.168.8.10`, log in as `admin` with the indexer password. Leave it on Threat Hunting.
4. Have two terminals ready: one SSH/console on **Server 1**, one on **Server 2**.
5. Open the **screenshot pack** (portal, TLS, admin-403, DB least-priv, backup restore)
   and the **architecture diagram** in tabs.
6. Run the meeting/screenshare from a **second device (phone)** if possible, so the
   laptop is dedicated to the demo.

---

## The 5 minutes (≈ running order)

**0:00–0:40: What it is + architecture (diagram on screen)**
"Smart Healthcare Appointment platform for a clinic agency. Two servers: Server 1
runs the app, Nginx, Next.js, FastAPI, PostgreSQL, plus Keycloak/OpenLDAP for
identity. Server 2 is a separate Wazuh SIEM. I split them so that if the public app
is breached, monitoring and its evidence stay intact. Hardened to CIS, OWASP 2025,
PDPA/Cyber Security Act."

**0:40–1:20: The app works (screenshots)**
Show 2–3 screenshots: patient logs in via Keycloak, books an appointment, and it's
stored. "The application meets the business requirement; here it is working."
*(Screenshots because the app stack isn't the live half today.)*

**1:20–3:00: Live monitoring (the centerpiece)**
- Dashboard tour (10s): "real-time SOC view."
- On Server 2: `docker exec server2-siem-wazuh.manager-1 /var/ossec/bin/agent_control -l`
  Say: "agent on Server 1 is Active, shipping encrypted over the private LAN."
- **Live FIM:** on Server 1 run:
  `echo "demo change $(date)" | sudo tee -a /etc/fim_demo/patient_records.conf`
  Refresh Threat Hunting in the dashboard (`rule.groups:syscheck`) and the alert appears.
  "Any change to a sensitive file is flagged in seconds." *(This is the wow moment.)*

**3:00–4:00: Security depth + recovery (mostly screenshots, 1 live optional)**
- TLS 1.3-only: screenshot of the curl (1.3 succeeds, 1.2 refused).
- Admin console locked to IT subnet (403 from elsewhere): screenshot.
- DB least privilege: screenshot of `DROP TABLE` getting permission denied.
- Backup/recovery: screenshot of the timed restore: "RPO 4h, restore measured at
  ~1.4s, well under the 30-min RTO."

**4:00–4:45: The two findings**
"Validation caught two real issues, which I fixed:
1. The scheduled DB backup was silently failing: Postgres uses scram-sha-256, so
   pg_dump needed a password the script wasn't supplying. Fixed and re-verified.
2. The SIEM's indexer/agent ports were reachable from the LAN: Docker publishes
   ports below UFW, so the firewall rule was being bypassed. I bound them to the
   private interface; an external scan now shows them closed while the agent still
   works."
This is the strongest 45 seconds, it shows engineering judgement, not just setup.

**4:45–5:00: Close**
"So: a hardened, monitored, recoverable platform, with controls traced to a threat
model and proven by testing. Happy to dig into any part."

---

## Defence Q&A: likely questions, short answers
- *Why two servers?* Integrity of monitoring if the app host is compromised.
- *Why Wazuh over ELK/Splunk?* FIM+HIDS+SCA+dashboard in one OSS product; Splunk's
  free tier caps ingest and is proprietary.
- *Why self-signed certs?* Internal/agency system, no public domain; maps to ACME in
  prod without changing the architecture.
- *Biggest risk you couldn't fully solve?* Volumetric DDoS on a single host: would
  add upstream rate-limiting/WAF/LB in production.
- *How do you know backups work?* I restored one into a scratch DB and timed it (1.4s)
 , and that test is how I found the backup was previously failing.

## After the demo
`sudo poweroff` on BOTH VMs cleanly (avoid the .vbox corruption).

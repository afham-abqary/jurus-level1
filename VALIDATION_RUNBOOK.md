# Validation Evidence Runbook (V1–V12)

Goal: produce one screenshot **and** one saved text output per test, for Appendix B.
Convention: `<S1>` / `<S2>` = bridged IPs (check with `ip -br a`); private IPs are
`10.10.99.1` (S1) and `10.10.99.2` (S2).

Text outputs are saved to a folder on each VM:
```bash
mkdir -p ~/evidence
# then append ` | tee ~/evidence/Vx.txt` to commands, or screenshot the terminal
```

---

## SESSION 1: Server 1 app stack UP, Server 2 OFF
*(Tests V1-S1, V2, V3, V4, V5, V6, V7, V8, V9, V12)*

Setup:
```bash
# On Server 2: clean shutdown to free resources
sudo poweroff
# On Server 1: bring the full app stack up, wait for healthy
cd /opt/healthcare/server1-app
docker compose up -d
docker compose ps           # screenshot: all services Up/healthy
ip -br a                     # note <S1> bridged IP
```

### V1: Network exposure (run from the laptop)
```powershell
# PowerShell fallback if nmap isn't installed:
'80','443','2222','5432','8080' | % { "$_ -> " + (Test-NetConnection <S1> -Port $_ -InformationLevel Quiet) }
```
Or with nmap (laptop or another host):
```bash
nmap -Pn -p 1-65535 <S1>
```
Expect: 80, 443, 2222 **open**; 5432 and 8080 **closed/filtered**.
Screenshot the result for Appendix B. Validates T6, T7.

### V2 / V3: TLS 1.3 + redirect + headers (run from the laptop or S1)
```bash
# TLS 1.3 succeeds
curl -vk --tls-max 1.3 https://<S1>/healthz 2>&1 | grep -i "TLSv1.3"
# TLS 1.2 refused (server is 1.3-only)
curl -vk --tls-max 1.2 https://<S1>/healthz 2>&1 | grep -iE "alert|handshake|error"
# HTTP redirects to HTTPS
curl -sI http://<S1>/ | grep -i "location"
# Security headers + server_tokens off
curl -skI https://<S1>/ | grep -iE "strict-transport|x-frame|content-security|x-content-type|referrer|^server"
```
Expect: a `TLSv1.3` line; a handshake failure on 1.2; `Location: https://…`;
HSTS/X-Frame/CSP/X-Content-Type headers present; `Server: nginx` with **no version**.
Screenshot. Validates T5, T1.

### V4 / V5: SSH hardening + fail2ban (from the laptop)
```bash
# Password auth rejected
ssh -p 2222 -o PreferredAuthentications=password -o PubkeyAuthentication=no test@<S1>
# Root rejected
ssh -p 2222 root@<S1>
```
Expect: `Permission denied (publickey)` for both. Screenshot.
Then trigger fail2ban (5+ bad attempts), and on S1:
```bash
sudo fail2ban-client status sshd      # screenshot: shows banned IP + total
sudo ufw status | grep <attacker-ip>      # screenshot: shows the deny rule
```
Validates T2.

### V6 / V7: Database protection (on S1)
```bash
# From the laptop: Postgres port not reachable
# Test-NetConnection <S1> -Port 5432   -> should be False
# Least-privilege app user cannot run destructive SQL:
docker exec -it healthcare-app-postgres-1 psql -U <app_user> -d <app_db> -c "DROP TABLE appointments;"
docker exec -it healthcare-app-postgres-1 psql -U <app_user> -d <app_db> -c "DELETE FROM appointments;"
# Sanity: a permitted query works
docker exec -it healthcare-app-postgres-1 psql -U <app_user> -d <app_db> -c "SELECT count(*) FROM appointments;"
```
Expect: 5432 unreachable from the LAN; `permission denied` on DROP/DELETE; SELECT
works. Screenshot. Validates T1, T4, T5, T6.
*(Find `<app_user>`/`<app_db>` in `/opt/healthcare/server1-app/.env`.)*

### V8: Admin console ACL
```bash
# From a host OUTSIDE 10.10.20.0/24 (e.g. the laptop):
curl -skI https://<S1>/auth/admin/ | head -1     # screenshot, expect: HTTP/.. 403
```
Expect 403 Forbidden. Validates T4.
*(Note: nginx also allows the LAN subnet for the demo. To prove the
deny works, temporarily comment the `allow 192.168.8.0/24;` line, `docker compose
restart nginx`, re-test, then restore it. Mention this in the caption.)*

### V9: Disabled account cannot log in (browser, screenshots)
1. Log into Keycloak admin, go to Users > pick a test staff user, set **Enabled = Off** and Save. (screenshot)
2. Open the portal in a private window and try to log in as that user: **login refused**. (screenshot)
Validates T4, T11.

### V12: Backup + restore (on S1, measures RTO)
```bash
# Load the superuser password once (Postgres uses scram-sha-256, so a password is
# required even on the local socket; superuser = postgres):
SU_PW=$(grep '^POSTGRES_SUPERUSER_PASSWORD=' /opt/healthcare/server1-app/.env | cut -d= -f2-)

# Produce + verify a DB backup
bash /opt/healthcare/server1-app/backups/pg_backup.sh        # screenshot: "backup OK"
ls -lh /opt/healthcare/backups/postgres/                     # screenshot: timestamped .sql.gz
LATEST=$(ls -t /opt/healthcare/backups/postgres/*.sql.gz | head -1)
gzip -t "$LATEST" && echo "integrity OK"                     # screenshot
# Restore into a scratch DB and TIME it (the RTO number)
docker exec -e PGPASSWORD="$SU_PW" -i healthcare-app-postgres-1 psql -U postgres -c "CREATE DATABASE scratch_restore;"
time gunzip -c "$LATEST" | docker exec -e PGPASSWORD="$SU_PW" -i healthcare-app-postgres-1 psql -U postgres -d scratch_restore
# Verify data landed, then clean up
docker exec -e PGPASSWORD="$SU_PW" -i healthcare-app-postgres-1 psql -U postgres -d scratch_restore -c "\dt"   # screenshot: tables present
docker exec -e PGPASSWORD="$SU_PW" -i healthcare-app-postgres-1 psql -U postgres -c "DROP DATABASE scratch_restore;"
```
Record the `real` time from `time` and put it in the §8 RTO row. Validates T10.

End Session 1:
```bash
cd /opt/healthcare/server1-app && docker compose stop
```

---

## SESSION 2: Server 2 UP + Server 1 base/agent (app stack OFF)
*(Tests V1-S2, V10, V11 screenshots)*

Setup:
```bash
# Server 1 app stack already stopped above; just need the agent running (it is).
# Boot Server 2 (from the laptop VBoxManage or the GUI), wait ~2 min.
```

### V1: Server 2 exposure (from the laptop)
```powershell
'443','2222','1514','9200' | % { "$_ -> " + (Test-NetConnection <S2> -Port $_ -InformationLevel Quiet) }
```
Expect: 443, 2222 reachable; 1514 only from the private subnet; 9200 not public.
Screenshot.

### V10: Agent Active (on S2)
```bash
docker exec server2-siem-wazuh.manager-1 /var/ossec/bin/agent_control -l   # screenshot: jurus-server1-app Active
```

### V11: FIM real-time alert (browser, screenshot)
```bash
# On Server 1, trigger a change:
echo "integrity test $(date)" | sudo tee -a /etc/fim_demo/patient_records.conf
```
Then in the dashboard, open Threat Hunting and filter `rule.groups:syscheck`.
Screenshot the "File modified" alert with the diff. Validates T7, T9.

---

## Checklist
- [ ] V1 (S1 + S2)  [ ] V2  [ ] V3  [ ] V4  [ ] V5  [ ] V6  [ ] V7
- [ ] V8  [ ] V9  [ ] V10  [ ] V11  [ ] V12 (+ record RTO time)
- [ ] Paste outputs/screenshots into Appendix B, grouped by V-id
- [ ] Fill §8 RTO and the `<S1>/<S2>/<app_user>/<app_db>` placeholders in the report

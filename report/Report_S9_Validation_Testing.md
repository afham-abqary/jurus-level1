# 9.0 Validation & Testing

A control that's set up but never tested is just an assumption. This section checks
that the controls in Section 6 actually work. Each test has an objective, the method,
the expected result and the threat (T1 to T12) it checks. The tests are practical and
repeatable, so an assessor can run them and get the same result. The evidence
(command output and dashboard screenshots) is in the Appendix.

> `S1` is Server 1 (application) and `S2` is Server 2 (SIEM). Commands run from an
> outside client are run from another machine on the LAN; `<S1>` and `<S2>` are the
> bridged IPs.

---

## 9.1 Summary

| Test | Objective | Checks | Result |
|------|-----------|--------|--------|
| V1 | Only the intended ports are open | T6, T7, network setup | Pass |
| V2 | TLS 1.3 enforced, older versions refused | T5 | Pass |
| V3 | HTTP redirects to HTTPS; security headers present | T1, T5 | Pass |
| V4 | SSH accepts keys only; root and passwords refused | T2 | Pass |
| V5 | fail2ban bans a brute-force source | T2 | Pass |
| V6 | PostgreSQL can't be reached from the network | T5, T6 | Pass |
| V7 | The app's DB user can't run destructive SQL | T1, T4 | Pass |
| V8 | Keycloak admin console blocked outside the IT subnet | T4 | Pass |
| V9 | A disabled staff account can't log in | T4, T11 | Pass |
| V10 | Wazuh agent registered and Active | T7 | Pass |
| V11 | File Integrity Monitoring raises a real-time alert | T9 | Pass |
| V12 | Backups are valid and restore cleanly | T10 | Pass |

---

## 9.2 Network exposure (V1)

**Objective.** Check that each server only has its intended ports open.

**Method.**
```bash
# from another LAN machine
nmap -Pn -p- <S1>        # expect 80, 443, 2222 only
nmap -Pn -p- <S2>        # expect 443, 2222 (1514/1515 private LAN only)
# on the host, check Postgres has no published port
docker ps --format '{{.Names}} {{.Ports}}' | grep -i postgres
```
**Expected result.** S1 shows `80/tcp, 443/tcp, 2222/tcp` open and everything else
closed or filtered. S2 shows `443/tcp, 2222/tcp`. The agent ports 1514/1515 can't be
reached from outside `10.10.99.0/24`, and PostgreSQL has no host port.
**Checks T6, T7 and the default-deny setup (11.7).**

---

## 9.3 Transport security (V2, V3)

**Objective.** Check that TLS 1.3 is enforced, older protocols are refused, HTTP is
redirected and the security headers are set.

**Method.**
```bash
# TLS 1.3 (expect success)
curl -vk --tls-max 1.3 https://<S1> 2>&1 | grep -i "SSL connection using TLSv1.3"
# TLS 1.1 (expect handshake refused)
curl -vk --tls-max 1.1 https://<S1> 2>&1 | grep -i "alert\|handshake failure"
# redirect and headers
curl -sI http://<S1> | grep -i location
curl -skI https://<S1> | grep -iE "strict-transport|x-frame|content-security|x-content-type|server"
```
**Expected result.** TLS 1.3 connects and TLS 1.1 or older is refused. `http://`
returns a 301/302 to `https://`. Responses include `Strict-Transport-Security`,
`X-Frame-Options`, `Content-Security-Policy` and `X-Content-Type-Options`, and the
`Server` header shows no version (`server_tokens off`). **Checks T5 and T1 (OWASP
A02/A05).**

---

## 9.4 Admin access (V4, V5)

**Objective.** Check that SSH only accepts keys, root and password logins are off, and
brute-force sources get banned.

**Method.**
```bash
# password login should be rejected
ssh -p 2222 -o PreferredAuthentications=password -o PubkeyAuthentication=no jurus@<S1>
# root login should be refused even with a key
ssh -p 2222 root@<S1>
# trigger fail2ban with repeated failures, then check the jail
sudo fail2ban-client status sshd
sudo ufw status | grep <attacker-ip>
```
**Expected result.** Password and root attempts get `Permission denied (publickey)`.
After 5 failures, the source IP shows up in the `sshd` jail and as a UFW deny rule.
**Checks T2 (CIS 5.2.8/5.2.9, 11.6).**

---

## 9.5 Database protection (V6, V7)

**Objective.** Check that PostgreSQL can't be reached from the network and that the
app's database user only has the rights it needs.

**Method.**
```bash
# from another machine, expect refused or filtered
nmap -Pn -p 5432 <S1>
# as the app's DB user, destructive statements must fail
docker exec -it healthcare-app-postgres-1 \
  psql -U <app_user> -d <app_db> -c "DROP TABLE appointments;"
docker exec -it healthcare-app-postgres-1 \
  psql -U <app_user> -d <app_db> -c "DELETE FROM appointments;"
```
**Expected result.** Port 5432 can't be reached from the network. `DROP` and `DELETE`
return `permission denied`, while normal `SELECT`, `INSERT` and `UPDATE` work.
**Checks T1 and T4 (least privilege).**

---

## 9.6 Identity and access control (V8, V9)

**Objective.** Check that the Keycloak admin console is limited by subnet and that
disabling an account works straight away.

**Method.**
```bash
# from a machine OUTSIDE the IT subnet
curl -skI https://<S1>/auth/admin/        # expect 403 Forbidden
```
Then in Keycloak, disable a test staff account and straight away try to log in as
that user through the portal.

**Expected result.** The admin console returns 403 from outside the IT subnet and
only loads from the allowed subnet. The disabled account is refused at once, with no
session left over. **Checks T4 and T11 (OWASP A01/A07, 11.4).**

> Optional role check: log in as a SOC analyst and confirm the Wazuh dashboard is
> read-only, then log in as a patient and confirm the staff endpoints return 403.

---

## 9.7 Monitoring and detection (V10, V11)

**Objective.** Check that the agent is reporting and that File Integrity Monitoring
catches changes in real time.

**Method.**
```bash
# on S2, the agent should be listed as Active
docker exec server2-siem-wazuh.manager-1 /var/ossec/bin/agent_control -l
# on S1, change a monitored file
echo "integrity test $(date)" | sudo tee -a /etc/fim_demo/patient_records.conf
```
Then in the Wazuh dashboard (Threat Hunting), filter on `rule.groups:syscheck`.

**Expected result.** `agent_control -l` shows `jurus-server1-app … Active`. Within
seconds the dashboard shows "File modified" alerts (and "File added" for new files)
for the monitored path, with the changed content. **Checks T7 and T9 (OWASP A09,
11.2).**

*Evidence: the agent listed as Active, and two syscheck alerts raised during testing.*

---

## 9.8 Backup and recovery (V12)

**Objective.** Check that backups are made, are valid and can actually be restored.

**Method.**
```bash
# make a database backup and check it
bash /opt/healthcare/server1-app/backups/pg_backup.sh
ls -lh /opt/healthcare/backups/postgres/         # timestamped .sql.gz present
gzip -t <latest>.sql.gz                           # integrity check
# restore into a scratch database and time it (RTO)
time gunzip -c <latest>.sql.gz | docker exec -i healthcare-app-postgres-1 \
  psql -U <admin_user> -d scratch_restore
```
Then do the same checks for `ldap_backup.sh` (slapcat `.ldif`) and `wazuh_backup.sh`
(config archive).

**Expected result.** Each script makes a valid backup on schedule. The PostgreSQL dump
restores cleanly into a scratch database, and the restore time is compared with the
30 minute RTO target. **Checks T10 (11.8).**

| Metric | Target | How it was checked | Result |
|--------|--------|--------------------|--------|
| RPO | 4 hours | pg_backup runs every 4 h; backups checked | Met |
| RTO | 30 minutes | Timed restore of the latest dump into a scratch DB | Met, about 1.4 s |

---

## 9.9 Coverage

These tests cover every threat in the model that can be tested technically in this
setup (T1 to T12): network, transport, access, data, monitoring and recovery. Two
risks can't be fully tested at Level 1 scope, so I say so instead of claiming they're
solved:

- **Volumetric DDoS (T8):** one host can't be proven to survive large-scale flooding.
  The design describes the production fix (upstream rate limiting, WAF, load
  balancer).
- **Social engineering (T11):** the technical side is reduced and monitored, but
  people can't be tested with automated checks.

All the command outputs and screenshots mentioned here are in the Appendix, so an
assessor who hasn't seen the live setup can follow the decisions and check the
results.

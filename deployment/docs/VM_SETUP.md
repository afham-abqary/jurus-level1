# VM Deployment Runbook: Two Ubuntu Servers (local hypervisor, LAN access)

This walks through deploying the platform onto **two Ubuntu Server 24.04 VMs**
on a local hypervisor (VirtualBox recommended), matching the architecture
diagram: Server 1 (application) + Server 2 (Wazuh SIEM) on an isolated private
LAN, with the portal reachable over your LAN via self-signed TLS.

> **Recommended hypervisor:** VirtualBox (free, easy host-only/internal nets).
> VMware Workstation Player or Hyper-V also work; only the network-adapter UI
> differs. **Note:** Hyper-V and VirtualBox can clash with Docker Desktop's
> WSL2 backend, you can keep Docker Desktop, just don't run the heavy laptop
> stacks at the same time as the VMs.

---

## 0. Resource reality check (do this first)

| VM | vCPU | RAM | Disk |
|----|------|-----|------|
| Server 1 (app) | 2 | 4 GB | 40 GB |
| Server 2 (SIEM) | 2 | 6 GB | 50 GB |

Both must run **simultaneously** for the agent-to-SIEM monitoring link to work, so
you need ~10 GB RAM free for the VMs + headroom for Windows. On a 16 GB laptop:
close Docker Desktop and other apps while the VMs run. If RAM is tight, drop the
Wazuh indexer heap to 512 MB (`OPENSEARCH_JAVA_OPTS=-Xms512m -Xmx512m`) in
`server2-siem/docker-compose.yml`.

---

## 1. Network design (the private LAN)

Each VM gets **two network adapters**:

| Adapter | Type (VirtualBox) | Purpose | Server 1 | Server 2 |
|---------|-------------------|---------|----------|----------|
| 1 | **Bridged Adapter** | LAN + internet (apt, browsing the portal) | DHCP from router | DHCP from router |
| 2 | **Internal Network** name `wazuh-lan` | Private isolated LAN (Wazuh telemetry) | `10.10.99.1` | `10.10.99.2` |

This matches the IPs the host-setup scripts already expect (`SERVER2_IP=10.10.99.2`,
`LAN_SUBNET=10.10.99.0/24`). Adapter 2 has **no internet**: it's the isolated
inter-server link from the diagram.

In VirtualBox: VM > Settings > Network > Adapter 1 = Bridged, Adapter 2 =
Internal Network, name both VMs' Adapter 2 the same (`wazuh-lan`).

---

## 2. Install Ubuntu Server 24.04 (both VMs)

1. Download Ubuntu Server 24.04 LTS ISO.
2. Create each VM with the specs in §0, attach the ISO, install.
3. During install: create your admin user, **enable OpenSSH server**.
4. After first boot, set the static IP on Adapter 2 via netplan. Edit
   `/etc/netplan/50-cloud-init.yaml` (adapter names from `ip a`, e.g. `enp0s8`):

   **Server 1:**
   ```yaml
   network:
     version: 2
     ethernets:
       enp0s3: { dhcp4: true }          # bridged (LAN/internet)
       enp0s8:                          # internal wazuh-lan
         dhcp4: false
         addresses: [10.10.99.1/24]
   ```
   **Server 2:** same but `addresses: [10.10.99.2/24]`.

   Apply: `sudo netplan apply`. Verify: from Server 1, `ping 10.10.99.2`.

---

## 3. Get the deployment files onto each VM

From your laptop (PowerShell), copy the `deployment/` folder to each VM over its
bridged IP (find it with `ip a` on the VM):

```powershell
scp -r C:\Users\LAPTOP\project\JURUS\Level_1\deployment <user>@<server1-ip>:/tmp/
# and for server 2
scp -r C:\Users\LAPTOP\project\JURUS\Level_1\deployment <user>@<server2-ip>:/tmp/
```

On each VM, move into place:
```bash
sudo mkdir -p /opt/healthcare && sudo mv /tmp/deployment/* /opt/healthcare/ && sudo chown -R $USER /opt/healthcare
```

Install Docker Engine + Compose plugin on **both** VMs:
```bash
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker $USER && newgrp docker
```

---

## 4. Bring up Server 1 (application)

```bash
cd /opt/healthcare/server1-app

# 4.1 secrets
cp .env.example .env
nano .env                      # replace EVERY CHANGE_ME with strong values
chmod 600 .env

# 4.2 TLS certs (Nginx + the LDAP cert for LDAPS)
bash certs/gen-certs.sh healthcare.local
mkdir -p openldap/certs
# LDAP cert signed by the same CA (CN=openldap):
docker run --rm --entrypoint sh -v "$PWD/certs/out:/ca" -v "$PWD/openldap/certs:/out" alpine/openssl:3.3.2 -c '
  cp /ca/ca.crt /out/ca.crt
  openssl genrsa -out /out/ldap.key 2048
  openssl req -new -key /out/ldap.key -subj "/C=MY/O=NCHA/CN=openldap" -out /tmp/c.csr
  printf "subjectAltName=DNS:openldap\nextendedKeyUsage=serverAuth\n" > /tmp/x.cnf
  openssl x509 -req -in /tmp/c.csr -CA /ca/ca.crt -CAkey /ca/ca.key -CAcreateserial -out /out/ldap.crt -days 825 -sha256 -extfile /tmp/x.cnf'

# 4.3 set the LDAP staff password hash in openldap/bootstrap.ldif
#     generate one:  docker run --rm --entrypoint slappasswd osixia/openldap:1.5.0 -s 'YourStaffPw'
#     paste it into both userPassword lines in openldap/bootstrap.ldif

# 4.4 OS hardening (run as root, IN THIS ORDER; keep a second SSH session open)
sudo SERVER2_IP=10.10.99.2 bash host-setup/04-base-hardening.sh
sudo bash host-setup/01-ssh-hardening.sh        # SSH moves to port 2222, key-only
sudo SERVER2_IP=10.10.99.2 bash host-setup/02-ufw.sh
sudo bash host-setup/03-fail2ban.sh

# 4.5 launch the stack
docker compose up -d --build
docker compose ps

# 4.6 seed a demo patient + wire LDAP federation
docker cp keycloak/seed-demo-users.sh   $(docker compose ps -q keycloak):/tmp/seed.sh
docker compose exec keycloak bash /tmp/seed.sh
docker cp keycloak/setup-ldap-federation.sh $(docker compose ps -q keycloak):/tmp/ldap.sh
docker compose exec keycloak bash /tmp/ldap.sh

# 4.7 lock config files read-only at host level
sudo bash host-setup/06-config-readonly.sh

# 4.8 schedule backups
crontab host-setup/crontab.txt
```

Before SSH hardening cuts you over, make sure your **Ed25519 public key** is in
`~/.ssh/authorized_keys` on the VM, or you'll lock yourself out.

Access the portal from any device on your LAN: add `<server1-bridged-ip>
healthcare.local` to that device's hosts file, then browse
`https://healthcare.local` (accept the self-signed cert).

---

## 5. Bring up Server 2 (Wazuh SIEM)

```bash
cd /opt/healthcare/server2-siem

# 5.1 kernel setting the indexer needs (persist it)
echo 'vm.max_map_count=262144' | sudo tee /etc/sysctl.d/99-wazuh.conf
sudo sysctl -p /etc/sysctl.d/99-wazuh.conf

# 5.2 restore production dashboard port (this VM owns 443)
sed -i 's/"5601:5601".*/"443:5601"/' docker-compose.yml

# 5.3 generate Wazuh certs, then start
docker compose -f generate-indexer-certs.yml run --rm generator
docker compose up -d

# 5.4 host hardening
sudo bash host-setup/01-ssh-hardening.sh
sudo LAN_SUBNET=10.10.99.0/24 bash host-setup/02-ufw.sh

# 5.5 CHANGE THE DEFAULT WAZUH PASSWORDS (important!)
#     use Wazuh's password tool, then update the values in docker-compose.yml
docker compose exec wazuh.manager /var/ossec/bin/wazuh-passwords-tool -a

# 5.6 schedule the SIEM backup
crontab host-setup/crontab.txt
```

SOC dashboard: `https://10.10.99.2` (or the bridged IP): login `admin` with the
new password.

---

## 6. Connect the agent (the monitoring link from the diagram)

This is the piece that couldn't be done on the laptop. On **Server 1**:

```bash
cd /opt/healthcare/server1-app
sudo SERVER2_IP=10.10.99.2 bash host-setup/05-wazuh-agent.sh
```

Then enable **File Integrity Monitoring**: edit `/var/ossec/etc/ossec.conf`
inside the agent and confirm `<syscheck>` watches `/etc`, `/usr/bin`, and
`/opt/healthcare`. Restart: `sudo systemctl restart wazuh-agent`.

Verify on Server 2's dashboard under Agents: Server 1 should appear as **Active**,
and editing a file under `/etc` should raise an FIM alert.

---

## 7. End-to-end verification (demo checklist)

- [ ] `ping 10.10.99.2` from Server 1 (private LAN up)
- [ ] `https://healthcare.local` loads; login as patient + LDAP staff works
- [ ] `nmap <server1-ip>` shows only 80/443/2222 open
- [ ] Wazuh dashboard shows Server 1 agent **Active**
- [ ] Touch `/etc/test` on Server 1, FIM alert appears in Wazuh
- [ ] 5 bad SSH logins, Fail2ban bans (check `sudo fail2ban-client status sshd`)
- [ ] Run `pg_backup.sh`, then restore into a scratch DB, record the time (RTO)
- [ ] Run `wazuh_backup.sh`, archive produced

---

## 8. Things to remember
- Replace **every** `CHANGE_ME` and all default Wazuh passwords.
- Remove the **LOCAL DEMO ONLY** allow line from `nginx/conf.d/app.conf`
  (`allow 172.16.0.0/12;`) so the admin console is IT-subnet-only again.
- The `host-setup` scripts assume `/opt/healthcare/...` paths: adjust if you
  deployed elsewhere.
- Keep one SSH session open while applying SSH/UFW changes.

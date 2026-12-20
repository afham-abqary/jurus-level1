# Golden Base Image: build once, clone twice

Build a single hardened Ubuntu 24.04 VM with everything common to both servers,
then Full-Clone it into Server 1 (app) and Server 2 (SIEM). Role-specific steps
(static IP, UFW, app vs SIEM) happen AFTER cloning, see VM_SETUP.md.

---

## 1. Create the base VM (VirtualBox > New)
- Name: `jurus-base`
- Type: Linux / Ubuntu (64-bit)
- RAM: 4096 MB (bump Server 2's clone to 6144 later)
- CPU: 2
- Disk: 50 GB (VDI, dynamically allocated): use the larger size so both clones fit

## 2. Network adapters (Settings > Network)
- **Adapter 1**: Bridged Adapter, on your real Wi-Fi/Ethernet (LAN + internet)
- **Adapter 2**: Internal Network, named **`wazuh-lan`**
  (the static IP is set per-clone later)

## 3. Install Ubuntu Server 24.04 LTS
- Attach the 24.04 ISO (Settings > Storage), boot, install
- Create your admin user (remember the username)
- **Tick "Install OpenSSH server"**
- Reboot, log in at the console

## 4. First-boot basics
```bash
sudo apt update && sudo apt full-upgrade -y
sudo apt install -y curl git vim htop ca-certificates
sudo timedatectl set-timezone Asia/Kuala_Lumpur
```

## 5. Add your SSH key (DO THIS BEFORE hardening SSH)
On your **laptop** (PowerShell), if you don't have a key yet:
```powershell
ssh-keygen -t ed25519
```
Copy the public key to the base VM (use the base's bridged IP from `ip a`):
```powershell
type $env:USERPROFILE\.ssh\id_ed25519.pub | ssh <user>@<base-ip> "mkdir -p ~/.ssh && cat >> ~/.ssh/authorized_keys && chmod 600 ~/.ssh/authorized_keys"
```
Test: `ssh <user>@<base-ip>` should log in **without** a password prompt.

## 6. Install Docker Engine + Compose
```bash
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker $USER
newgrp docker
docker version    # confirm engine responds
```

## 7. Stage the deployment files (both clones inherit them)
Copy the tarball from your laptop:
```powershell
scp C:\Users\LAPTOP\project\JURUS\Level_1\deployment.tar.gz <user>@<base-ip>:/tmp/
```
On the base VM:
```bash
sudo mkdir -p /opt/healthcare
sudo tar xzf /tmp/deployment.tar.gz -C /tmp
sudo cp -r /tmp/deployment/* /opt/healthcare/
sudo chown -R $USER:$USER /opt/healthcare
ls /opt/healthcare        # server1-app  server2-siem  README.md  VM_SETUP.md ...
```

## 8. Base OS hardening (common to both)
```bash
cd /opt/healthcare/server1-app
sudo bash host-setup/04-base-hardening.sh     # unattended-upgrades, disable unused svcs (CIS 1.9)
```

## 9. SSH hardening (identical on both: safe now that your key works)
> Keep your current SSH session OPEN. Open a SECOND terminal to test before closing.
```bash
sudo bash host-setup/01-ssh-hardening.sh      # port 2222, Ed25519-only, no root
```
Test from the laptop in a new window:
```powershell
ssh -p 2222 <user>@<base-ip>
```
If that works, the base is hardened correctly.

## 10. Shut down: ready to clone
```bash
sudo shutdown now
```

---

## 11. Clone in VirtualBox (×2)
For each clone (right-click `jurus-base` > Clone):
- **Full Clone**
- **Generate new MAC addresses for all network adapters**
- Name them `jurus-server1-app` and `jurus-server2-siem`
- After cloning, raise **Server 2's RAM to 6144 MB** (Settings > System)

## 12. First boot of EACH clone: make identities unique (REQUIRED)
```bash
# unique machine-id
sudo rm -f /etc/machine-id /var/lib/dbus/machine-id
sudo systemd-machine-id-setup
sudo ln -sf /etc/machine-id /var/lib/dbus/machine-id

# unique SSH host keys
sudo rm -f /etc/ssh/ssh_host_*
sudo ssh-keygen -A
sudo systemctl restart ssh

# unique hostname
sudo hostnamectl set-hostname server1-app     # or server2-siem on the other
```
Then set the static private IP and continue with **VM_SETUP.md §2 onward**
(Server 1 = 10.10.99.1, Server 2 = 10.10.99.2).

---

## What is NOT on the base (do per-clone)
- Static IP / hostname (unique per server)
- UFW firewall (different rules per server)
- Fail2ban (Server 1)
- App stack bring-up + certs + .env + LDAP (Server 1)
- Wazuh SIEM stack + agent connection (Server 2 / Server 1)

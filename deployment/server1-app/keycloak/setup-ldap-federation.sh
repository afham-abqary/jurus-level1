#!/usr/bin/env bash
# link OpenLDAP to Keycloak over LDAPS, safe to re-run
# docker compose exec keycloak bash /tmp/ldap.sh
set -euo pipefail

KC=/opt/keycloak/bin/kcadm.sh
REALM=healthcare
LDAP_PW="${LDAP_ADMIN_PASSWORD:?LDAP_ADMIN_PASSWORD not set}"

$KC config credentials --server http://localhost:8080/auth \
  --realm master --user "$KEYCLOAK_ADMIN" --password "$KEYCLOAK_ADMIN_PASSWORD"

echo "[*] Dropping any existing openldap-staff provider..."
for id in $($KC get components -r "$REALM" -q name=openldap-staff --fields id --format csv 2>/dev/null | tr -d '"'); do
  [ -n "$id" ] && $KC delete "components/$id" -r "$REALM" || true
done

echo "[*] Creating LDAPS user federation provider..."
FED_ID=$($KC create components -r "$REALM" -i \
  -s name=openldap-staff \
  -s providerId=ldap \
  -s providerType=org.keycloak.storage.UserStorageProvider \
  -s 'config.enabled=["true"]' \
  -s 'config.priority=["1"]' \
  -s 'config.vendor=["other"]' \
  -s 'config.connectionUrl=["ldaps://openldap:636"]' \
  -s 'config.useTruststoreSpi=["always"]' \
  -s 'config.startTls=["false"]' \
  -s 'config.bindDn=["cn=admin,dc=healthcare,dc=local"]' \
  -s "config.bindCredential=[\"${LDAP_PW}\"]" \
  -s 'config.usersDn=["ou=people,dc=healthcare,dc=local"]' \
  -s 'config.usernameLDAPAttribute=["uid"]' \
  -s 'config.rdnLDAPAttribute=["uid"]' \
  -s 'config.uuidLDAPAttribute=["entryUUID"]' \
  -s 'config.userObjectClasses=["inetOrgPerson,posixAccount"]' \
  -s 'config.editMode=["READ_ONLY"]' \
  -s 'config.importEnabled=["true"]' \
  -s 'config.syncRegistrations=["false"]')
echo "    federation id = $FED_ID"

echo "[*] Adding role-ldap-mapper (LDAP groups -> realm roles)..."
# quote dotted keys or kcadm ignores them
$KC create components -r "$REALM" \
  -s name=staff-role-mapper \
  -s providerId=role-ldap-mapper \
  -s providerType=org.keycloak.storage.ldap.mappers.LDAPStorageMapper \
  -s "parentId=${FED_ID}" \
  -s 'config.mode=["READ_ONLY"]' \
  -s 'config."roles.dn"=["ou=groups,dc=healthcare,dc=local"]' \
  -s 'config."role.name.ldap.attribute"=["cn"]' \
  -s 'config."role.object.classes"=["groupOfNames"]' \
  -s 'config."membership.ldap.attribute"=["member"]' \
  -s 'config."membership.attribute.type"=["DN"]' \
  -s 'config."membership.user.ldap.attribute"=["uid"]' \
  -s 'config."use.realm.roles.mapping"=["true"]' \
  -s 'config."user.roles.retrieve.strategy"=["LOAD_ROLES_BY_MEMBER_ATTRIBUTE"]'

echo "[*] Kicking off a full sync from LDAP..."
$KC create "user-storage/${FED_ID}/sync?action=triggerFullSync" -r "$REALM" 2>/dev/null || \
  echo "    (sync endpoint returned non-zero; users import lazily on first login)"

echo "[+] LDAP federation configured. Staff log in with their LDAP uid (e.g. dr.lim / itadmin via uid it.admin)."

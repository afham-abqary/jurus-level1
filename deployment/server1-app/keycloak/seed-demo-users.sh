#!/usr/bin/env bash
# seed a demo patient, safe to re-run
# docker compose exec keycloak bash /seed/seed-demo-users.sh
set -uo pipefail

KC=/opt/keycloak/bin/kcadm.sh
$KC config credentials --server http://localhost:8080/auth \
  --realm master --user "$KEYCLOAK_ADMIN" --password "$KEYCLOAK_ADMIN_PASSWORD"

create_user() {
  local username="$1" pass="$2" role="$3" first="$4" last="$5"
  $KC create users -r healthcare \
    -s username="$username" -s enabled=true -s emailVerified=true \
    -s firstName="$first" -s lastName="$last" \
    -s email="${username}@healthcare.local" 2>/dev/null || true
  $KC set-password -r healthcare --username "$username" --new-password "$pass"
  if [ -n "$role" ]; then
    $KC add-roles -r healthcare --uusername "$username" --rolename "$role"
  fi
  echo "  [+] ${username} / ${pass}  (role: ${role:-patient})"
}

# staff come from LDAP, see setup-ldap-federation.sh
echo "Seeding demo PATIENT into realm 'healthcare':"
create_user "patient1"  "Patient#123" ""  "Aisha"  "Rahman"
echo "Done. (Staff are provided by LDAP federation, not seeded here.)"

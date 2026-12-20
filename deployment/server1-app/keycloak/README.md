# Keycloak: realm, users, and LDAP notes

## Realm
`realm-export.json` is imported on first Keycloak start (`--import-realm`).
It defines the `healthcare` realm: roles (`admin`, `clinical-staff`,
`patient`), the public `healthcare-frontend` client (Authorization Code +
PKCE, with an audience mapper for `healthcare-api`), the bearer-only
`healthcare-api` client, brute-force lockout, and refresh-token rotation.

## Demo users
After the stack is up, seed demo accounts:

```bash
docker cp keycloak/seed-demo-users.sh healthcare-app-keycloak-1:/tmp/seed.sh
docker compose exec keycloak bash /tmp/seed.sh
```

| Username | Password     | Role           |
|----------|--------------|----------------|
| patient1 | Patient#123  | patient        |
| drlim    | Staff#123    | clinical-staff |
| itadmin  | Admin#123    | admin          |

(Change these before any real/demo deployment.)

## OpenLDAP federation: currently DISABLED
The LDAP user-federation provider is shipped **disabled**
(`"enabled": ["false"]`) because it requires a trusted LDAPS certificate.
With it enabled but LDAPS untrusted, Keycloak returns HTTP 400
"Could not create user" for *all* users (it tries to enumerate the broken
provider).

To re-enable staff-from-LDAP:
1. Generate/trust the OpenLDAP LDAPS certificate and import it into a
   Java truststore mounted into the Keycloak container.
2. Set the real `bindCredential` (LDAP admin password) in the provider
   config and flip `enabled` back to `true`.
3. Restart Keycloak and run a user sync.

Until then, staff accounts live directly in Keycloak (as seeded above),
which keeps the full auth/RBAC flow working for the demo.

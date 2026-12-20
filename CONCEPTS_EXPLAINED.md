# Concepts Explained: From Scratch

A study guide for the security/auth features in this system, written for someone
who knows how to program but has never met these specific concepts. Each section
builds on the one before it, so read top to bottom the first time.

There are 5 background ideas you need first. Then everything else clicks.

---

# PART 0: The 5 foundations

## 0.1 What is HTTP (and why it needs help)

When your browser talks to a server, it sends a **request** ("GET me /appointments")
and gets a **response** back. This is HTTP. Two problems:

1. **It's plain text.** Anyone between you and the server (your ISP, café WiFi,
   a hacked router) can *read and change* it. Solved by **TLS** (0.2).
2. **It's stateless and anonymous.** Each request arrives with no built-in proof
   of *who* you are. Solved by **tokens / JWT** (0.4).

A **header** is a line of metadata attached to a request or response, like
`Content-Type: application/json`. Lots of security is done with headers.

## 0.2 What is TLS / HTTPS

**TLS** (Transport Layer Security) wraps HTTP in encryption. `HTTPS` = `HTTP + TLS`.
It does two things:

- **Encryption**: nobody in the middle can read the traffic.
- **Authentication**: you can prove the server *really is* who it claims to be.

That second part is done with a **certificate**.

## 0.3 What is a certificate and a CA

A **certificate** is a file that says "I am `healthcare.local`, and here is my
public key." But anyone can *claim* that. So a certificate is only trusted if it
is **signed** by a **Certificate Authority (CA)** that your computer already trusts.

Think of it like a passport:
- The **certificate** = the passport (claims who you are).
- The **CA** = the passport office (a trusted authority that stamps it).
- Your browser ships with a built-in list of trusted passport offices
  (Let's Encrypt, DigiCert, …). If a cert is signed by one of those, it's trusted.
  If not, you get the scary "Your connection is not private" warning.

**Trust chain:** Browser trusts CA, CA signed the server's cert, therefore
browser trusts the server. One trusted root vouches for many certs.

A **local CA** = a CA *you* create yourself for a private system (because no
public CA will sign a private name like `healthcare.local`). You then install
*your* CA cert (`ca.crt`) into the things that need to trust your servers.

## 0.4 What is a JWT (the login token)

After you log in, the server needs a way to remember "this is patient Aisha" on
every future request, without asking for your password each time. It hands you a
**token**. This system uses a **JWT** (JSON Web Token).

A JWT is just text in 3 parts separated by dots: `header.payload.signature`

- **payload**: JSON facts ("claims") about you: your user id (`sub`), your roles,
  who issued it (`iss`), who it's for (`aud`), when it expires (`exp`).
- **signature**: a cryptographic stamp proving the token was really created by the
  login server and **hasn't been edited**. If you change a single character of the
  payload, the signature no longer matches and the token is rejected.

Crucial point: the payload is **readable by anyone** (it's just base64, not
encrypted). The security comes from the **signature**, not from hiding the content.
So you never put secrets in a JWT, you put *claims* that are *signed*.

**Who's who in this system:**
- **Keycloak** = the login server (the "Identity Provider" / IdP). It checks
  passwords and issues JWTs.
- **OpenLDAP** = a directory/database of staff accounts that Keycloak reads from.
- **FastAPI (the backend)** = the "Resource Server." It doesn't do login; it just
  *validates* the JWT on each request and decides what you're allowed to do.

## 0.5 What is a reverse proxy

**Nginx** sits in front of everything. All traffic from the outside world hits
Nginx first; Nginx then forwards ("proxies") it to the right internal service
(frontend, backend, or Keycloak). Because it's the single front door, it's the
perfect place to do TLS, security headers, rate limiting, and access control.
"Reverse" just means it proxies *on behalf of the servers*, not the clients.

---

# PART 1: LDAP, SSO & Keycloak

## CA-validated LDAPS

**Plain LDAP** is the protocol Keycloak uses to read staff accounts out of
OpenLDAP. By default it's unencrypted. **LDAPS** = LDAP over TLS (encrypted),
just like HTTPS is HTTP over TLS.

"CA-validated" is the important half. Encryption alone hides the traffic, but it
doesn't prove *who you're talking to*. When Keycloak connects to OpenLDAP, it also
checks: "is OpenLDAP's certificate signed by a CA I trust?" You signed OpenLDAP's
cert with your **local CA** and loaded that CA into Keycloak's **truststore**
(`KC_TRUSTSTORE_PATHS`). So Keycloak both encrypts the link *and* verifies the
identity of the directory.

**Why it matters:** Keycloak sends the LDAP admin password over this connection to
log in and read users. Without validation, an attacker could impersonate OpenLDAP
("man-in-the-middle"), receive that admin password, and own your whole directory.
Encryption without authentication is a half-measure; CA validation closes it.

> Analogy: encryption is talking in a sealed tunnel; validation is checking the
> person at the other end is actually your colleague and not an impostor in the tunnel.

## Silent SSO

**SSO (Single Sign-On)** = log in once, and you're recognised everywhere in the
app without logging in again.

The "silent" part is *how the app keeps checking you're still logged in*. The
naive way is to redirect your entire browser to Keycloak periodically, the page
visibly reloads/flashes. Instead, the app loads a tiny **hidden iframe** (an
invisible mini-page) pointing at Keycloak's `silent-check-sso.html`. Keycloak
answers "yep, still logged in" silently in the background. No flash, no reload.

**The security tie-in (important):** an iframe is one page embedded inside another.
Attackers abuse iframes for **clickjacking** (invisibly framing your site over a
fake one to trick clicks). The defence is the `X-Frame-Options` / CSP
`frame-ancestors` headers. But your *own* silent-SSO iframe is legitimate, and
it's **same-origin** (same site). That's exactly why you set
`X-Frame-Options: SAMEORIGIN` (allow my own site to frame itself) instead of
`DENY` (allow nobody). Cross-site framing is still blocked, so you keep
clickjacking protection *and* working SSO.

## Hostname-correct redirect

Login flows involve redirects: app to Keycloak (to log in), then back to app. Keycloak
has to write those redirect URLs, and it needs to know its own public address to
write them correctly.

Internally Keycloak listens on port **8443**. But the public reaches it on port
**443** through Nginx. If you tell Keycloak only a bare hostname, it assumes its
internal port and builds redirect links like `https://host:8443/...`, which the
outside world **cannot reach**, so the login/admin console hangs and times out.

The fix: set `KC_HOSTNAME` to the **full public URL including scheme and path**
(`https://<host>/auth`). Now Keycloak builds public-correct redirects on 443.

**Why it's subtle:** this is a classic "works on my machine, breaks behind a proxy"
bug. The app *looks* configured, but redirects point at an unreachable port. (This
was one of the real bugs I hit: "configured ≠ working.")

---

# PART 2: Validating the JWT (the API's core security)

Every request to the backend carries a JWT. The backend runs several independent
checks. Think of them as a series of gates, a token must pass **all** of them.

## Issuer-pinned validation

A JWT has an `iss` ("issuer") claim and is signed with the issuer's private key.
To verify the signature you need the issuer's **public keys**, published at a URL
called **JWKS** (JSON Web Key Set).

"Issuer-pinned" means you **hardcode which issuer you trust** (`OIDC_ISSUER`) and
fetch keys only from *that* issuer's JWKS. A token from any other login server
can't be verified against the pinned keys, so it's rejected outright.

**Why:** it nails down *who is allowed to mint tokens for my API*, only my
Keycloak realm, nobody else's.

> Detail from the code: the JWKS keys are fetched once and **cached for 1 hour**,
> so you don't hit Keycloak on every single request. After an hour they refresh.

## Audience check (`aud`)

The `aud` ("audience") claim says **which service this token was made for**. The
API requires `aud` to contain `healthcare-api`.

**Why:** In one Keycloak you might have many apps. A token minted for App B should
**not** work on this API. The audience check enforces "this token was intended for
*me*", preventing a valid-but-wrong token from being reused against you.

## …with azp fallback

Real-world wrinkle: **Keycloak doesn't always fill in `aud`.** So if `aud` is
missing or doesn't match, you fall back to checking `azp` ("authorized party"),
the claim that says *which client the token was issued to*. You accept it only if
`azp` is in the allow-list (`healthcare-frontend`, `healthcare-api`).

**Why it's still secure:** both checks prove the same thing: "this token belongs
to one of *my own* clients." You're not weakening anything; you're handling
Keycloak's default behaviour. The phrasing for a panel:
> "I accept a token if its audience is my API **or** its authorized party is one of
> my whitelisted clients. Either way it's one of mine. And signature + expiry are
> never relaxed."

## Signature + expiry always enforced

These two are **non-negotiable** and never skipped:

- **Signature**: recompute the cryptographic stamp using the issuer's public key
  (RS256 = RSA signature with SHA-256). If it matches, the token is genuine and
  **untampered**. If someone edited the payload (e.g. added `admin` to their roles),
  the signature breaks and the token is rejected.
- **Expiry (`exp`)**: tokens are short-lived on purpose. An expired token is
  rejected so a stolen/old token can't be replayed forever.

**Why call it out:** you handle `aud` manually (above), but you deliberately do
**not** relax sig/exp. Those are the bedrock, without them the whole token scheme
is worthless.

> RS256 detail worth knowing: it's **asymmetric**. Keycloak signs with a *private*
> key that only it has; the API verifies with the matching *public* key from JWKS.
> The API can check tokens but could never forge one. That separation is the point.

## Role-based access control (RBAC)

Authentication ("who are you?") is not the same as authorization ("what may you
do?"). RBAC ties permissions to **roles**: `patient`, `clinical-staff`, `admin`.

In the code, `require_role("clinical-staff", "admin")` guards the staff
endpoints: the request must carry a token with at least one of those roles, or it's
refused. A logged-in *patient* is fully authenticated but still **forbidden** from
the staff schedule.

**Slogan for the panel:** "Authenticated ≠ authorized." RBAC is what stops a normal
user reaching admin features.

## Realm-role extraction

This is just *where the roles live inside the token and how you read them out*.
Keycloak puts realm-wide roles at `realm_access.roles` in the JWT payload, an
array like `["patient"]` or `["clinical-staff","admin"]`. "Extraction" = the code
reads that array so it can check it for RBAC.

**The full chain is worth memorising** (panels love this):
> LDAP group -> Keycloak realm role (via the group-to-role mapper) ->
> `realm_access.roles` claim in the JWT -> the API's `require_role` check.

So a staff member's permission originates from their **LDAP group membership** and
flows all the way to an API decision, without the backend ever touching LDAP
directly.

## Clear auth failures: 401 vs 403

Two different failures, two different HTTP status codes, on purpose:

- **401 Unauthorized** = "I don't know who you are." Returned for a missing/invalid
  token, a broken signature, or a wrong audience. *Fix: present valid credentials.*
- **403 Forbidden** = "I know who you are, but you're not allowed." Returned when
  the token is perfectly valid but lacks the required role. *Fix: you need a
  different role; better credentials won't help.*

**Why it matters:** correct HTTP semantics, easier debugging, and it doesn't
mislead the client. (Note: 401's wording is historically "Unauthorized" but it
actually means *unauthenticated*, a famous naming quirk worth knowing.)

---

# PART 3: Input validation

## Pydantic schemas

**Pydantic** is a Python library that defines the exact *shape* of acceptable input
and validates incoming JSON against it **before the handler runs**. The
`AppointmentCreate` and `AssistanceCreate` classes declare types and limits (clinic
2–120 chars, assistance details 2–2000 chars).

If a request doesn't fit (wrong type, missing field, too long), it's rejected with
a 422 automatically, and the business logic never sees the bad data.

**Why it matters:** it's the **first line of defence at the door.** Most attacks
start with malformed or oversized input; validating shape early kills a whole class
of bugs (injection, overflow, type confusion) before they can do anything.

## Request body size cap

`client_max_body_size 5m` in Nginx rejects any request whose body is larger than
5 MB, *before it even reaches the app*.

**Why:** a cheap **Denial-of-Service** defence. Without it, an attacker could POST a
multi-gigabyte body to exhaust your memory or disk and crash the service. Capping
at the proxy stops it at the front door for almost no cost.

## Past-date guard

`POST /appointments` rejects a `scheduled_at` that is in the past (HTTP 422).

**Why:** this is **business-logic validation**, not format validation. The date is a
perfectly valid date, it just doesn't make *sense* (you can't book yesterday). It
shows you validate *meaning*, not only structure. Small, but it's the kind of detail
that separates careful engineering from "it compiles."

---

# PART 4: Frontend

## `poweredByHeader` disabled

By default, Next.js adds a response header `X-Powered-By: Next.js`. You turned it
off. (Nginx does the same with `server_tokens off`, hiding its version.)

**Why:** **don't volunteer information to attackers.** Knowing your exact framework
and version lets them look up known exploits for it. Removing the header is
*reducing your information leakage*, a small hardening step, not a primary defence.
Say it that way so you don't oversell it.

## Origin-derived auth URL

The frontend computes Keycloak's address at runtime from
`window.location.origin + "/auth"` instead of hardcoding it.

**Why:** **portability.** The same built app works no matter what hostname it's
served on, because it asks the browser "what origin am I on?" and derives the auth
URL from that. You don't have to rebuild the app for a different hostname, and you
never bake `healthcare.local` into the bundle.

## Thin fetch wrapper

Instead of scattering raw `fetch()` calls all over the codebase, every backend call
goes through **one small function**, `api()`.

**Why:** a **single choke point.** Three things are written once inside it and apply
to *every* call automatically: token refresh, the Bearer header, and error handling.
You can never forget to attach auth on some endpoint, and if the logic changes you
change it in one place. This is the DRY principle applied to security.

## Automatic token refresh

Before each call, `kc.updateToken(30)` refreshes the JWT if it's within 30 seconds
of expiring.

**Why:** there's a tension, short token lifetimes are *safer* (a stolen token dies
quickly) but *annoying* (users get logged out mid-task). Auto-refresh resolves it:
tokens stay short-lived, but the app quietly swaps in a fresh one before the old one
dies, so the user never notices. Security *and* UX.

## Bearer header injection

The wrapper automatically adds the header `Authorization: Bearer <token>` to each
request.

**Why:** "Bearer" is the standard scheme for sending a token, it literally means
"whoever bears (holds) this token is granted access." This header is *how* the JWT
travels from the browser to the API (where Part 2's validation kicks in).
"Injection" here just means the wrapper inserts it for you on every call.

## Structured error surfacing

When the API returns a non-success status, the wrapper throws a JavaScript `Error`
that carries the **status code and response body** (and treats a 204 "No Content" as
`null`).

**Why:** predictable, informative failures. Instead of the UI silently breaking or
guessing what went wrong, every caller gets a consistent error object it can show or
log. Good error design is part of a robust system, not an afterthought.

---

# PART 5: Proxy headers (the "header format for every connection")

When Nginx forwards a request to the backend, the backend would normally only see
*"this came from Nginx"*, it loses all knowledge of the real user. So Nginx adds
these headers on every proxied request:

| Header | Meaning |
|---|---|
| `Host` | the original hostname the user typed |
| `X-Real-IP` | the user's real IP address |
| `X-Forwarded-For` | the chain of IPs the request passed through |
| `X-Forwarded-Proto` | the original protocol (`https`) |

**Why each matters:**

- **`X-Forwarded-Proto: https`**: the backend (and Keycloak) need to know the
  *original* request was HTTPS, so they build `https://` redirect links rather than
  `http://`. Without it you get insecure or broken redirects.
- **`X-Real-IP` / `X-Forwarded-For`**: logging, Fail2ban bans, and Nginx
  rate-limiting must act on the **real attacker's IP**, not Nginx's internal IP
  (otherwise every request looks like it comes from the same place and you could ban
  yourself).
- **`Host`**: lets the backend know which site name was requested.

**The classic follow-up question:** *"Can't a client just spoof `X-Forwarded-For`?"*
> "From outside, yes, a client can send a fake one. That's safe here because Nginx
> is the **single ingress** and *sets these headers itself*, overwriting anything the
> client sent. The backend only trusts them because they come from the proxy, not
> from the open internet."

---

# Quick recall sheet (last glance before you walk in)

- **CA** = trusted signer of certificates; **local CA** = one you run yourself for a
  private system. Validation proves *identity*, encryption only hides *content*;
  you need both (HTTPS and LDAPS).
- **JWT** = signed login token; payload is readable, **signature** is the security.
- **Issuer / Audience / azp** = *who made it / who it's for / which client got it.*
- **Signature + expiry** = never skipped. RS256 = signed with a private key, verified
  with the public key, the API can check but can't forge.
- **RBAC** = permission by role; "authenticated ≠ authorized." Roles flow
  **LDAP group -> realm role -> JWT claim -> API check.**
- **401** = who are you / **403** = not allowed.
- **Pydantic** = validate input shape at the door; **body cap** = anti-DoS;
  **past-date guard** = validate *meaning*.
- **Disable version headers** = don't advertise your stack.
- **Thin wrapper** = one place for refresh + Bearer header + errors.
- **Proxy headers** = preserve the real client (IP, protocol, host) behind Nginx;
  trusted only because Nginx is the sole front door and sets them itself.
</content>

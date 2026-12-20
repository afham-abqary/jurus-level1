# checks Keycloak JWTs and roles
import os
import time
import httpx
from jose import jwt, JWTError
from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials

OIDC_ISSUER = os.environ["OIDC_ISSUER"]
OIDC_AUDIENCE = os.environ.get("OIDC_AUDIENCE", "healthcare-api")
# accepted azp values when aud is missing
ALLOWED_AZP = {"healthcare-frontend", "healthcare-api"}

_bearer = HTTPBearer(auto_error=True)
_jwks_cache: dict = {"keys": None, "exp": 0}


def _get_jwks() -> dict:
    if _jwks_cache["keys"] and _jwks_cache["exp"] > time.time():
        return _jwks_cache["keys"]
    url = f"{OIDC_ISSUER}/protocol/openid-connect/certs"
    resp = httpx.get(url, timeout=5.0)
    resp.raise_for_status()
    _jwks_cache["keys"] = resp.json()
    _jwks_cache["exp"] = time.time() + 3600  # 1 h cache
    return _jwks_cache["keys"]


def verify_token(cred: HTTPAuthorizationCredentials = Depends(_bearer)) -> dict:
    token = cred.credentials
    try:
        # Keycloak doesn't always set aud, so check azp too
        claims = jwt.decode(
            token,
            _get_jwks(),
            algorithms=["RS256"],
            options={"verify_aud": False},
        )
    except JWTError as e:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, f"Invalid token: {e}")

    aud = claims.get("aud", [])
    aud = [aud] if isinstance(aud, str) else aud
    if OIDC_AUDIENCE not in aud and claims.get("azp") not in ALLOWED_AZP:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Token not intended for this API")
    return claims


def require_role(*roles: str):
    """Require at least one of the given realm roles."""
    def _checker(claims: dict = Depends(verify_token)) -> dict:
        token_roles = claims.get("realm_access", {}).get("roles", [])
        if not any(r in token_roles for r in roles):
            raise HTTPException(status.HTTP_403_FORBIDDEN, "Insufficient role")
        return claims
    return _checker

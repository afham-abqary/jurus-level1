import Keycloak from "keycloak-js";

// Keycloak URL from the current origin, no hardcoded host
let kc: Keycloak | null = null;

export function getKeycloak(): Keycloak {
  if (!kc) {
    kc = new Keycloak({
      url: `${window.location.origin}/auth`,
      realm: "healthcare",
      clientId: "healthcare-frontend",
    });
  }
  return kc;
}

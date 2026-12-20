"use client";

import { createContext, useContext, useEffect, useState, ReactNode } from "react";
import type Keycloak from "keycloak-js";
import { getKeycloak } from "../lib/keycloak";

type AuthState = {
  ready: boolean;
  authenticated: boolean;
  username: string;
  roles: string[];
  hasRole: (r: string) => boolean;
  login: () => void;
  logout: () => void;
};

const AuthContext = createContext<AuthState | null>(null);

// StrictMode runs init twice in dev
let initStarted = false;

export function Providers({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [authenticated, setAuthenticated] = useState(false);
  const [username, setUsername] = useState("");
  const [roles, setRoles] = useState<string[]>([]);

  useEffect(() => {
    const kc = getKeycloak();
    if (initStarted) return;
    initStarted = true;

    // don't hang if init stalls
    const failsafe = setTimeout(() => setReady(true), 8000);

    kc.init({
      onLoad: "check-sso",
      pkceMethod: "S256",
      silentCheckSsoRedirectUri: `${window.location.origin}/silent-check-sso.html`,
    })
      .then((auth) => {
        setAuthenticated(auth);
        if (auth) {
          setUsername(kc.tokenParsed?.preferred_username ?? "");
          setRoles(kc.tokenParsed?.realm_access?.roles ?? []);
        }
      })
      .catch(() => {})
      .finally(() => { clearTimeout(failsafe); setReady(true); });

    // refresh the token before it expires
    const id = setInterval(() => {
      kc.updateToken(60).catch(() => {});
    }, 30000);
    return () => clearInterval(id);
  }, []);

  const value: AuthState = {
    ready,
    authenticated,
    username,
    roles,
    hasRole: (r) => roles.includes(r),
    login: () => getKeycloak().login(),
    logout: () => getKeycloak().logout({ redirectUri: window.location.origin }),
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within Providers");
  return ctx;
}

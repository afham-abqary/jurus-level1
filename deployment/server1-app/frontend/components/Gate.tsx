"use client";

import { ReactNode } from "react";
import { useAuth } from "../app/providers";

// sign-in prompt when logged out, optional role check
export function Gate({ children, role }: { children: ReactNode; role?: string }) {
  const { ready, authenticated, hasRole, login } = useAuth();

  if (!ready) return <p className="empty">Loading…</p>;

  if (!authenticated) {
    return (
      <div className="card center">
        <h3>Sign in required</h3>
        <p className="muted">Please sign in to access this page.</p>
        <button className="btn" onClick={login}>Sign in</button>
      </div>
    );
  }

  if (role && !hasRole(role) && !hasRole("admin")) {
    return (
      <div className="card center">
        <h3>Access denied</h3>
        <p className="muted">This area is restricted to clinic staff.</p>
      </div>
    );
  }

  return <>{children}</>;
}

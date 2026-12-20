"use client";

import { useAuth } from "../app/providers";

export function Nav() {
  const { ready, authenticated, username, roles, hasRole, login, logout } = useAuth();
  const isStaff = hasRole("clinical-staff") || hasRole("admin");

  return (
    <>
      <div className="topbar">
        <div className="topbar-inner">
          <span>Careline 1-800-CARE</span>
          <span>Clinics open Mon–Fri, 8am–5pm</span>
          <span>National Community Healthcare Agency</span>
        </div>
      </div>

      <header className="nav">
        <div className="nav-inner">
          <a className="brand" href="/">
            <span className="logo">✚</span>
            <span>HealthConnect<small>Community Healthcare</small></span>
          </a>

          <nav className="nav-links">
            <a href="/">Home</a>
            <a href="/notices">Health Notices</a>
            {authenticated && <a href="/appointments">Appointments</a>}
            {authenticated && <a href="/assistance">Assistance</a>}
            {authenticated && isStaff && <a href="/staff">Staff Triage</a>}
          </nav>

          <div className="nav-user">
            {!ready ? (
              <span className="muted">…</span>
            ) : authenticated ? (
              <>
                <a className="who" href="/auth/realms/healthcare/account" title="Edit profile & change password">
                  {username}
                  {roles.includes("admin") && <span className="badge role">admin</span>}
                  {roles.includes("clinical-staff") && <span className="badge role">staff</span>}
                </a>
                <button className="btn secondary sm" onClick={logout}>Sign out</button>
              </>
            ) : (
              <button className="btn sm" onClick={login}>Sign in / Register</button>
            )}
          </div>
        </div>
      </header>
    </>
  );
}

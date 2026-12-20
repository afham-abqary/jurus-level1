"use client";

import { useAuth } from "./providers";

const SERVICES = [
  { title: "Book Appointments", desc: "Schedule visits at any community clinic in just a few clicks.", href: "/appointments", auth: true },
  { title: "Reminders & Status", desc: "Track upcoming visits and get reminders so you never miss one.", href: "/appointments", auth: true },
  { title: "Health Notices", desc: "Stay informed with the latest public health notices and clinic updates.", href: "/notices", auth: false },
  { title: "Medical Assistance", desc: "Request transport, medication or home-care support and track it.", href: "/assistance", auth: true },
];

const STEPS = [
  { title: "Create an account", desc: "Register securely with the national identity service in under a minute." },
  { title: "Book or request", desc: "Choose a clinic and time, or submit a medical assistance request." },
  { title: "Stay updated", desc: "Track status, receive reminders and read the latest health notices." },
];

export default function Home() {
  const { ready, authenticated, username, login } = useAuth();

  return (
    <div className="stack">
      {/* HERO */}
      <section className="hero">
        <span className="eyebrow">National Community Healthcare Agency</span>
        <h1>Your health, connected and cared for.</h1>
        <p>
          Book appointments, read health notices and request medical assistance —
          all in one secure portal for public healthcare clinics nationwide.
        </p>
        <div className="hero-actions">
          {ready && !authenticated && (
            <>
              <button className="btn lg" onClick={login}>Sign in / Register</button>
              <a className="btn ghost lg" href="/notices">View Health Notices</a>
            </>
          )}
          {ready && authenticated && (
            <>
              <a className="btn lg" href="/appointments">Book an Appointment</a>
              <a className="btn ghost lg" href="/notices">Health Notices</a>
            </>
          )}
        </div>
        {ready && authenticated && (
          <p style={{ margin: "1.2rem 0 0", opacity: 0.9 }}>Welcome back, <strong>{username}</strong>.</p>
        )}
      </section>

      {/* SERVICES */}
      <section className="section">
        <div className="section-head">
          <h2>Everything you need in one place</h2>
          <p>Public services are open to all. Personal services require a secure sign-in.</p>
        </div>
        <div className="grid cols-4">
          {SERVICES.map((s) => {
            const needsLogin = s.auth && !authenticated;
            return (
              <a key={s.title} className="card feature-card card-link"
                 href={needsLogin ? "#" : s.href}
                 onClick={(e) => { if (needsLogin) { e.preventDefault(); login(); } }}>
                <h3>{s.title}</h3>
                <p className="meta">{s.desc}</p>
                <span className="more">
                  {s.auth ? (authenticated ? "Open →" : "Sign in to use") : "Open →"}
                </span>
              </a>
            );
          })}
        </div>
      </section>

      {/* STATS */}
      <section className="section">
        <div className="grid cols-4">
          <div className="card stat"><div className="num">120+</div><div className="label">Community clinics</div></div>
          <div className="card stat"><div className="num">24/7</div><div className="label">Online booking</div></div>
          <div className="card stat"><div className="num">PDPA</div><div className="label">Data protected</div></div>
          <div className="card stat"><div className="num">100%</div><div className="label">Secure access</div></div>
        </div>
      </section>

      {/* HOW IT WORKS */}
      <section className="section">
        <div className="section-head">
          <h2>How it works</h2>
          <p>Get started in three simple steps.</p>
        </div>
        <div className="grid cols-3">
          {STEPS.map((s) => (
            <div key={s.title} className="card step">
              <h3>{s.title}</h3>
              <p className="meta">{s.desc}</p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

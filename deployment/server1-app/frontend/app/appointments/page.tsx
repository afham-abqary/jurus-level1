"use client";

import { useEffect, useState } from "react";
import { api } from "../../lib/api";
import { Gate } from "../../components/Gate";

type Appointment = {
  id: number;
  clinic: string;
  scheduled_at: string;
  status: string;
};

const CLINICS = [
  "Central Community Clinic",
  "Northgate Health Centre",
  "Riverside Family Clinic",
  "Eastside Polyclinic",
];

function AppointmentsInner() {
  const [items, setItems] = useState<Appointment[]>([]);
  const [clinic, setClinic] = useState(CLINICS[0]);
  const [when, setWhen] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  async function load() {
    try {
      setItems(await api<Appointment[]>("/appointments"));
    } catch (e) {
      setError(String(e));
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => { load(); }, []);

  async function book(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    try {
      await api("/appointments", {
        method: "POST",
        body: JSON.stringify({ clinic, scheduled_at: new Date(when).toISOString() }),
      });
      setWhen("");
      await load();
    } catch (e) {
      setError(String(e));
    }
  }

  async function cancel(id: number) {
    setError("");
    try {
      await api(`/appointments/${id}/cancel`, { method: "POST" });
      await load();
    } catch (e) {
      setError(String(e));
    }
  }

  return (
    <div className="stack">
      <div>
        <h1 className="page-title">My Appointments</h1>
        <p className="page-sub">Book a new appointment or manage existing ones.</p>
      </div>

      {error && <div className="alert error">{error}</div>}

      <div className="grid cols-2">
        <div className="card">
          <h3>Book an appointment</h3>
          <form onSubmit={book}>
            <div className="field">
              <label>Clinic</label>
              <select value={clinic} onChange={(e) => setClinic(e.target.value)}>
                {CLINICS.map((c) => <option key={c}>{c}</option>)}
              </select>
            </div>
            <div className="field">
              <label>Date &amp; time</label>
              <input type="datetime-local" value={when}
                     onChange={(e) => setWhen(e.target.value)} required />
            </div>
            <button className="btn" type="submit" disabled={!when}>Book appointment</button>
          </form>
        </div>

        <div className="card">
          <h3>Upcoming &amp; past</h3>
          {loading ? (
            <p className="muted">Loading…</p>
          ) : items.length === 0 ? (
            <p className="empty">No appointments yet.</p>
          ) : (
            <div className="list">
              {items.map((a) => (
                <div className="row" key={a.id}>
                  <div className="row-main">
                    <span className="row-title">{a.clinic}</span>
                    <span className="muted">{new Date(a.scheduled_at).toLocaleString()}</span>
                  </div>
                  <div style={{ display: "flex", gap: "0.6rem", alignItems: "center" }}>
                    <span className={`badge ${a.status}`}>{a.status}</span>
                    {a.status === "booked" && (
                      <button className="btn danger" onClick={() => cancel(a.id)}>Cancel</button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export default function AppointmentsPage() {
  return <Gate><AppointmentsInner /></Gate>;
}

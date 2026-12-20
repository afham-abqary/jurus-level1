"use client";

import { useEffect, useState } from "react";
import { api } from "../../lib/api";
import { Gate } from "../../components/Gate";

type Assistance = {
  id: number;
  category: string;
  details: string;
  status: string;
  created_at: string;
};

type StaffAppointment = {
  id: number;
  clinic: string;
  scheduled_at: string;
  status: string;
  patient_name: string;
};

function StaffInner() {
  const [items, setItems] = useState<Assistance[]>([]);
  const [appts, setAppts] = useState<StaffAppointment[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  async function load() {
    try {
      const [a, p] = await Promise.all([
        api<Assistance[]>("/staff/assistance"),
        api<StaffAppointment[]>("/staff/appointments"),
      ]);
      setItems(a);
      setAppts(p);
    } catch (e) {
      setError(String(e));
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => { load(); }, []);

  async function resolve(id: number) {
    setError("");
    try {
      await api(`/staff/assistance/${id}/resolve`, { method: "POST" });
      await load();
    } catch (e) {
      setError(String(e));
    }
  }

  const open = items.filter((i) => i.status === "open");

  return (
    <div className="stack">
      <div>
        <h1 className="page-title">Staff Triage</h1>
        <p className="page-sub">Review and resolve medical assistance requests across all patients.</p>
      </div>

      {error && <div className="alert error">{error}</div>}

      <div className="grid cols-4">
        <div className="card stat"><div className="num">{appts.length}</div><div className="label">Appointments</div></div>
        <div className="card stat"><div className="num">{items.length}</div><div className="label">Total requests</div></div>
        <div className="card stat"><div className="num">{open.length}</div><div className="label">Open requests</div></div>
        <div className="card stat"><div className="num">{items.length - open.length}</div><div className="label">Resolved</div></div>
      </div>

      <div className="card">
        <h3>Appointment schedule</h3>
        {loading ? (
          <p className="muted">Loading…</p>
        ) : appts.length === 0 ? (
          <p className="empty">No appointments booked yet.</p>
        ) : (
          <div className="list">
            {appts.map((a) => (
              <div className="row" key={a.id}>
                <div className="row-main">
                  <span className="row-title">{a.clinic}</span>
                  <span className="muted">{a.patient_name} · {new Date(a.scheduled_at).toLocaleString()}</span>
                </div>
                <span className={`badge ${a.status}`}>{a.status}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="card">
        <h3>Assistance requests</h3>
        {loading ? (
          <p className="muted">Loading…</p>
        ) : items.length === 0 ? (
          <p className="empty">No requests.</p>
        ) : (
          <div className="list">
            {items.map((r) => (
              <div className="row" key={r.id}>
                <div className="row-main">
                  <span className="row-title">{r.category}</span>
                  <span className="muted">{r.details}</span>
                  <span className="meta">{new Date(r.created_at).toLocaleString()}</span>
                </div>
                <div style={{ display: "flex", gap: "0.6rem", alignItems: "center" }}>
                  <span className={`badge ${r.status}`}>{r.status}</span>
                  {r.status === "open" && (
                    <button className="btn secondary" onClick={() => resolve(r.id)}>Mark resolved</button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

export default function StaffPage() {
  return <Gate role="clinical-staff"><StaffInner /></Gate>;
}

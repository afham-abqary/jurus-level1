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

const CATEGORIES = ["Transport", "Medication", "Home Care", "Financial", "Other"];

function AssistanceInner() {
  const [items, setItems] = useState<Assistance[]>([]);
  const [category, setCategory] = useState(CATEGORIES[0]);
  const [details, setDetails] = useState("");
  const [error, setError] = useState("");
  const [ok, setOk] = useState("");
  const [loading, setLoading] = useState(true);

  async function load() {
    try {
      setItems(await api<Assistance[]>("/assistance"));
    } catch (e) {
      setError(String(e));
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => { load(); }, []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(""); setOk("");
    try {
      await api("/assistance", {
        method: "POST",
        body: JSON.stringify({ category, details }),
      });
      setDetails("");
      setOk("Request submitted. Our staff will review it shortly.");
      await load();
    } catch (e) {
      setError(String(e));
    }
  }

  return (
    <div className="stack">
      <div>
        <h1 className="page-title">Medical Assistance</h1>
        <p className="page-sub">Submit a request and track its progress.</p>
      </div>

      {error && <div className="alert error">{error}</div>}
      {ok && <div className="alert success">{ok}</div>}

      <div className="grid cols-2">
        <div className="card">
          <h3>New request</h3>
          <form onSubmit={submit}>
            <div className="field">
              <label>Category</label>
              <select value={category} onChange={(e) => setCategory(e.target.value)}>
                {CATEGORIES.map((c) => <option key={c}>{c}</option>)}
              </select>
            </div>
            <div className="field">
              <label>Details</label>
              <textarea value={details} onChange={(e) => setDetails(e.target.value)}
                        placeholder="Describe what you need help with…" required />
            </div>
            <button className="btn" type="submit" disabled={details.length < 2}>Submit request</button>
          </form>
        </div>

        <div className="card">
          <h3>My requests</h3>
          {loading ? (
            <p className="muted">Loading…</p>
          ) : items.length === 0 ? (
            <p className="empty">No requests submitted.</p>
          ) : (
            <div className="list">
              {items.map((r) => (
                <div className="row" key={r.id}>
                  <div className="row-main">
                    <span className="row-title">{r.category}</span>
                    <span className="muted">{r.details}</span>
                  </div>
                  <span className={`badge ${r.status}`}>{r.status}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export default function AssistancePage() {
  return <Gate><AssistanceInner /></Gate>;
}

"use client";

import { useEffect, useState } from "react";

type Notice = { id: number; title: string; body: string; published_at: string };

// public page, no login needed
export default function NoticesPage() {
  const [items, setItems] = useState<Notice[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch("/api/notices")
      .then((r) => { if (!r.ok) throw new Error(`${r.status}`); return r.json(); })
      .then(setItems)
      .catch((e) => setError(String(e)))
      .finally(() => setLoading(false));
  }, []);

  return (
    <div className="stack">
      <div className="page-head">
        <h1 className="page-title">Health Notices</h1>
        <p className="page-sub">
          Public health notices and clinic updates — available to everyone, no sign-in needed.
        </p>
      </div>

      {error && <div className="alert error">Couldn’t load notices: {error}</div>}

      {loading ? (
        <p className="muted">Loading…</p>
      ) : items.length === 0 ? (
        <p className="empty">No notices published yet.</p>
      ) : (
        <div className="grid cols-2">
          {items.map((n) => (
            <article className="card" key={n.id}>
              <span className="badge open" style={{ marginBottom: "0.6rem", display: "inline-block" }}>
                Notice
              </span>
              <h3>{n.title}</h3>
              <p>{n.body}</p>
              <p className="meta">Published {new Date(n.published_at).toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric" })}</p>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}

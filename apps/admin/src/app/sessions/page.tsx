"use client";

import { useQuery } from "@tanstack/react-query";
import { apiClient } from "../../lib/api-client";

interface Session {
  id: string;
  macAddress: string;
  expiresAt: string;
  simulated: boolean;
  guestUser: { mobile: string };
  location: { name: string };
}

export default function SessionsPage() {
  const sessions = useQuery({
    queryKey: ["active-sessions"],
    queryFn: async () => (await apiClient.get<Session[]>("/sessions")).data,
  });

  async function revoke(id: string) {
    await apiClient.post(`/sessions/${id}/revoke`);
    await sessions.refetch();
  }

  async function reconcile() {
    await apiClient.post("/sessions/reconcile");
    await sessions.refetch();
  }

  return (
    <main className="operations-content">
      <header className="operations-header">
        <div>
          <p className="eyebrow">Network operations</p>
          <h1>Live sessions</h1>
        </div>
        <div className="header-actions">
          <button className="button button-secondary" onClick={() => void reconcile()}>
            Reconcile expirations
          </button>
          <a className="button" href="/dashboard">
            Back to overview
          </a>
        </div>
      </header>
      <section className="activity-panel">
        <div className="panel-heading">
          <div>
            <p className="eyebrow">Access control</p>
            <h2>Simulated session ledger</h2>
          </div>
          <span className="status-badge status-simulated">Simulation only</span>
        </div>
        <p className="panel-description">
          Reconciliation expires elapsed access grants in the persisted simulated
          ledger.
        </p>
        <table>
          <thead>
            <tr>
              <th>Guest</th>
              <th>Location</th>
              <th>MAC</th>
              <th>Expires</th>
              <th>Access</th>
            </tr>
          </thead>
          <tbody>
            {sessions.data?.map((session) => (
              <tr key={session.id}>
                <td>{session.guestUser.mobile}</td>
                <td>{session.location.name}</td>
                <td>{session.macAddress}</td>
                <td>{new Date(session.expiresAt).toLocaleString()}</td>
                <td>
                  <button className="button" onClick={() => void revoke(session.id)}>
                    Revoke
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!sessions.isLoading && sessions.data?.length === 0 && (
          <p className="empty-state">No active sessions require intervention.</p>
        )}
        {sessions.isLoading && <p>Loading active sessions…</p>}
        {sessions.isError && <p className="form-error">Unable to load sessions.</p>}
      </section>
    </main>
  );
}

"use client";

import { useQuery } from "@tanstack/react-query";
import { apiClient } from "../../lib/api-client";

interface AuditEvent {
  id: string;
  action: string;
  module: string;
  entityType: string;
  createdAt: string;
  actor?: { displayName: string; email: string };
}

export default function AuditPage() {
  const audit = useQuery({
    queryKey: ["audit-logs"],
    queryFn: async () => (await apiClient.get<AuditEvent[]>("/audit-logs")).data,
  });
  return (
    <main className="operations-content">
      <header className="operations-header">
        <div>
          <p className="eyebrow">Compliance</p>
          <h1>Audit trail</h1>
        </div>
        <a className="button" href="/dashboard">
          Back to overview
        </a>
      </header>
      <section className="activity-panel">
        <table>
          <thead>
            <tr>
              <th>Action</th>
              <th>Module</th>
              <th>Entity</th>
              <th>Actor</th>
              <th>When</th>
            </tr>
          </thead>
          <tbody>
            {audit.data?.map((event) => (
              <tr key={event.id}>
                <td>{event.action}</td>
                <td>{event.module}</td>
                <td>{event.entityType}</td>
                <td>{event.actor?.displayName ?? "System"}</td>
                <td>{new Date(event.createdAt).toLocaleString()}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {audit.isLoading && <p>Loading audit events…</p>}
        {audit.isError && <p>Unable to load audit events.</p>}
      </section>
    </main>
  );
}

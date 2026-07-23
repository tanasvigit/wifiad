"use client";

import { useQuery } from "@tanstack/react-query";
import { apiClient } from "../../lib/api-client";

interface Router {
  id: string;
  name: string;
  type: string;
  status: "ACTIVE" | "INACTIVE" | "ERROR";
  lastCheckedAt: string | null;
  location: { id: string; name: string; isActive: boolean };
}

export default function RoutersPage() {
  const routers = useQuery({
    queryKey: ["routers"],
    queryFn: async () => (await apiClient.get<Router[]>("/routers")).data,
  });

  async function checkHealth(id: string) {
    await apiClient.post(`/routers/${id}/health-check`);
    await routers.refetch();
  }

  return (
    <main className="operations-content">
      <header className="operations-header">
        <div>
          <p className="eyebrow">Network operations</p>
          <h1>Router fleet</h1>
        </div>
        <a className="button" href="/dashboard">
          Back to overview
        </a>
      </header>
      <section className="activity-panel">
        <div className="panel-heading">
          <div>
            <p className="eyebrow">Simulated fleet</p>
            <h2>Operational health</h2>
          </div>
          <span className="status-badge status-simulated">Simulation only</span>
        </div>
        <p className="panel-description">
          Health checks persist simulated state and never contact a physical router.
        </p>
        <table>
          <thead>
            <tr>
              <th>Router</th>
              <th>Location</th>
              <th>Type</th>
              <th>Health</th>
              <th>Last checked</th>
              <th>Operation</th>
            </tr>
          </thead>
          <tbody>
            {routers.data?.map((router) => (
              <tr key={router.id}>
                <td>{router.name}</td>
                <td>{router.location.name}</td>
                <td>{router.type.replaceAll("_", " ")}</td>
                <td>
                  <span
                    className={`status-badge status-${router.status.toLowerCase()}`}
                  >
                    {router.status.toLowerCase()}
                  </span>
                </td>
                <td>
                  {router.lastCheckedAt
                    ? new Date(router.lastCheckedAt).toLocaleString()
                    : "Not checked"}
                </td>
                <td>
                  <button
                    className="button"
                    onClick={() => void checkHealth(router.id)}
                  >
                    Run health check
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!routers.isLoading && routers.data?.length === 0 && (
          <p className="empty-state">
            No routers are configured for this organization.
          </p>
        )}
        {routers.isLoading && <p>Loading router fleet…</p>}
        {routers.isError && (
          <p className="form-error">Unable to load router operations.</p>
        )}
      </section>
    </main>
  );
}

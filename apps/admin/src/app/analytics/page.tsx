"use client";

import { useQuery } from "@tanstack/react-query";
import { AdminShell } from "../../components/admin-shell";
import { apiClient } from "../../lib/api-client";

interface Analytics {
  views: number;
  completions: number;
  clicks: number;
  guests: number;
  completionRate: number;
  clickRate: number;
  averageWatchSeconds: number;
  topCreatives: Array<{
    advertisementId: string;
    name: string;
    mediaType: string;
    plays: number;
    completions: number;
    clicks: number;
  }>;
}

export default function AnalyticsPage() {
  const analytics = useQuery({
    queryKey: ["advertisement-analytics"],
    queryFn: async () =>
      (await apiClient.get<Analytics>("/analytics/advertisements")).data,
  });
  const data = analytics.data;

  if (analytics.isError) {
    return (
      <main className="shell">
        Your session has expired. <a href="/login">Sign in</a>
      </main>
    );
  }

  return (
    <AdminShell active="/analytics">
      <section className="operations-content">
        <header className="operations-header">
          <div>
            <p className="eyebrow">Advertisement analytics</p>
            <h2>Plays, completions, and clicks</h2>
          </div>
          <a className="button" href="/ads">
            Manage advertisements
          </a>
        </header>
        {analytics.isLoading && <p>Loading analytics…</p>}
        {data && (
          <>
            <div className="metrics">
              <article>
                <span>Ad plays</span>
                <strong>{data.views}</strong>
                <small>Total impressions</small>
              </article>
              <article>
                <span>Completed plays</span>
                <strong>{data.completions}</strong>
                <small>{data.completionRate}% completion rate</small>
              </article>
              <article>
                <span>Ad clicks</span>
                <strong>{data.clicks}</strong>
                <small>{data.clickRate}% click rate · {data.guests} guests</small>
              </article>
            </div>
            <section className="activity-panel">
              <div>
                <p className="eyebrow">Per advertisement</p>
                <h3>Top performing creatives</h3>
              </div>
              <table>
                <thead>
                  <tr>
                    <th>Advertisement</th>
                    <th>Plays</th>
                    <th>Completed</th>
                    <th>Clicks</th>
                  </tr>
                </thead>
                <tbody>
                  {data.topCreatives.map((creative) => (
                    <tr key={creative.advertisementId}>
                      <td>
                        <strong>{creative.name}</strong>
                        <br />
                        <small>{creative.mediaType}</small>
                      </td>
                      <td>{creative.plays}</td>
                      <td>{creative.completions}</td>
                      <td>{creative.clicks}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {data.topCreatives.length === 0 && (
                <p>No advertisement plays recorded yet.</p>
              )}
            </section>
          </>
        )}
      </section>
    </AdminShell>
  );
}

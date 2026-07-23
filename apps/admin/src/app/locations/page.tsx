"use client";

import { useQuery } from "@tanstack/react-query";
import { FormEvent, useState } from "react";
import { apiClient } from "../../lib/api-client";

interface Location {
  id: string;
  code: string;
  name: string;
  timezone: string;
  isActive: boolean;
  _count: { routers: number; memberships: number };
}

export default function LocationsPage() {
  const locations = useQuery({
    queryKey: ["locations"],
    queryFn: async () => (await apiClient.get<Location[]>("/locations")).data,
  });
  const [error, setError] = useState<string>();

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(undefined);
    const form = new FormData(event.currentTarget);
    try {
      await apiClient.post("/locations", {
        code: form.get("code"),
        name: form.get("name"),
        timezone: form.get("timezone") || undefined,
      });
      event.currentTarget.reset();
      await locations.refetch();
    } catch {
      setError("Unable to create this location. Check the code is unique.");
    }
  }

  async function archive(id: string) {
    if (!window.confirm("Archive this location?")) return;
    await apiClient.delete(`/locations/${id}`);
    await locations.refetch();
  }

  return (
    <main className="operations-content">
      <header className="operations-header">
        <div>
          <p className="eyebrow">Organization management</p>
          <h1>Locations</h1>
        </div>
        <a className="button" href="/dashboard">
          Back to overview
        </a>
      </header>
      <div className="management-grid">
        <section className="activity-panel">
          <h3>Add location</h3>
          <form className="management-form" onSubmit={create}>
            <label>
              Location code
              <input name="code" required maxLength={100} placeholder="downtown" />
            </label>
            <label>
              Name
              <input
                name="name"
                required
                maxLength={200}
                placeholder="Downtown Store"
              />
            </label>
            <label>
              Timezone
              <input name="timezone" maxLength={100} placeholder="Asia/Kolkata" />
            </label>
            <button className="button" type="submit">
              Create location
            </button>
          </form>
          {error && <p className="form-error">{error}</p>}
        </section>
        <section className="activity-panel">
          <h3>Configured locations</h3>
          <table>
            <thead>
              <tr>
                <th>Name</th>
                <th>Timezone</th>
                <th>Resources</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {locations.data?.map((location) => (
                <tr key={location.id}>
                  <td>
                    <strong>{location.name}</strong>
                    <br />
                    <small>{location.code}</small>
                  </td>
                  <td>{location.timezone}</td>
                  <td>
                    {location._count.routers} routers · {location._count.memberships}{" "}
                    staff
                  </td>
                  <td>
                    <button
                      className="button button-danger"
                      onClick={() => void archive(location.id)}
                    >
                      Archive
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {locations.isLoading && <p>Loading locations…</p>}
          {locations.isError && <p>Unable to load locations.</p>}
        </section>
      </div>
    </main>
  );
}

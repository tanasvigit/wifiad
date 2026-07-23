"use client";

import { useQuery } from "@tanstack/react-query";
import { AdminShell } from "../../components/admin-shell";
import { apiClient } from "../../lib/api-client";

interface Guest {
  id: string;
  mobile: string;
  name: string | null;
  email: string | null;
  isBlocked: boolean;
  updatedAt: string;
  _count: { devices: number; sessions: number; playbacks: number };
}

export default function GuestsPage() {
  const guests = useQuery({
    queryKey: ["guests"],
    queryFn: async () => (await apiClient.get<Guest[]>("/guests")).data,
  });

  async function setBlocked(guest: Guest) {
    await apiClient.patch(`/guests/${guest.id}/block`, {
      isBlocked: !guest.isBlocked,
    });
    await guests.refetch();
  }

  return (
    <AdminShell active="/guests">
      <section className="operations-content">
        <header className="operations-header">
          <div>
            <p className="eyebrow">Guest user management</p>
            <h2>Registered portal visitors</h2>
          </div>
        </header>
        <section className="activity-panel">
          <table>
            <thead>
              <tr>
                <th>Guest</th>
                <th>Contact</th>
                <th>Devices</th>
                <th>Ad plays</th>
                <th>Status</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {guests.data?.map((guest) => (
                <tr key={guest.id}>
                  <td>{guest.name || "Guest visitor"}</td>
                  <td>
                    {guest.mobile}
                    {guest.email ? (
                      <>
                        <br />
                        <small>{guest.email}</small>
                      </>
                    ) : null}
                  </td>
                  <td>{guest._count.devices}</td>
                  <td>{guest._count.playbacks}</td>
                  <td>{guest.isBlocked ? "Blocked" : "Active"}</td>
                  <td>
                    <button
                      className="button button-danger"
                      onClick={() => void setBlocked(guest)}
                    >
                      {guest.isBlocked ? "Unblock" : "Block"}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {guests.isLoading && <p>Loading guest users…</p>}
          {guests.isError && <p>Unable to load guest users.</p>}
          {guests.data?.length === 0 && <p>No guests have connected yet.</p>}
        </section>
      </section>
    </AdminShell>
  );
}

"use client";

import { useQuery } from "@tanstack/react-query";
import { FormEvent, useState } from "react";
import { apiClient } from "../../lib/api-client";

interface Role {
  id: string;
  name: string;
}
interface Location {
  id: string;
  name: string;
}
interface Membership {
  id: string;
  scope: "ORGANIZATION" | "LOCATION";
  adminUser: { email: string; displayName: string; isActive: boolean };
  role: { name: string };
  location?: { name: string };
}

export default function StaffPage() {
  const staff = useQuery({
    queryKey: ["staff"],
    queryFn: async () => (await apiClient.get<Membership[]>("/staff")).data,
  });
  const roles = useQuery({
    queryKey: ["staff-roles"],
    queryFn: async () => (await apiClient.get<Role[]>("/staff/roles")).data,
  });
  const locations = useQuery({
    queryKey: ["staff-locations"],
    queryFn: async () => (await apiClient.get<Location[]>("/locations")).data,
  });
  const [error, setError] = useState<string>();

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(undefined);
    const form = new FormData(event.currentTarget);
    const scope = String(form.get("scope"));
    try {
      await apiClient.post("/staff", {
        email: form.get("email"),
        displayName: form.get("displayName"),
        roleId: form.get("roleId"),
        scope,
        locationId: scope === "LOCATION" ? form.get("locationId") : undefined,
      });
      event.currentTarget.reset();
      await staff.refetch();
    } catch {
      setError("Unable to add staff. Check the selected role and location.");
    }
  }

  async function remove(id: string) {
    if (!window.confirm("Remove this staff membership?")) return;
    await apiClient.delete(`/staff/${id}`);
    await staff.refetch();
  }

  return (
    <main className="operations-content">
      <header className="operations-header">
        <div>
          <p className="eyebrow">Access management</p>
          <h1>Staff</h1>
        </div>
        <a className="button" href="/dashboard">
          Back to overview
        </a>
      </header>
      <div className="management-grid">
        <section className="activity-panel">
          <h3>Add staff member</h3>
          <form className="management-form" onSubmit={create}>
            <label>
              Name
              <input name="displayName" required maxLength={200} />
            </label>
            <label>
              Email
              <input name="email" type="email" required maxLength={320} />
            </label>
            <label>
              Role
              <select name="roleId" required defaultValue="">
                <option value="" disabled>
                  Select role
                </option>
                {roles.data?.map((role) => (
                  <option key={role.id} value={role.id}>
                    {role.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Scope
              <select name="scope" defaultValue="ORGANIZATION">
                <option value="ORGANIZATION">Organization</option>
                <option value="LOCATION">Location</option>
              </select>
            </label>
            <label>
              Location (for location scope)
              <select name="locationId" defaultValue="">
                <option value="">Select location</option>
                {locations.data?.map((location) => (
                  <option key={location.id} value={location.id}>
                    {location.name}
                  </option>
                ))}
              </select>
            </label>
            <button className="button" type="submit">
              Add staff
            </button>
          </form>
          {error && <p className="form-error">{error}</p>}
        </section>
        <section className="activity-panel">
          <h3>Organization staff</h3>
          <table>
            <thead>
              <tr>
                <th>Staff member</th>
                <th>Role</th>
                <th>Scope</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {staff.data?.map((membership) => (
                <tr key={membership.id}>
                  <td>
                    <strong>{membership.adminUser.displayName}</strong>
                    <br />
                    <small>{membership.adminUser.email}</small>
                  </td>
                  <td>{membership.role.name}</td>
                  <td>
                    {membership.scope === "LOCATION"
                      ? membership.location?.name
                      : "Organization"}
                  </td>
                  <td>
                    <button
                      className="button button-danger"
                      onClick={() => void remove(membership.id)}
                    >
                      Remove
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {staff.isLoading && <p>Loading staff…</p>}
          {staff.isError && <p>Unable to load staff.</p>}
        </section>
      </div>
    </main>
  );
}

"use client";

import { useQuery } from "@tanstack/react-query";
import { FormEvent, useEffect, useState } from "react";
import { apiClient } from "../../lib/api-client";

interface Organization {
  id: string;
  name: string;
  slug: string;
  isActive: boolean;
}

export default function OrganizationPage() {
  const organization = useQuery({
    queryKey: ["organization"],
    queryFn: async () =>
      (await apiClient.get<Organization>("/organizations/current")).data,
  });
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string>();
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");

  useEffect(() => {
    if (organization.data) {
      setName(organization.data.name);
      setSlug(organization.data.slug);
    }
  }, [organization.data]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(undefined);
    setSaved(false);
    try {
      await apiClient.patch("/organizations/current", { name, slug });
      setSaved(true);
      await organization.refetch();
    } catch {
      setError("Unable to save organization details. The slug may already be in use.");
    }
  }

  return (
    <main className="operations-content">
      <header className="operations-header">
        <div>
          <p className="eyebrow">Tenant administration</p>
          <h1>Organization</h1>
        </div>
        <a className="button" href="/dashboard">
          Back to overview
        </a>
      </header>
      <section className="activity-panel narrow-panel">
        <h3>Organization details</h3>
        <p className="panel-description">
          These settings apply only to your current tenant.
        </p>
        <form className="management-form" onSubmit={save}>
          <label>
            Organization name
            <input
              value={name}
              onChange={(event) => setName(event.target.value)}
              required
              maxLength={200}
            />
          </label>
          <label>
            URL slug
            <input
              value={slug}
              onChange={(event) => setSlug(event.target.value)}
              required
              maxLength={100}
            />
          </label>
          <button className="button" type="submit">
            Save changes
          </button>
        </form>
        {saved && <p className="form-success">Organization details saved.</p>}
        {error && <p className="form-error">{error}</p>}
        {organization.isLoading && <p>Loading organization details…</p>}
        {organization.isError && <p>Unable to load organization details.</p>}
      </section>
    </main>
  );
}

"use client";

import { useState } from "react";
import { apiClient, setAccessToken } from "../../lib/api-client";

export default function LoginPage() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string>();
  const [pending, setPending] = useState(false);

  async function login() {
    setPending(true);
    setError(undefined);
    try {
      const response = await apiClient.post<{ accessToken?: string }>(
        "/auth/admin/login",
        { email, password },
      );
      if (!response.data.accessToken) {
        setError("Unable to start an administrator session.");
        return;
      }
      setAccessToken(response.data.accessToken);
      window.location.assign("/analytics");
    } catch {
      setError("The email or password is incorrect.");
    } finally {
      setPending(false);
    }
  }

  return (
    <main className="shell">
      <form
        className="card"
        onSubmit={(event) => {
          event.preventDefault();
          void login();
        }}
      >
        <div className="brand-row">
          <div className="brand-mark" aria-hidden="true">
            <span />
            <span />
            <span />
            <span />
          </div>
          <div className="brand-copy">
            <strong>CONNECT WIFI</strong>

          </div>
        </div>
        <p className="eyebrow">Secure administration</p>
        <h1>Sign in</h1>
        <label>
          Administrator email
          <input
            type="email"
            autoComplete="username"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            placeholder="admin@wifi-ad.local"
            required
          />
        </label>
        <label>
          Password
          <input
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            required
          />
        </label>
        {error && <p role="alert">{error}</p>}
        <button className="button" disabled={pending}>
          {pending ? "Signing in…" : "Sign in"}
        </button>
      </form>
    </main>
  );
}

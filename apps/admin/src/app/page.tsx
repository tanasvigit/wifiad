export default function AdminHomePage() {
  return (
    <main className="shell">
      <section className="card">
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
        <p className="eyebrow">Administration</p>
        <h1>WiFi Advertisement Platform</h1>
        <p style={{ color: "#c8c8c8" }}>
          Sign in to manage guest users, advertisements, and campaign analytics.
        </p>
        <a className="button" href="/login">
          Sign in
        </a>
      </section>
    </main>
  );
}

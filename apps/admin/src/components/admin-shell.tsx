"use client";

import Link from "next/link";
import type { ReactNode } from "react";

const links = [
  { href: "/analytics", label: "Analytics" },
  { href: "/guests", label: "Guest users" },
  { href: "/ads", label: "Advertisement management" },
] as const;

export function AdminShell({
  active,
  children,
}: {
  active: (typeof links)[number]["href"];
  children: ReactNode;
}) {
  return (
    <main className="operations-shell">
      <aside className="operations-nav">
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
        <h1>WiFi Ad Control</h1>
        <nav aria-label="Administration">
          {links.map((link) => (
            <Link
              key={link.href}
              className={link.href === active ? "active" : undefined}
              href={link.href}
            >
              {link.label}
            </Link>
          ))}
        </nav>
      </aside>
      {children}
    </main>
  );
}

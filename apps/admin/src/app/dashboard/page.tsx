"use client";

import { useEffect } from "react";

export default function DashboardPage() {
  useEffect(() => {
    window.location.replace("/analytics");
  }, []);
  return <main className="shell">Opening analytics…</main>;
}

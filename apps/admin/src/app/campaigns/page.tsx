"use client";

import { useEffect } from "react";

export default function CampaignsRedirectPage() {
  useEffect(() => {
    window.location.replace("/ads");
  }, []);
  return <main className="shell">Opening advertisement management…</main>;
}

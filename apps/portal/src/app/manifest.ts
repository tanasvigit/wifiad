import type { MetadataRoute } from "next";

/**
 * Served at /portal/manifest.webmanifest (basePath applied by Next).
 * Icon paths are site-root relative without repeating /portal — Next/basePath
 * and the browser resolve them under the portal scope.
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "CONNECT Wi-Fi",
    short_name: "CONNECT",
    description: "Guest Wi-Fi portal with renewal reminders",
    id: "/portal/",
    start_url: "/portal/",
    scope: "/portal/",
    display: "standalone",
    background_color: "#0b1f33",
    theme_color: "#0b1f33",
    icons: [
      {
        src: "/portal/icons/icon-192.png",
        sizes: "192x192",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/portal/icons/icon-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "any",
      },
    ],
  };
}

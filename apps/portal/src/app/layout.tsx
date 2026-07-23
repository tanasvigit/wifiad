import type { Metadata } from "next";
import { Providers } from "./providers";
import "./globals.css";

export const metadata: Metadata = {
  title: "Connect to WiFi",
  description: "Secure WiFi access portal.",
  robots: { index: false, follow: false },
  // Explicit /portal paths: Next metadata icon URLs are not always basePath-prefixed.
  manifest: "/portal/manifest.webmanifest",
  icons: {
    icon: [
      { url: "/portal/favicon.ico", sizes: "any" },
      { url: "/portal/icons/favicon-32.png", sizes: "32x32", type: "image/png" },
      { url: "/portal/icons/icon-192.png", sizes: "192x192", type: "image/png" },
    ],
    apple: [{ url: "/portal/icons/apple-touch-icon.png", sizes: "180x180" }],
    shortcut: ["/portal/favicon.ico"],
  },
  appleWebApp: {
    capable: true,
    title: "CONNECT Wi-Fi",
    statusBarStyle: "default",
  },
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}

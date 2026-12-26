import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // Put <title> and meta tags in <head> for every visitor. By default Next.js
  // streams them into <body>, which is invalid HTML for simple crawlers.
  htmlLimitedBots: /.*/,
  experimental: {
    // Keep visited pages in the browser for 30 min, so going back is instant.
    // Server Actions and router.refresh() clear this, and PendingReviewBanner
    // refreshes when data changed elsewhere (Gmail import, another device).
    staleTimes: { dynamic: 30 * 60 },
    serverActions: {
      bodySizeLimit: "10mb", // allow larger uploads (receipts)
    },
  },
  images: {
    remotePatterns: [
      { protocol: "https", hostname: "lh3.googleusercontent.com" },
      { protocol: "https", hostname: "platform-lookaside.fbsbx.com" },
    ],
  },
  serverExternalPackages: ["mongoose", "web-push"],
  async headers() {
    return [
      {
        // Always revalidate the service worker so updates roll out promptly.
        source: "/sw.js",
        headers: [
          { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
          { key: "Service-Worker-Allowed", value: "/" },
          { key: "Content-Type", value: "application/javascript; charset=utf-8" },
        ],
      },
    ];
  },
};

export default nextConfig;

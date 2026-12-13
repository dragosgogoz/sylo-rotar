import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The round Next.js badge is hidden while the app is shown: it sat on top of the control room's legend.
  devIndicators: false,
  // Phones reach the dev app through a temporary Cloudflare tunnel.
  allowedDevOrigins: ["*.trycloudflare.com"],
  // Cache Components is left off on purpose: with it on, a GET address that
  // reads the live state is worked out once at build time and never changes.
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;

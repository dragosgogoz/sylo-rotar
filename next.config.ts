import type { NextConfig } from "next";

const nextConfig: NextConfig = {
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

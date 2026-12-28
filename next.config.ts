import type { NextConfig } from "next";
import { checkSettings } from "./src/lib/settings";

checkSettings(process.env);

// The Content-Security-Policy differs per page: see src/proxy.ts.
const securityHeaders = [
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
];

const nextConfig: NextConfig = {
  // Every app page is per-user and request-time, so the app uses plain dynamic rendering.
  async headers() {
    return [{ source: "/(.*)", headers: securityHeaders }];
  },
  // Job imports (up to 2.5 MB) and resumes (1 MB). Each action checks its own limit.
  experimental: { serverActions: { bodySizeLimit: "3mb" } },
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

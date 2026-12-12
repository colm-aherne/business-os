import type { NextConfig } from "next";
import { withSentryConfig } from "@sentry/nextjs/config";

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  poweredByHeader: false,
  // Spawns the local Claude Code process and resolves its own files at runtime, so it must not be bundled.
  serverExternalPackages: ["@anthropic-ai/claude-agent-sdk"],
  // The outreach API serves the Apps Script control file (Outreach → Automations → Download).
  outputFileTracingIncludes: {
    "/api/outreach/[...path]": ["./apps-script/Automations.gs"],
  },
  turbopack: {
    // Pin the workspace root so a lockfile in a parent folder isn't picked up.
    root: __dirname,
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  // Website leads and Inbox leads became one Inbox page.
  async redirects() {
    return [
      { source: "/website-leads", destination: "/inbox", permanent: false },
      { source: "/inbox-leads", destination: "/inbox", permanent: false },
    ];
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
        ],
      },
    ];
  },
};

// Uploads source maps so Sentry shows readable stack traces; skipped when SENTRY_AUTH_TOKEN isn't set.
export default withSentryConfig(nextConfig, {
  org: process.env.SENTRY_ORG,
  project: process.env.SENTRY_PROJECT,
  authToken: process.env.SENTRY_AUTH_TOKEN,
  silent: !process.env.CI,
  sourcemaps: { disable: !process.env.SENTRY_AUTH_TOKEN },
  telemetry: false,
});

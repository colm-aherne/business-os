import type { NextConfig } from "next";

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

export default nextConfig;

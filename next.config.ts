import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  typescript: {
    ignoreBuildErrors: true,
  },
  eslint: {
    ignoreDuringBuilds: true,
  },
  // Pat 2026-05-14: Hot Lists → Sales Team Profiles rebrand.
  // Old URLs kept as 308 permanent redirects so any closer-shared
  // bookmarks / Slack links keep working.
  async redirects() {
    return [
      { source: '/sales/hotlists', destination: '/sales/team', permanent: true },
      { source: '/sales/hotlists/:closer', destination: '/sales/team/:closer', permanent: true },
    ];
  },
};

export default nextConfig;

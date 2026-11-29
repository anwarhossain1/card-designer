import type { NextConfig } from "next";

/**
 * Where /api requests go when the API is served from the same origin.
 *
 * Set on the server (see scripts/deploy.sh): the browser calls /api on the
 * web app's own address and Next forwards it to the API over loopback. One
 * origin means no CORS, and session cookies are first-party without any
 * cross-site settings. Unset in development, where the browser talks to
 * NEXT_PUBLIC_API_URL (localhost:4000) directly.
 *
 * Read at build time: rewrites are compiled into the build output.
 */
const apiProxyTarget = process.env.API_PROXY_TARGET;

const nextConfig: NextConfig = {
  async rewrites() {
    if (!apiProxyTarget) return [];
    return [
      {
        source: "/api/:path*",
        destination: `${apiProxyTarget.replace(/\/$/, "")}/api/:path*`,
      },
    ];
  },
};

export default nextConfig;

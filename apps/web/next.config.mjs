import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));

/** @type {import("next").NextConfig} */
const nextConfig = {
  poweredByHeader: false,
  // Standalone output traces only the files the server actually loads,
  // so the Docker runtime image carries neither the webpack cache nor
  // devDependencies. The tracing root is the workspace root so the
  // standalone tree mirrors the monorepo layout (apps/web/server.js).
  output: "standalone",
  outputFileTracingRoot: join(here, "..", ".."),
  // Monthly report PDF fonts, read from disk at send time.
  outputFileTracingIncludes: { "/**": ["./src/server/fonts/**/*"] },
  compress: true,
  transpilePackages: ["@pulse/ui"],
  experimental: { cpus: 1 },
  async headers() {
    return [
      {
        source: "/status/:path*",
        headers: [
          { key: "X-Robots-Tag", value: "noindex" },
          { key: "Referrer-Policy", value: "no-referrer" },
          { key: "Cache-Control", value: "private, no-cache, no-store, max-age=0, must-revalidate" },
        ],
      },
      {
        // Tracker scripts load on every page view of every tracked
        // site. An hour of freshness plus a day of
        // stale-while-revalidate keeps repeat views off the network
        // while updates still reach sites the same day.
        source: "/:file(script.js|recorder.js|pulse-vitals.js|pulse-ab.js)",
        headers: [
          {
            key: "Cache-Control",
            value: "public, max-age=3600, stale-while-revalidate=86400",
          },
        ],
      },
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
          { key: "Content-Security-Policy", value: "frame-ancestors 'self'; base-uri 'self'; form-action 'self'; object-src 'none'" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          {
            key: "Permissions-Policy",
            value: "camera=(), microphone=(), geolocation=()",
          },
        ],
      },
      {
        // The web push service worker must always be revalidated so a
        // fixed worker reaches subscribed devices promptly, and it is
        // allowed the root scope it registers with.
        source: "/pulse-push-sw.js",
        headers: [
          { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
          { key: "Service-Worker-Allowed", value: "/" },
        ],
      },
      {
        // Embeds are the one surface other sites may frame. The embed
        // page itself only renders shares marked embeddable, without a
        // password, so this header never exposes a private dashboard.
        source: "/embed/:path*",
        headers: [
          { key: "Content-Security-Policy", value: "frame-ancestors *" },
          { key: "X-Frame-Options", value: "ALLOWALL" },
          { key: "X-Robots-Tag", value: "noindex" },
        ],
      },
    ];
  },
};
export default nextConfig;

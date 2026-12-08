import path from "node:path";
import type { NextConfig } from "next";

const REPO_ROOT = path.join(import.meta.dirname, "../..");
const production = process.env.VERCEL_ENV === "production";

// The site loads nothing from other origins except Sanity's image CDN, Vercel
// Web Analytics (cookieless) and, when keys are set, Cloudflare Turnstile.
// The delete-account page signs in and deletes through the players' app API from the browser.
const apiOrigin = new URL(process.env.NEXT_PUBLIC_APP_API_BASE?.trim() || "https://www.threewolvesbadminton.org").origin;
const csp = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' https://challenges.cloudflare.com https://va.vercel-scripts.com",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: https://cdn.sanity.io",
  "font-src 'self'",
  "frame-src https://challenges.cloudflare.com",
  `connect-src 'self' ${apiOrigin} https://challenges.cloudflare.com https://va.vercel-scripts.com`,
  "form-action 'self'",
  "base-uri 'self'",
  "frame-ancestors 'none'",
].join("; ");

const nextConfig: NextConfig = {
  outputFileTracingRoot: REPO_ROOT,
  turbopack: { root: REPO_ROOT },
  poweredByHeader: false,
  // Browsers ask for /favicon.ico whatever the page says; the site's icon is the SVG.
  async redirects() {
    return [{ source: "/favicon.ico", destination: "/icon.svg", permanent: false }];
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "Content-Security-Policy", value: csp },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
          { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
          // Previews and branch deployments are never indexed, whatever the Studio says.
          ...(production ? [] : [{ key: "X-Robots-Tag", value: "noindex, nofollow" }]),
        ],
      },
    ];
  },
};

export default nextConfig;

import { existsSync } from "node:fs";
import path from "node:path";
import type { NextConfig } from "next";
import { withSentryConfig } from "@sentry/nextjs/config";
import { ingestOrigin } from "../../packages/core/src/crash-config";
import { guardProductionKeys } from "./lib/crypto-health";
import { applyDatabaseSwitch, guardPreviewDatabase, guardUnreachableDatabase } from "./lib/db-switch";
import { deploymentRedirects, platformHostRedirects } from "./lib/redirects";

// Pages built at deploy time read the same database as the running site.
applyDatabaseSwitch();
// Previews never touch the production database (lib/db-switch.ts).
guardPreviewDatabase();
// A production build while the database can't be reached builds with it switched off (lib/db-switch.ts).
guardUnreachableDatabase(process.env, (file) => existsSync(path.join(process.cwd(), file)));
// A production build fails on a malformed key list or a key used for two
// purposes (lib/crypto-health.ts), so the previous deployment keeps serving.
// The start-up check alone (instrumentation.ts) can't do that: Next doesn't
// run it during a build. Environment only, no database.
guardProductionKeys();

// Player accounts add: Vercel Blob (player photos, shop images: shown from
// *.public.blob.vercel-storage.com, uploaded straight from the browser via
// vercel.com/api/blob) and Google reCAPTCHA (required by Google before it
// sends an SMS sign-in code; loaded only on pages that can send a text).
// Wolf Vision (/profile/wolf-vision) plays a video picked from the device
// (a blob: URL) and downloads its person-detection model from Google's
// MediaPipe model storage; the WebAssembly runtime is served from /mediapipe.
// Crash reports (store plan Task 4.1): Sentry's ingest host from the DSN, and nothing else.
const sentryOrigin = ingestOrigin(process.env.NEXT_PUBLIC_SENTRY_DSN);
const crashRelease = (process.env.VERCEL_GIT_COMMIT_SHA ?? "").slice(0, 12);

const csp = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://js.stripe.com https://challenges.cloudflare.com https://www.google.com/recaptcha/ https://www.gstatic.com/recaptcha/",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https://cdn.sanity.io https://*.public.blob.vercel-storage.com",
  "font-src 'self'",
  "frame-src https://js.stripe.com https://hooks.stripe.com https://challenges.cloudflare.com https://www.google.com/recaptcha/ https://recaptcha.google.com/recaptcha/",
  "media-src 'self' blob:",
  "connect-src 'self' https://storage.googleapis.com https://api.stripe.com https://*.sanity.io https://challenges.cloudflare.com https://vercel.com/api/blob https://*.blob.vercel-storage.com https://www.google.com/recaptcha/" + (sentryOrigin ? ` ${sentryOrigin}` : ""),
  "worker-src 'self'",
  "manifest-src 'self'",
].join("; ");

// Monorepo (Phase 2): the app is apps/web; workspace packages (packages/*)
// are TypeScript source, compiled by Next.
const REPO_ROOT = path.join(__dirname, "../..");

const nextConfig: NextConfig = {
  transpilePackages: ["@luvallplay/api", "@luvallplay/auth", "@luvallplay/core", "@luvallplay/crypto", "@luvallplay/db", "@luvallplay/i18n", "@luvallplay/modules", "@luvallplay/site-templates", "@luvallplay/ui", "@luvallplay/vision"],
  outputFileTracingRoot: REPO_ROOT,
  // The browser's crash reports carry the same release as the server's (lib/crash.ts).
  env: { NEXT_PUBLIC_CRASH_RELEASE: crashRelease },
  turbopack: { root: REPO_ROOT },
  // End-to-end test builds only (E2E_BUILD=1): one shared copy of the
  // database driver, so lib/local-neon.ts can point it at a local Postgres.
  // Production builds are unchanged.
  // exceljs (the onboarding spreadsheet import) is loaded by Node, not bundled:
  // its unzipper (0.12, the Zip Slip fix) names @aws-sdk/client-s3 inside a
  // function for reading from S3, which we never call, and the bundler can't
  // resolve a package that isn't installed.
  serverExternalPackages: ["exceljs", ...(process.env.E2E_BUILD === "1" ? ["@neondatabase/serverless", "ws"] : [])],
  experimental: {
    // Receipt photos on the admin Financials form go up through a Server
    // Action. The default 1 MB cap is too small for a PDF invoice; Vercel's
    // own request limit is 4.5 MB, and images are shrunk in the browser
    // first (components/admin/finance/EntryForm.tsx).
    serverActions: { bodySizeLimit: "4.5mb" },
  },
  images: {
    remotePatterns: [
      { protocol: "https", hostname: "cdn.sanity.io" },
      { protocol: "https", hostname: "*.public.blob.vercel-storage.com" },
    ],
  },
  // Every URL that moved (lib/redirects.ts): Wolf Vision, Account and
  // Membership (now Me), and the public leaderboard (now in the Arena).
  async redirects() {
    return [...platformHostRedirects(), ...deploymentRedirects()];
  },
  async headers() {
    return [
      {
        // Every page but the store app's text-message check (/app-check/recaptcha),
        // which the iPhone app shows in a frame and which sets its own headers
        // (lib/recaptcha-frame.ts: embeddable by the app's origins only).
        source: "/((?!app-check/recaptcha).*)",
        headers: [
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          {
            key: "Permissions-Policy",
            // camera=(self): "Take photo" on the Player tab, and Wolf Vision (the Match
            // Analyzer) filming a game. microphone=(self): Wolf Vision listens for racket impacts.
            value: "camera=(self), microphone=(self), geolocation=()",
          },
          {
            key: "Strict-Transport-Security",
            value: "max-age=63072000; includeSubDomains; preload",
          },
          { key: "Content-Security-Policy", value: csp },
        ],
      },
      // The club's font files, readable by the players' app on its own
      // origin (a browser loads a font from another origin only with this).
      // Fonts only: the files are public on the site already.
      { source: "/fonts/:file(.*\\.(?:ttf|otf|woff2?))", headers: [{ key: "Access-Control-Allow-Origin", value: "*" }] },
      { source: "/uploads/:file(Montserrat-.*\\.ttf)", headers: [{ key: "Access-Control-Allow-Origin", value: "*" }] },
    ];
  },
};

// Sentry's build step. Source maps go up only when SENTRY_AUTH_TOKEN is set (Vercel's
// Sentry integration sets it with SENTRY_ORG and SENTRY_PROJECT); without it, or if
// the upload fails, the build carries on. No build-time telemetry to Sentry, and no
// automatic wrapping of routes, middleware or pages: errors are reported by
// instrumentation.ts (onRequestError) and app/global-error.tsx only.
export default withSentryConfig(nextConfig, {
  org: process.env.SENTRY_ORG,
  project: process.env.SENTRY_PROJECT,
  authToken: process.env.SENTRY_AUTH_TOKEN,
  release: crashRelease ? { name: crashRelease } : undefined,
  sourcemaps: { disable: !process.env.SENTRY_AUTH_TOKEN },
  telemetry: false,
  silent: true,
  errorHandler: (error: Error) => console.warn(`Sentry build step: ${error.message}`),
  webpack: { autoInstrumentServerFunctions: false, autoInstrumentMiddleware: false, autoInstrumentAppDirectory: false, automaticVercelMonitors: false },
  // Tracing and replay are out of 1.0 (they would add Performance Data and more to the store forms): their code is left out of the bundles too.
  bundleSizeOptimizations: { excludeTracing: true, excludeReplayShadowDom: true, excludeReplayIframe: true, excludeReplayWorker: true, excludeDebugStatements: true },
});

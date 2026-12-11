import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { defineConfig, loadEnv, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { buildId } from "./build-id.ts";
import { ingestOrigin } from "../../packages/core/src/crash-config.ts";

// The API hosts the built app may talk to (CSP connect-src). Images may come
// from any https host (a club's logo on its own site, profile photos in
// Blob storage): an image can't read the page or send the session token,
// which only ever goes to connect-src.
// VITE_API_BASE is the home API host ("" = the app's own origin);
// VITE_API_HOSTS adds more (space or comma separated), for example other
// regions' hosts. Keep this list short: it is the app's whole network reach.
const DEFAULT_API_HOSTS = ["https://api.luvallplay.com"];

// Stripe, the card provider (its published CSP requirements): the script, its
// card-field frames, and its API. Nothing else of Stripe's runs until a
// payment step loads it.
const STRIPE = { script: "https://js.stripe.com", frame: "https://js.stripe.com https://hooks.stripe.com", connect: "https://api.stripe.com" };

// Cloudflare Turnstile, the bot check on sign-in (cutover B1): its script and
// its frame (Cloudflare's published CSP requirements), only in a build with a
// site key (VITE_TURNSTILE_SITE_KEY), so the app's reach grows only then.
const TURNSTILE = "https://challenges.cloudflare.com";
// Google reCAPTCHA, which Google requires before it texts a sign-in code; its key comes from the server (auth.methods), so always allowed.
const RECAPTCHA = { script: "https://www.google.com/recaptcha/ https://www.gstatic.com/recaptcha/", frame: "https://www.google.com/recaptcha/ https://recaptcha.google.com/recaptcha/", connect: "https://www.google.com/recaptcha/" };

// The tracker's person and pose models, downloaded on its screen only.
const MODELS = "https://storage.googleapis.com";
// My photos go straight to the club's photo store (Vercel Blob): its upload
// API, and the store's own host (its name carries the store's id).
const PHOTO_STORE = "https://vercel.com/api/blob/ https://*.public.blob.vercel-storage.com";

// The map on the club search (MapLibre): its style, tiles and letters, fetched only when the map is opened.
// VITE_MAP_OFF=1 builds without it (lib/map-flag.ts; a region that may not use the provider).
const MAP_TILES = "https://tiles.openfreemap.org";

function apiHosts(env: Record<string, string>): string[] {
  const listed = (env.VITE_API_HOSTS ?? "").split(/[\s,]+/).filter(Boolean);
  const all = [env.VITE_API_BASE, ...listed, ...DEFAULT_API_HOSTS].filter((h): h is string => !!h && /^https?:\/\/[^\s/'";]+$/.test(h));
  return [...new Set(all)];
}

/** A strict Content-Security-Policy in the built page (no inline scripts or styles). Not applied in dev: HMR needs both. */
function csp(env: Record<string, string>): Plugin {
  return {
    name: "luvallplay-csp",
    apply: "build",
    transformIndexHtml(html) {
      const hosts = apiHosts(env).join(" ");
      // Crash reports go to the DSN's ingest host and nowhere else; no DSN, no reach.
      const sentry = ingestOrigin(env.VITE_SENTRY_DSN);
      const crash = sentry ? ` ${sentry}` : "";
      const turnstile = env.VITE_TURNSTILE_SITE_KEY ? ` ${TURNSTILE}` : "";
      const map = env.VITE_MAP_OFF === "1" ? "" : ` ${MAP_TILES}`;
      const policy = [
        "default-src 'self'",
        // Stripe's card form (Payment Element), loaded only on a payment step;
        // the tracker's WebAssembly runtime (served from /mediapipe).
        `script-src 'self' 'wasm-unsafe-eval' ${STRIPE.script} ${RECAPTCHA.script}${turnstile}`,
        "style-src 'self'",
        `img-src 'self' data: blob: https: ${hosts}`,
        // The app's own fonts, and a club's fonts from wherever its website
        // keeps them (its own domain, which isn't known when the app is
        // built). Like an image, a font can't read the page or send anything.
        `font-src 'self' https: ${hosts}`,
        // Videos chosen on the device (the tracker and the labelling tool play them from a blob: address).
        "media-src 'self' blob:",
        // The tracker's detection models (Google's MediaPipe model storage); the club search's map.
        `connect-src 'self' ${hosts} ${STRIPE.connect} ${RECAPTCHA.connect} ${MODELS} ${PHOTO_STORE}${map}${crash}${turnstile}`,
        "worker-src 'self' blob:",
        // The API hosts' own page for the text-message check: the iPhone app
        // (capacitor://) solves reCAPTCHA there, on an https address (lib/recaptcha.ts).
        `frame-src ${STRIPE.frame} ${RECAPTCHA.frame} ${hosts}${turnstile}`,
        "base-uri 'self'",
        "form-action 'self'",
        "object-src 'none'",
      ].join("; ");
      return html.replace("<!--csp-->", `<meta http-equiv="Content-Security-Policy" content="${policy}" />`);
    },
  };
}

/**
 * The service worker (sw/sw.js) as dist/sw.js, with the list of built files
 * to keep on the device and a version that changes with them.
 */
function serviceWorker(): Plugin {
  return {
    name: "luvallplay-sw",
    apply: "build",
    generateBundle(_options, bundle) {
      // Not the map (ClubMap, with MapLibre): large, and nothing to show without its pictures from the network.
      const files = Object.keys(bundle).filter((f) => /\.(js|css)$/.test(f) && !/\/ClubMap-/.test(f)).map((f) => `/${f}`);
      const assets = ["/", "/icon.svg", "/manifest.webmanifest", "/icon-192.png", "/icon-512.png", "/icon-maskable-192.png", "/icon-maskable-512.png", "/icon-monochrome-512.png", "/apple-touch-icon.png", "/favicon.ico", ...files.sort()];
      const version = createHash("sha256").update(assets.join("\n")).digest("hex").slice(0, 12);
      const source = readFileSync(new URL("./sw/sw.js", import.meta.url), "utf8");
      this.emitFile({
        type: "asset",
        fileName: "sw.js",
        source: `const ASSETS = ${JSON.stringify(assets)};\nconst VERSION = ${JSON.stringify(version)};\n${source}`,
      });
    },
  };
}

/**
 * The first screen's own modules, by name, gathered into one `shell` chunk:
 * the frame, icons, club tags, formatting, the sign-in helpers, the app's
 * store and hooks, the API client, the English words. Nothing else goes in
 * with them (see codeSplitting below).
 */
const SHELL_MODULES = new RegExp(
  [
    String.raw`apps[\\/]app[\\/]src[\\/](app|hooks|Frame)\.tsx?$`,
    String.raw`apps[\\/]app[\\/]src[\\/]lib[\\/](next-path|board-search|signin-errors|install|focus|format|native[\\/](platform|secure-storage)|api-host|storage|store|build|offline|messages|modules|window-class|theme|club-fonts|home|skeleton-timing|nav-flag|sport|top-dialog)\.tsx?$`,
    String.raw`apps[\\/]app[\\/]src[\\/](components[\\/](ClubTag|Icon|LazySkeleton)|screens[\\/]arena[\\/]versus-store)\.tsx?$`,
    String.raw`packages[\\/]api[\\/]src[\\/](routes\.gen|path|client|client\.gen)\.ts$`,
    String.raw`packages[\\/]i18n[\\/]src[\\/](app-en|format)\.ts$`,
    String.raw`packages[\\/]core[\\/]src[\\/](safe-next|money)\.ts$`,
  ].join("|"),
);

/**
 * Home's Play calendar card's own modules (screens/me), shared by Home's card and the calendar's pages: one chunk, which
 * Home loads beside its own (router.tsx, LazyCalendarCard.tsx). Not the rows' data (calendar-data.ts), which Home's own
 * code needs: with it, Home would import the whole card again.
 */
const CALENDAR_MODULES = /apps[\\/]app[\\/]src[\\/]screens[\\/]me[\\/](PlayCalendar|calendar)\.tsx?$/;

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "VITE_");
  return {
    plugins: [react(), csp(env), serviceWorker()],
    // This build's id (lib/build.ts): what the app saved under another build isn't read back.
    define: { __APP_BUILD__: JSON.stringify(buildId(process.env)) },
    build: {
      target: "es2022",
      sourcemap: false,
      // The router in one piece: every screen loads it, and split up by which screen
      // uses which hook it cost the first screen most of a kilobyte in chunk overhead.
      // TanStack Query likewise. The same for the app's own small modules every first
      // screen needs (SHELL_MODULES): as a dozen shared chunks they cost about 2 KB more
      // than as one (checked with `pnpm budget`). The shell group takes only the modules
      // it names (includeDependenciesRecursively: false): what they import stays where
      // the bundler puts it, so a new import can't pull a lazy screen's code (Social's
      // words, say) into the first screen.
      rolldownOptions: {
        output: {
          codeSplitting: {
            groups: [
              { name: "router", test: /node_modules[\\/]@tanstack[\\/](react-router|router-core|history)[\\/]/ },
              { name: "query", test: /node_modules[\\/]@tanstack[\\/](react-query|query-core)[\\/]/ },
              { name: "shell", includeDependenciesRecursively: false, test: SHELL_MODULES },
              // Home's Play calendar and what its two pages (the full calendar, a play day) share with it: one chunk
              // rather than four little shared ones (about 0.4 KB less on the first screen).
              { name: "PlayCalendar", includeDependenciesRecursively: false, test: CALENDAR_MODULES },
            ],
          },
        },
      },
    },
    server: { port: 5173, strictPort: true, proxy: { "/api": "http://localhost:3000" } },
    preview: { port: 4173, strictPort: true },
  };
});

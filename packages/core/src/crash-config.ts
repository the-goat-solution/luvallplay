// Crash reports: what may leave a device or the server, and nothing else.
//
// The store forms (docs/store/app-privacy-apple.md, data-safety.md, the iOS
// PrivacyInfo.xcprivacy) say crash data and diagnostics are collected, NOT
// linked to the person, NOT used for tracking, for App Functionality. So:
//
// - no user is ever set (nothing here or anywhere calls Sentry.setUser, and
//   an event's `user` is removed);
// - no headers, cookies, request bodies, query strings, server names;
// - emails, phone numbers and session tokens inside any text are replaced;
// - no tracing, no replay, no profiling, no session (release health) pings.
//
// Pure: no Sentry import, no I/O. Used by apps/web (server and the error
// page), apps/app (the lazy Sentry chunk, which the native shell also uses)
// and the tests. Self-contained, with no imports, because next.config.ts and
// vite.config.ts load it by relative path.

/** Property names whose value is never sent, wherever they sit and in any letter case. */
export const PII_KEYS: readonly string[] = [
  "email",
  "phone",
  "mobile",
  "token",
  "access_token",
  "id_token",
  "refresh_token",
  "authorization",
  "cookie",
  "cookies",
  "set-cookie",
  "password",
  "passcode",
  "secret",
  "code",
  "otp",
  "session",
  "sessionid",
  "api_key",
  "apikey",
  "ip",
  "ip_address",
  "user",
  "username",
  "first_name",
  "last_name",
  "full_name",
  "address",
  "dob",
  "birthday",
];

const FILTERED = "[Filtered]";
const PII_SET = new Set(PII_KEYS.map((k) => k.toLowerCase()));

/** Top-level fields that are identifiers of the report itself, not content. */
const KEEP_AS_IS = new Set(["event_id", "release", "environment", "platform", "timestamp", "sdk", "level", "type", "debug_meta", "dist"]);

const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g;
// A phone number: optional +, then digits with spaces, dots, dashes or brackets (8 to 15 digits).
const PHONE = /(?<![\w.])\+?\d[\d\s().-]{6,}\d(?![\w])/g;
const TW_TOKEN = /\btw_[A-Za-z0-9_-]+/g;
const BEARER = /\b(?:Bearer|Basic)\s+[A-Za-z0-9._~+/=-]+/gi;
// A query string in a URL or a path: ?a=b&c=d
const QUERY = /\?[A-Za-z0-9_.~%[\]-]+=[^\s#"'<>)]*/g;
const FRAGMENT = /#[^\s"'<>)]*/g;
// A random token: 32+ of base64url characters, with a letter and a digit in it (a session token is 43).
const LONG_TOKEN = /[A-Za-z0-9_-]{32,}/g;

function digitCount(text: string): number {
  return (text.match(/\d/g) ?? []).length;
}

/** The text with emails, phone numbers, tokens and query strings replaced. */
export function scrubText(text: string): string {
  return text
    .replace(BEARER, FILTERED)
    .replace(TW_TOKEN, FILTERED)
    .replace(EMAIL, FILTERED)
    .replace(QUERY, "")
    .replace(/(https?:\/\/[^\s#"'<>)]*)#[^\s"'<>)]*/g, "$1")
    .replace(LONG_TOKEN, (m) => (/\d/.test(m) && /[A-Za-z]/.test(m) ? FILTERED : m))
    .replace(PHONE, (m) => (digitCount(m) >= 8 && digitCount(m) <= 15 ? FILTERED : m));
}

/** A URL without its query string and fragment; a token-like path segment is replaced. */
export function scrubUrl(url: string): string {
  const cut = url.split("#")[0].split("?")[0];
  return scrubText(cut);
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

const URL_KEYS = new Set(["url", "to", "from", "filename", "abs_path", "href"]);

function scrubValue(value: unknown, key: string | undefined, depth: number): unknown {
  if (depth > 12) return FILTERED;
  if (key !== undefined && PII_SET.has(key.toLowerCase())) return FILTERED;
  if (typeof value === "string") return key !== undefined && URL_KEYS.has(key) ? scrubUrl(value) : scrubText(value);
  if (Array.isArray(value)) return value.map((v) => scrubValue(v, undefined, depth + 1));
  if (isObject(value)) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) out[k] = scrubValue(v, k, depth + 1);
    return out;
  }
  return value;
}

/**
 * beforeSend: the event with the person and the request's secrets removed
 * and the text cleaned. Never returns the original object's `user`, headers,
 * cookies, body or query string.
 */
export function scrubEvent<E extends object>(event: E): E | null {
  const source = event as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(source)) {
    if (k === "user" || k === "server_name") continue;
    if (KEEP_AS_IS.has(k)) {
      out[k] = v;
      continue;
    }
    if (k === "request" && isObject(v)) {
      const req: Record<string, unknown> = {};
      if (typeof v.method === "string") req.method = v.method;
      if (typeof v.url === "string") req.url = scrubUrl(v.url);
      out[k] = req;
      continue;
    }
    out[k] = scrubValue(v, k === "exception" || k === "breadcrumbs" || k === "contexts" || k === "tags" || k === "extra" ? undefined : k, 0);
  }
  return out as E;
}

/** Breadcrumb categories that record what a person typed or the app logged: dropped. */
const DROPPED_CRUMBS = new Set(["console", "ui.input", "ui.keydown", "ui.keyup"]);

/** beforeBreadcrumb: the same cleaning; typed input and console output are dropped. */
export function scrubBreadcrumb<B extends object>(crumb: B): B | null {
  const category = (crumb as { category?: unknown }).category;
  if (typeof category === "string" && DROPPED_CRUMBS.has(category)) return null;
  const out = scrubValue(crumb, undefined, 0) as B;
  return out;
}

/** What the server tells Sentry about a failed request: path and method. No headers, no query. */
export function safeRequestInfo(request: { path: string; method: string; headers?: unknown }): { path: string; method: string; headers: Record<string, never> } {
  return { path: scrubUrl(request.path), method: request.method, headers: {} };
}

/**
 * The https origin events go to, taken from a DSN, for the Content-Security-Policy
 * (connect-src). Null for no DSN, a non-https one or anything malformed.
 */
export function ingestOrigin(dsn: string | undefined | null): string | null {
  if (!dsn) return null;
  const m = /^https:\/\/[A-Za-z0-9]+(?::[^@\s/]*)?@([A-Za-z0-9.-]+)(?::(\d+))?\/(?:[A-Za-z0-9._-]+\/)*\d+$/.exec(dsn.trim());
  if (!m) return null;
  return `https://${m[1]}${m[2] ? `:${m[2]}` : ""}`;
}

/**
 * Sentry integrations that would collect more than a crash report: session
 * pings, tracing, replay, profiling, feedback widget, local variables of stack
 * frames. Removed from the defaults wherever Sentry starts.
 */
export const UNWANTED_INTEGRATIONS: ReadonlySet<string> = new Set(["BrowserSession", "Replay", "ReplayCanvas", "BrowserTracing", "BrowserProfiling", "Feedback", "LocalVariables", "ProfilingIntegration"]);

export type CrashOptions = {
  dsn: string;
  release: string;
  environment?: string;
  sendDefaultPii: false;
  tracesSampleRate: 0;
  profilesSampleRate: 0;
  replaysSessionSampleRate: 0;
  replaysOnErrorSampleRate: 0;
  enableAutoSessionTracking: false;
  maxBreadcrumbs: number;
  attachStacktrace: true;
  beforeSend: typeof scrubEvent;
  beforeBreadcrumb: typeof scrubBreadcrumb;
};

/**
 * Sentry's options for every place in 1.0. Null (Sentry stays off: no
 * network, no init) without a well-formed https DSN.
 */
export function crashOptions(input: { dsn: string | undefined | null; release: string; environment?: string }): CrashOptions | null {
  if (!ingestOrigin(input.dsn)) return null;
  return {
    dsn: (input.dsn as string).trim(),
    release: input.release,
    ...(input.environment ? { environment: input.environment } : {}),
    sendDefaultPii: false,
    tracesSampleRate: 0,
    profilesSampleRate: 0,
    replaysSessionSampleRate: 0,
    replaysOnErrorSampleRate: 0,
    enableAutoSessionTracking: false,
    maxBreadcrumbs: 20,
    attachStacktrace: true,
    beforeSend: scrubEvent,
    beforeBreadcrumb: scrubBreadcrumb,
  };
}

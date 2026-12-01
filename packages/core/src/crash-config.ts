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
/** A key without case, underscores or dashes: "X-Api_Token" and "xapitoken" are the same. */
const normalKey = (key: string) => key.toLowerCase().replace(/[_-]/g, "");
const PII_SET = new Set(PII_KEYS.map(normalKey));
/** A key containing one of these is a person's or a secret, whatever it's called exactly. */
const PII_PARTS = ["token", "secret", "password", "email", "phone", "name", "session"];
/** Keys that contain "name" (or another part) but aren't a person: file names in a stack. */
const SAFE_KEYS = new Set(["filename", "absolutepath", "abspath", "modulename"]);
function isPiiKey(key: string): boolean {
  const k = normalKey(key);
  if (SAFE_KEYS.has(k)) return false;
  return PII_SET.has(k) || PII_PARTS.some((p) => k.includes(p));
}

/** Top-level fields that are identifiers of the report itself, not content. */
const KEEP_AS_IS = new Set(["event_id", "release", "environment", "platform", "timestamp", "sdk", "level", "type", "debug_meta", "dist"]);

const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g;
// A phone number: optional +, then digits with spaces, dots, dashes or brackets (8 to 15 digits).
const PHONE = /(?<![\w.])\+?\d[\d\s().-]{6,}\d(?![\w])/g;
const TW_TOKEN = /\btw_[A-Za-z0-9_-]+/g;
const BEARER = /\b(?:Bearer|Basic)\s+[A-Za-z0-9._~+/=-]+/gi;
// A query string in a URL or a path: ?a=b&c=d
const QUERY = /\?[A-Za-z0-9_.~%[\]-]+=[^\s#"'<>)]*/g;
// A fragment of a URL with any scheme (https://, capacitor://): #section
const FRAGMENT = /(\b[a-z][a-z0-9+.-]*:\/\/[^\s#"'<>)]*)#[^\s"'<>)]*/gi;
// A random token: 32+ of base64url characters, with a letter and a digit in it (a session token is 43).
const LONG_TOKEN = /[A-Za-z0-9_-]{32,}/g;
// A path segment (after a "/") that names a row: a person's public id (12 letters and digits,
// packages/api socialPublicId; a 12-letter lowercase word like "organisation" is a word, not an id).
const PATH_ID = /(?<=\/)[A-Za-z0-9]{12}(?=[/?#\s"'<>)._-]|$)/g;
// A number after a named segment: /players/123, /inbox/42_old, /players/123.json. Not 12/01/2026, not HTTP/2.
const PATH_NUMBER = /(?<=\/[A-Za-z][A-Za-z0-9._~-]*\/)\d+(?=[/?#\s"'<>)_-]|\.[A-Za-z]|$)/g;
// In a value known to be a URL, any numeric segment.
const URL_NUMBER = /(?<=\/)\d+(?=[/?#\s"'<>)_-]|\.[A-Za-z]|$)/g;
// A six-digit sign-in code next to the word "code" or "mã", on either side.
const CODE_AFTER = /((?<![A-Za-z])(?:code|mã)(?![A-Za-z])[^\d\n]{0,25})\d{6}(?!\d)/gi;
const CODE_BEFORE = /(?<!\d)\d{6}((?![\d])[^\d\n]{0,12}(?<![A-Za-z])(?:code|mã)(?![A-Za-z]))/gi;

function isPublicId(segment: string): boolean {
  return !/^[a-z]+$/.test(segment);
}

function digitCount(text: string): number {
  return (text.match(/\d/g) ?? []).length;
}

/** The text with emails, phone numbers, tokens, sign-in codes, ids in paths and query strings replaced. */
export function scrubText(text: string, isUrl = false): string {
  return text
    .replace(BEARER, FILTERED)
    .replace(TW_TOKEN, FILTERED)
    .replace(EMAIL, FILTERED)
    .replace(QUERY, "")
    .replace(FRAGMENT, "$1")
    .replace(PATH_ID, (m) => (isPublicId(m) ? ":id" : m))
    .replace(isUrl ? URL_NUMBER : PATH_NUMBER, ":id")
    .replace(CODE_AFTER, `$1${FILTERED}`)
    .replace(CODE_BEFORE, `${FILTERED}$1`)
    .replace(LONG_TOKEN, (m) => (/\d/.test(m) && /[A-Za-z]/.test(m) ? FILTERED : m))
    .replace(PHONE, (m) => (digitCount(m) >= 8 && digitCount(m) <= 15 ? FILTERED : m));
}

/** A URL without its query string and fragment, and with ids in its path replaced by :id. */
export function scrubUrl(url: string): string {
  const cut = url.split("#")[0].split("?")[0];
  return scrubText(cut, true);
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

const URL_KEYS = new Set(["url", "to", "from", "filename", "abs_path", "href"]);

function scrubValue(value: unknown, key: string | undefined, depth: number): unknown {
  if (depth > 12) return FILTERED;
  if (key !== undefined && isPiiKey(key)) return FILTERED;
  if (typeof value === "string") return key !== undefined && URL_KEYS.has(key) ? scrubUrl(value) : scrubText(value);
  if (Array.isArray(value)) return value.map((v) => scrubValue(v, undefined, depth + 1));
  if (isObject(value)) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) out[k] = scrubValue(v, k, depth + 1);
    return out;
  }
  return value;
}

/** Names that describe the software or the phone model, not a person: kept under these contexts. */
const KEEP_CONTEXT_NAMES: Record<string, readonly string[]> = { os: ["name"], runtime: ["name"], browser: ["name"], device: ["family", "model"], app: ["app_name"] };
/** The crash library's own identifiers (a per-install id, an app hash): never sent, whichever SDK added them. */
const DROP_CONTEXT_KEYS: Record<string, readonly string[]> = { device: ["id"], app: ["device_app_hash"] };

function scrubContexts(contexts: Record<string, unknown>): Record<string, unknown> {
  const out = scrubValue(contexts, undefined, 0) as Record<string, unknown>;
  for (const [name, keys] of Object.entries(KEEP_CONTEXT_NAMES)) {
    const original = contexts[name];
    const target = out[name];
    if (!isObject(original) || !isObject(target)) continue;
    for (const key of keys) if (typeof original[key] === "string") target[key] = scrubText(original[key] as string);
  }
  for (const [name, keys] of Object.entries(DROP_CONTEXT_KEYS)) {
    const target = out[name];
    if (isObject(target)) for (const key of keys) delete target[key];
  }
  return out;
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
    if (k === "contexts" && isObject(v)) {
      out[k] = scrubContexts(v);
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
  tracePropagationTargets: never[];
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
    // No sentry-trace or baggage headers on any request: tracing is off.
    tracePropagationTargets: [],
    attachStacktrace: true,
    beforeSend: scrubEvent,
    beforeBreadcrumb: scrubBreadcrumb,
  };
}

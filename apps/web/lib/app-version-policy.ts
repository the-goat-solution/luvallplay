// Which store app versions may run: the update nudge and the update gate in the store app (2.1.2 and later).
//
//   minimum  an older store app shows "Update needed" and nothing else, until it is updated. Use it rarely:
//            a security fix, or an API change that older apps can't live with.
//   latest   an older store app shows a small "A new version is out" notice, which it can dismiss (for three days).
//
// Both are plain versions ("2.1.2"), per store, and null means "no rule". The values live here, so a change is
// reviewed and shipped like code. A deployment can override all of it with APP_VERSION_POLICY, a JSON text of
// the same shape (that is how the test copy tries it before production does); a malformed one is ignored.
import { storeLinks } from "./store-links";

export type StorePolicy = { minimum: string | null; latest: string | null };
export type VersionPolicy = { ios: StorePolicy; android: StorePolicy };

/** What production runs on. No minimum: nobody is blocked unless a change here says so. */
export const POLICY: VersionPolicy = {
  ios: { minimum: null, latest: "2.1.2" },
  android: { minimum: null, latest: null },
};

const VERSION = /^\d{1,4}\.\d{1,4}\.\d{1,4}$/;

function version(v: unknown): string | null {
  return typeof v === "string" && VERSION.test(v.trim()) ? v.trim() : null;
}

function store(v: unknown): StorePolicy | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  return { minimum: version(o.minimum), latest: version(o.latest) };
}

/** The policy in force: APP_VERSION_POLICY when it parses, else the one above. */
export function versionPolicy(raw: string | undefined = process.env.APP_VERSION_POLICY): VersionPolicy {
  if (!raw?.trim()) return POLICY;
  try {
    const j = JSON.parse(raw) as Record<string, unknown>;
    const ios = store(j.ios);
    const android = store(j.android);
    return ios && android ? { ios, android } : POLICY;
  } catch {
    return POLICY;
  }
}

/** The response of GET /auth/app-versions: the policy with each store's link (null until the app is live there). */
export function versionPolicyResponse(policy: VersionPolicy = versionPolicy()) {
  const links = storeLinks();
  return {
    ios: { ...policy.ios, storeUrl: links.appStore },
    android: { ...policy.android, storeUrl: links.playStore },
  };
}

// The update nudge and the update gate of the store app. The server says, per store, the oldest version that may
// run ("minimum") and the newest ("latest") (GET /auth/app-versions, apps/web/lib/app-version-policy.ts); this
// decides what this app shows. Pure: the screen is components/UpdateNotice.tsx.
//
//   block  older than the minimum: "Update needed", nothing else, until the store app is updated.
//   nudge  older than the latest: a small notice, dismissed for three days (per latest version).
//   none   anything else, including every case where something is missing or malformed: never block on a guess.
import type { KeyValue } from "./storage.ts";

export type StorePolicy = { minimum: string | null; latest: string | null; storeUrl: string | null };
export type Policy = { ios: StorePolicy; android: StorePolicy };
export type UpdateView = { kind: "none" } | { kind: "nudge" | "block"; storeUrl: string | null; latest: string | null };

export const SNOOZE_MS = 3 * 24 * 60 * 60 * 1000;
const KEY = "update_nudge";

/** "2.1.2" or "2.1.2-beta" → [2, 1, 2]; anything else → null. */
export function parseVersion(v: string | null | undefined): [number, number, number] | null {
  const m = /^(\d{1,4})\.(\d{1,4})\.(\d{1,4})(?:[-+].*)?$/.exec((v ?? "").trim());
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

/** Negative when a is older than b, 0 when equal, positive when newer; null when either isn't a version. */
export function compareVersions(a: string | null | undefined, b: string | null | undefined): number | null {
  const x = parseVersion(a);
  const y = parseVersion(b);
  if (!x || !y) return null;
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i]! - y[i]!;
  return 0;
}

/** A store link only if it is https; the store decides the rest. */
function safeUrl(u: string | null): string | null {
  try {
    return u && new URL(u).protocol === "https:" ? u : null;
  } catch {
    return null;
  }
}

/** What to show for this installed version (null when unknown), under the policy for this phone's store. */
export function decide(installed: string | null, policy: StorePolicy | null | undefined, snoozedUntil: Record<string, number> = {}, now: number = Date.now()): UpdateView {
  if (!policy || !parseVersion(installed)) return { kind: "none" };
  const storeUrl = safeUrl(policy.storeUrl);
  const behind = (than: string | null) => (compareVersions(installed, than) ?? 0) < 0;
  if (policy.minimum && behind(policy.minimum)) return { kind: "block", storeUrl, latest: policy.latest ?? policy.minimum };
  if (policy.latest && behind(policy.latest) && !((snoozedUntil[policy.latest] ?? 0) > now)) return { kind: "nudge", storeUrl, latest: policy.latest };
  return { kind: "none" };
}

export function readSnoozes(storage: KeyValue): Record<string, number> {
  try {
    const j = JSON.parse(storage.get(KEY) ?? "{}") as Record<string, unknown>;
    return Object.fromEntries(Object.entries(j).filter((e): e is [string, number] => typeof e[1] === "number"));
  } catch {
    return {};
  }
}

/** "Not now" on the notice for this latest version: it stays away for three days. */
export function snooze(storage: KeyValue, latest: string, now: number = Date.now()): void {
  try {
    storage.set(KEY, JSON.stringify({ [latest]: now + SNOOZE_MS }));
  } catch {
    /* storage full or blocked: the notice comes back next open */
  }
}

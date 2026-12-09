// A small App Store Connect API client for the release workflows. The key
// comes from the environment (ASC_KEY_P8, ASC_KEY_ID, ASC_ISSUER_ID, the same
// secrets as the signed build) and is never printed; errors show Apple's
// status and message only.
import { createSign } from "node:crypto";

export function ascClient(env = process.env, fetchImpl = fetch) {
  const { ASC_KEY_P8, ASC_KEY_ID, ASC_ISSUER_ID } = env;
  if (!ASC_KEY_P8 || !ASC_KEY_ID || !ASC_ISSUER_ID) throw new Error("ASC_KEY_P8, ASC_KEY_ID and ASC_ISSUER_ID must all be set.");
  const b64 = (v) => Buffer.from(typeof v === "string" ? v : JSON.stringify(v)).toString("base64url");
  const token = () => {
    const now = Math.floor(Date.now() / 1000);
    const head = b64({ alg: "ES256", kid: ASC_KEY_ID, typ: "JWT" });
    const body = b64({ iss: ASC_ISSUER_ID, iat: now, exp: now + 600, aud: "appstoreconnect-v1" });
    const sig = createSign("SHA256").update(`${head}.${body}`).sign({ key: ASC_KEY_P8, dsaEncoding: "ieee-p1363" }).toString("base64url");
    return `${head}.${body}.${sig}`;
  };
  // Apple now and then answers a good request with a 500 or a 401 (seen mid-run with a valid, fresh token). A 401
  // never touched anything, so any method retries it; a 5xx might have, so only the calls that are safe to repeat
  // (not POST) retry it. Three tries, a pause that grows, none when `ASC_RETRY_MS=0` (the tests).
  const pause = (n) => new Promise((r) => setTimeout(r, Number(env.ASC_RETRY_MS ?? 2000) * n));
  const call = async (method, path, data) => {
    let r;
    for (let attempt = 1; ; attempt++) {
      r = await fetchImpl(`https://api.appstoreconnect.apple.com${path}`, {
        method,
        headers: { Authorization: `Bearer ${token()}`, ...(data ? { "Content-Type": "application/json" } : {}) },
        body: data ? JSON.stringify(data) : undefined,
      });
      const transient = r.status === 401 || (r.status >= 500 && method !== "POST");
      if (r.ok || !transient || attempt >= 3) break;
      await pause(attempt);
    }
    if (!r.ok) {
      // Apple's own words for what is wrong (its "detail" lines), not the raw body.
      const text = await r.text();
      let detail = text.slice(0, 300);
      try {
        // "Check associated errors" is no help by itself: Apple lists the real reasons under meta.associatedErrors.
        const all = JSON.parse(text).errors.flatMap((e) => [e.detail ?? e.title, ...Object.entries(e.meta?.associatedErrors ?? {}).flatMap(([where, list]) => list.map((x) => `${x.detail ?? x.title ?? ""} [${x.code ?? "no code"} at ${where}]`))]);
        detail = [...new Set(all)].join(" | ").slice(0, 1500);
      } catch {}
      throw new Error(`${method} ${path.split("?")[0]}: HTTP ${r.status} ${detail}`);
    }
    return r.status === 204 ? null : r.json();
  };
  return { get: (p) => call("GET", p), post: (p, d) => call("POST", p, d), patch: (p, d) => call("PATCH", p, d), del: (p) => call("DELETE", p) };
}

/** The app's record (id and attributes, the primary language among them). */
export async function appRecord(asc, bundleId) {
  // Apple's filter also returns ids that start with this one (com.luvallplay.app brings com.luvallplay.app.preview,
  // sometimes first), so the record is picked by its exact id: never act on the first one listed.
  const apps = await asc.get(`/v1/apps?filter[bundleId]=${encodeURIComponent(bundleId)}&fields[apps]=name,bundleId,primaryLocale,contentRightsDeclaration&limit=200`);
  const app = apps.data.find((a) => a.attributes?.bundleId === bundleId);
  if (!app) throw new Error(`No app with bundle id ${bundleId}.`);
  return app;
}

export async function appId(asc, bundleId) {
  return (await appRecord(asc, bundleId)).id;
}

// The two app identities: the store app and the preview (TestFlight / Play
// internal testing) app. Different bundle ids / package names, so both can be
// installed on one phone and a store install never replaces a preview build.
//
//   production  com.luvallplay.app          "Luvallplay"          the live clubs
//   preview     com.luvallplay.app.preview  "Luvallplay Preview"  the test clubs only
//
// Chosen by NATIVE_VARIANT=preview (the release workflows' "variant" option);
// anything else is production. A preview build is always a test build
// (the test clubs, the TEST ribbon): see build-web.mjs and check-release.mjs.
export const PRODUCTION = { variant: "production", appId: "com.luvallplay.app", appName: "Luvallplay" };
export const PREVIEW = { variant: "preview", appId: "com.luvallplay.app.preview", appName: "Luvallplay Preview" };

export function variantOf(env = process.env) {
  const v = (env.NATIVE_VARIANT ?? "").trim();
  if (v === "" || v === "production") return PRODUCTION;
  if (v === "preview") return PREVIEW;
  throw new Error(`NATIVE_VARIANT must be "production" or "preview", not "${v}".`);
}

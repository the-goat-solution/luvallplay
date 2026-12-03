// This build's id (BUILD_ID, else the commit on Vercel or GitHub, else the build's time: see
// apps/app/build-id.ts), set by vite.config.ts. What the app saves on the device carries it, so a newer
// build never reads what an older one saved in another shape.
declare const __APP_BUILD__: string | undefined;

export const BUILD_ID: string = typeof __APP_BUILD__ === "string" && __APP_BUILD__ ? __APP_BUILD__ : "dev";

/**
 * A store test build (apps/native/scripts/build-web.mjs with NATIVE_TEST_BUILD=1 sets VITE_TEST_BUILD=1): it talks to
 * the test copy of the clubs and wears the TEST ribbon (lib/test-build.ts). Never true in a build that goes to a store.
 */
export const TEST_BUILD: boolean = import.meta.env?.VITE_TEST_BUILD === "1";

/**
 * The end-to-end journeys' own build (tests/e2e/app.mjs sets VITE_E2E=1). Like a test build, it may open what is
 * for testing only (the tracker's demo sandbox); a production build never does.
 */
export const E2E_BUILD: boolean = import.meta.env?.VITE_E2E === "1";

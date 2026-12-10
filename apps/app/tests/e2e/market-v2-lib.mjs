// What the Marketplace v2 browser scripts share (market-v2-flows.mjs, market-v2-shots.mjs): the running harness's
// state (market-v2-serve.mjs), a signed-in page for one of its people, the listings' drawings served to the
// browser, and a photo store that isn't there stood in for (the harness has none): the upload handshake, the
// store's PUT and market.photoAdd are answered in the browser, the photo's row is written as the real check
// would leave it (approved), so the form's own code runs from the file picker to the listing.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { MARKET_STORE, serveMarketPhotos } from "./market-seed.mjs";

const APP_DIR = path.resolve(import.meta.dirname, "..", "..");
const WEB_DIR = path.resolve(APP_DIR, "..", "web");
const require = createRequire(import.meta.url);
export const { chromium } = require("playwright");
const pg = createRequire(path.join(WEB_DIR, "package.json"))("pg");

export const ROOT = path.resolve(APP_DIR, "..", "..");
export const state = JSON.parse(readFileSync(process.env.MARKET_V2_STATE ?? path.join(APP_DIR, "dist-shots-state.json"), "utf8"));
export const SIZES = {
  small: { width: 320, height: 640 }, phone375: { width: 375, height: 812 }, phone: { width: 390, height: 844 }, iphone: { width: 393, height: 852 },
  medium: { width: 700, height: 900 }, expanded: { width: 860, height: 1000 }, tablet: { width: 1024, height: 1366 }, large: { width: 1280, height: 800 }, wide: { width: 1600, height: 900 },
};

export async function connectDb() {
  const db = new pg.Client({ connectionString: state.dbUrl });
  await db.connect();
  return db;
}

/** The API as one of the people (for setting a scene up, and for checking what the server says). */
export async function call(method, p, who, body) {
  const r = await fetch(`${state.api}${p}`, { method, headers: { Authorization: `Bearer ${state.tokens[who].token}`, ...(body ? { "Content-Type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const json = await r.json().catch(() => ({}));
  return { status: r.status, json };
}

const cors = { "access-control-allow-origin": state.app, "access-control-allow-headers": "*", "access-control-allow-methods": "*", "access-control-allow-credentials": "true" };

/**
 * A context signed in as `who`. Options: size (a name of SIZES), scheme, lang, touch (a phone's touch screen),
 * nav ("legacy" for the old navigation; the build's own otherwise), reducedMotion, store (a db client: stands in
 * for the photo store, so photos can be added on the form).
 */
export async function contextAs(browser, who, { size = "phone", scheme = "light", lang = "en", touch = false, nav = null, reducedMotion = false, store = null } = {}) {
  const context = await browser.newContext({
    viewport: SIZES[size], colorScheme: scheme, deviceScaleFactor: 1, serviceWorkers: "block", hasTouch: touch, isMobile: touch,
    locale: lang === "vi" ? "vi-VN" : lang === "zh" ? "zh-CN" : "en-NZ", timezoneId: "Pacific/Auckland", reducedMotion: reducedMotion ? "reduce" : "no-preference",
  });
  await serveMarketPhotos(context);
  await context.addInitScript(([t, l, n]) => {
    if (!sessionStorage.getItem("e2e-seeded")) {
      localStorage.setItem("lp.token", t);
      localStorage.setItem("lp.lang", l);
      if (n) localStorage.setItem("luvallplay.navV2", n === "legacy" ? "0" : "1");
      sessionStorage.setItem("e2e-seeded", "1");
    }
  }, [state.tokens[who].token, lang, nav]);
  if (store) {
    // Each run's photos have their own addresses (a photo's address is unique in the database).
    const RUN = Date.now() % 1_000_000;
    let n = 0;
    await context.route(`${state.api}/market/me`, async (route) => {
      if (route.request().method() !== "GET") return route.fallback();
      const response = await route.fetch();
      return route.fulfill({ response, json: { ...(await response.json()), uploadMode: "token" } });
    });
    await context.route(`${state.api}/market/clubs/*/photos/upload`, (route) =>
      route.fulfill({ status: 200, headers: cors, json: { type: "blob.generate-client-token", clientToken: `vercel_blob_client_shots_${Buffer.from(JSON.stringify({ pathname: "x" })).toString("base64")}` } }));
    await context.route(/(vercel\.com\/api\/blob|\/\/blob\.vercel-storage\.com)/, async (route) => {
      if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
      const url = `${MARKET_STORE}/market-photos/${state.tokens[who].id}/${["racquet", "shoes", "bag", "tube", "grips", "racquet2", "racquet3", "shoes2", "racquet4", "racquet5"][n % 10]}-${RUN}${9000 + ++n}.svg`;
      // A slow store, so the form's progress can be seen.
      await new Promise((r) => setTimeout(r, Number(process.env.SLOW_UPLOAD_MS ?? 150)));
      return route.fulfill({ status: 200, headers: cors, json: { url, downloadUrl: url, pathname: new URL(url).pathname.slice(1), contentType: "image/svg+xml", contentDisposition: "inline" } });
    });
    await context.route(`${state.api}/market/clubs/*/photos`, async (route) => {
      if (route.request().method() !== "POST") return route.fallback();
      const { url } = route.request().postDataJSON();
      const id = (await store.query(`INSERT INTO player_photos (tenant_id, player_id, purpose, status, original_url, display_url, thumb_url, width, height, bytes) VALUES (1, $1, 'market', 'approved', $2, $2, $2, 1200, 1200, 2000) RETURNING id`, [state.tokens[who].id, url])).rows[0].id;
      return route.fulfill({ status: 200, headers: cors, json: { id: Number(id), status: "approved" } });
    });
  }
  return context;
}

/** Opens `address` and waits for the screen to be ready and quiet. */
export async function open(page, address, ready = "[data-screen]") {
  await page.goto(`${state.app}${address}`);
  await page.waitForSelector(ready, { timeout: 20_000 });
  await settle(page);
}

export async function settle(page) {
  await page.waitForLoadState("networkidle").catch(() => {});
  await page.waitForFunction(() => !document.querySelector('[aria-busy="true"]') && [...document.images].every((i) => i.complete || i.loading === "lazy"), null, { timeout: 8_000 }).catch(() => {});
  await page.waitForTimeout(350);
}

/** A PNG file's bytes (a small flat picture), for the form's file picker. */
export function png(seed = 0) {
  // 2×2 PNG; the seed changes one byte of text metadata only by name, the pixels are the same (the store is stood in for).
  const b64 = "iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGP8z8DAwMDAxMDAwMDAAAANHQEDasKb6QAAAABJRU5ErkJggg==";
  return { name: `photo-${seed}.png`, mimeType: "image/png", buffer: Buffer.from(b64, "base64") };
}

// States the seed doesn't have, as changes to what a context is answered (as restructure-shots.mjs does for its
// pictures): a membership payment that failed, a first visit, no play day, an empty Marketplace, a second club.
const answer = (body) => ({ status: 200, headers: { ...cors, "content-type": "application/json", "cache-control": "no-store" }, body: JSON.stringify(body) });
const meWith = (change) => async (context) => {
  await context.route(`${state.api}/clubs/three-wolves/me`, async (route) => {
    if (route.request().method() !== "GET") return route.fallback();
    const response = await route.fetch();
    return route.fulfill({ response, json: change(await response.json()) });
  });
};
export const scenes = {
  alert: meWith((m) => ({ ...m, membership: m.membership && { ...m.membership, status: "past_due" } })),
  welcome: meWith((m) => ({ ...m, welcome: true })),
  noDay: meWith((m) => ({ ...m, calendar: [], membership: null, join: { monthly: 4800, quarterly: 13000, days: ["friday"] } })),
  noMarket: async (context) => {
    await context.route(new RegExp(`^${state.api}/market/listings(\\?|$)`), (route) => (route.request().method() === "GET" ? route.fulfill(answer({ listings: [], next: null })) : route.fallback()));
  },
  secondClub: async (context) => {
    const base = await (await fetch(`${state.api}/clubs/three-wolves/config`)).json();
    const serve = (url, body) => context.route(url, (route) => (route.request().method() === "OPTIONS" ? route.fulfill({ status: 204, headers: cors }) : route.fulfill(answer(body))));
    const tuesdayIn = (weeks) => { const d = new Date(); d.setUTCDate(d.getUTCDate() + ((2 - d.getUTCDay() + 7) % 7 || 7) + 7 * weeks); return d.toISOString().slice(0, 10); };
    await context.route(`${state.api}/clubs`, async (route) => {
      if (route.request().method() === "OPTIONS") return route.fallback();
      const response = await route.fetch();
      const body = await response.json();
      body.clubs.push({ ...body.clubs[0], slug: "harbour-smash", name: "Harbour Smash", role: "member", canOpenAdmin: false });
      return route.fulfill({ response, json: body });
    });
    await serve(`${state.api}/clubs/harbour-smash/config`, { ...base, club: { ...base.club, slug: "harbour-smash", name: "Harbour Smash", currency: "AUD", country: "AU" }, modules: base.modules.filter((m) => m !== "arena"), theme: { ...base.theme, scheme: "test", artSet: "luvallplay", logoUrl: null, light: { ...base.theme.light, primary: "#7a1f3d", "on-primary": "#ffffff" }, dark: { ...base.theme.dark, primary: "#b0486a" } }, terms: { ...base.terms, visionName: "Smash Cam", localized: {} } });
    await context.route(`${state.api}/clubs/harbour-smash/me`, async (route) => {
      if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
      const mine = await (await fetch(`${state.api}/clubs/three-wolves/me`, { headers: { authorization: route.request().headers().authorization } })).json();
      const days = [0, 1, 2].map((w) => ({ date: tuesdayIn(w), startTime: `${tuesdayIn(w)}T05:30:00Z`, endTime: `${tuesdayIn(w)}T07:30:00Z`, location: "Harbour Hall", included: false, booked: false, absent: false, paused: false, closed: false, bookable: true, spots: 6 - w }));
      return route.fulfill(answer({ ...mine, membership: null, join: { monthly: 4000, quarterly: 11000, days: ["tuesday"] }, calendar: days, inbox: { unread: 1, latest: [] }, welcome: false }));
    });
    await serve(`${state.api}/clubs/harbour-smash/shop`, { products: [], orders: [], cash: false });
    await serve(`${state.api}/clubs/harbour-smash/me/photos`, { photos: [], uploadMode: null, perDay: 20 });
    await serve(`${state.api}/clubs/harbour-smash/player/stats`, { error: "not_found" });
  },
};

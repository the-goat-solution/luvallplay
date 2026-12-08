// The sunset plan's T4.1: from stage 4 the old members' API routes, which only
// the website's members' pages call, refuse every change with 410
// "moved_to_app" (lib/cutover-routes.ts, wired in proxy.ts). Reads still
// answer; the routes the public forms and the welcome email use stay open; the
// players' app API and admin are never touched.
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { closedToChanges, movedToAppBody } from "../lib/cutover-routes.ts";

const APP_DIR = new URL("../app", import.meta.url).pathname;

/** Every API route of the website, as its path ("/api/profile/photos/[id]"). */
function apiRoutes(): string[] {
  const out: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const full = join(dir, name);
      if (statSync(full).isDirectory()) walk(full);
      else if (name === "route.ts") out.push(`/${relative(APP_DIR, dir)}`);
    }
  };
  walk(join(APP_DIR, "api"));
  return out.sort();
}

// The list the owner can read: what closes at stage 4.
const CLOSED = [
  "/api/arena",
  "/api/arena/match-stats",
  "/api/arena/player/[id]",
  "/api/profile/absence",
  "/api/profile/avatar",
  "/api/profile/delete",
  "/api/profile/event",
  "/api/profile/export",
  "/api/profile/integrations/tokens",
  "/api/profile/integrations/tokens/[id]",
  "/api/profile/integrations/webhooks",
  "/api/profile/integrations/webhooks/[id]",
  "/api/profile/membership/action",
  "/api/profile/membership/billing",
  "/api/profile/membership/portal",
  "/api/profile/messages",
  "/api/profile/messages/[id]",
  "/api/profile/photos",
  "/api/profile/photos/[id]",
  "/api/profile/photos/upload",
  "/api/profile/privacy",
  "/api/profile/shop/order",
  "/api/profile/shop/order/[id]/cancel",
  "/api/profile/shop/order/[id]/confirm",
  "/api/wolf-vision/labels",
  "/api/wolf-vision/model",
  "/api/wolf-vision/pass",
  "/api/wolf-vision/players",
  "/api/wolf-vision/share",
];

describe("which routes close", () => {
  test("exactly the old members' routes; the public forms' two, the welcome email's link, the app API and admin stay open", () => {
    const sample = (route: string) => route.replace(/\[[^\]]+\]/g, "7");
    const closed = apiRoutes().filter((r) => closedToChanges(sample(r), "POST", 4));
    assert.deepEqual(closed, CLOSED);
    for (const open of ["/api/profile/me", "/api/profile/details", "/api/profile/leaderboard-optout"]) assert.equal(closedToChanges(open, "POST", 4), false, open);
    assert.ok(apiRoutes().filter((r) => r.startsWith("/api/v1/app") || r.startsWith("/api/admin")).every((r) => !closedToChanges(sample(r), "POST", 4)));
  });

  test("only from stage 4, and only changes: reads and preflights still answer", () => {
    for (const stage of [0, 1, 2, 3] as const) assert.equal(closedToChanges("/api/profile/avatar", "POST", stage), false, `stage ${stage}`);
    for (const method of ["POST", "PUT", "PATCH", "DELETE"]) assert.equal(closedToChanges("/api/profile/avatar", method, 4), true, method);
    for (const method of ["GET", "HEAD", "OPTIONS"]) assert.equal(closedToChanges("/api/profile/avatar", method, 4), false, method);
    assert.equal(closedToChanges("/api/profiles", "POST", 4), false, "a prefix is a whole path segment");
  });

  test("the answer says where to go, in both languages, and that nothing changed", () => {
    const body = movedToAppBody("https://app.luvallplay.com");
    assert.equal(body.error, "moved_to_app");
    assert.equal(body.app, "https://app.luvallplay.com");
    assert.match(body.message, /Luvallplay app.*https:\/\/app\.luvallplay\.com.*nothing was changed/);
    assert.match(body.message_vi, /ứng dụng Luvallplay/);
  });
});

describe("the proxy at stage 4", () => {
  const KEYS = ["PLAYER_APP_URL", "PLAYER_APP_STAGE", "POSTGRES_URL", "TENANT_ROUTING"] as const;
  const saved = Object.fromEntries(KEYS.map((k) => [k, process.env[k]]));
  before(() => {
    process.env.PLAYER_APP_URL = "https://app.luvallplay.example";
    delete process.env.POSTGRES_URL;
    delete process.env.TENANT_ROUTING;
  });
  after(() => {
    for (const k of KEYS) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
  });

  test("a change to an old route: 410 moved_to_app; a read, an open route and the app API pass through", async () => {
    const { NextRequest } = await import("next/server");
    const { proxy } = await import("../proxy.ts");
    process.env.PLAYER_APP_STAGE = "4";
    const res = await proxy(new NextRequest("https://club.example/api/profile/privacy", { method: "POST", body: "{}" }));
    assert.equal(res.status, 410);
    assert.equal((await res.json()).error, "moved_to_app");
    const pass = (r: Response) => r.headers.get("x-middleware-next") === "1";
    assert.ok(pass(await proxy(new NextRequest("https://club.example/api/profile/messages"))), "a read");
    assert.ok(pass(await proxy(new NextRequest("https://club.example/api/profile/details", { method: "POST", body: "{}" }))), "the public join form's");
    assert.ok(pass(await proxy(new NextRequest("https://club.example/api/v1/app/account/privacy", { method: "POST", body: "{}" }))), "the app API");
    process.env.PLAYER_APP_STAGE = "3";
    assert.ok(pass(await proxy(new NextRequest("https://club.example/api/profile/privacy", { method: "POST", body: "{}" }))), "stage 3: open");
  });
});

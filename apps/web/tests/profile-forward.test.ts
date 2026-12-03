// The sunset plan's T2.1: from stage 2 every /profile… page forwards to the
// same screen in the players' app (lib/cutover-routes.ts, wired in proxy.ts):
// through the handover with a website session cookie, to the app's sign-in
// (?next=) without; 307 for a read, 303 for a post; nothing below stage 2,
// and nothing outside /profile.
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { profileForward } from "../lib/cutover-routes.ts";

const APP = "https://app.luvallplay.example";
const req = (pathname: string, over: Partial<{ search: string; method: string; hasSessionCookie: boolean; appUrl: string | null }> = {}) => ({
  pathname,
  search: "",
  method: "GET",
  hasSessionCookie: true,
  appUrl: APP,
  ...over,
});

describe("the forward", () => {
  test("below stage 2, or without the app's address, the website's pages stay", () => {
    for (const stage of [0, 1] as const) assert.equal(profileForward(req("/profile"), stage), null);
    assert.equal(profileForward(req("/profile", { appUrl: null }), 2), null);
  });

  test("signed in on the website: the handover, on the same screen (the mapping, query values checked)", () => {
    const cases: [string, string, string][] = [
      ["/profile", "", "/app-handover?to=%2Fhome"],
      ["/profile", "?source=homescreen", "/app-handover?to=%2Fhome"],
      ["/profile", "?thread=41", "/app-handover?to=%2Finbox%2F41"],
      ["/profile", "?card=updated", "/app-handover?to=%2Fmembership%3Fcard%3Dupdated"],
      ["/profile/membership", "", "/app-handover?to=%2Fmembership"],
      ["/profile/settings", "", "/app-handover?to=%2Fsettings"],
      ["/profile/arena", "?join=AB12", "/app-handover?to=%2Farena%3Fjoin%3DAB12"],
      ["/profile/leaderboard", "?source=points&period=month&key=2026-12", "/app-handover?to=%2Fleaderboard%3Fsource%3Dpoints%26period%3Dmonth%26key%3D2026-12"],
      ["/profile/wolf-vision", "?wv_paid=day&session_id=cs_test_1", "/app-handover?to=%2Fvision%2Ftrack%3Fwv_paid%3Dday%26session_id%3Dcs_test_1"],
      ["/profile/wolf-vision/label", "", "/app-handover?to=%2Fvision%2Flabel"],
      ["/profile/anything-else", "?x=1", "/app-handover?to=%2Fhome"],
    ];
    for (const stage of [2, 3, 4] as const) {
      for (const [path, search, location] of cases) assert.deepEqual(profileForward(req(path, { search }), stage), { location, status: 307 }, `${stage} ${path}${search}`);
    }
  });

  test("signed out: straight to the app's sign-in, which opens that screen afterwards", () => {
    assert.deepEqual(profileForward(req("/profile", { hasSessionCookie: false }), 2), { location: `${APP}/signin`, status: 307 });
    assert.deepEqual(profileForward(req("/profile/membership", { hasSessionCookie: false }), 2), { location: `${APP}/signin?next=%2Fmembership`, status: 307 });
  });

  test("a post becomes a read of the new address (303); a read stays a read (307); never a permanent redirect", () => {
    assert.equal(profileForward(req("/profile/settings", { method: "POST" }), 2)?.status, 303);
    assert.equal(profileForward(req("/profile/settings", { method: "HEAD" }), 2)?.status, 307);
  });

  test("only /profile: admin, the public site, sign-in, renewal, casual play, the mini game and the API are left alone", () => {
    for (const path of ["/", "/admin", "/admin/players", "/login", "/renew-membership", "/casual-play", "/mini-game", "/api/profile/me", "/api/v1/app/clubs", "/profiles", "/app-handover"]) {
      assert.equal(profileForward(req(path), 4), null, path);
    }
  });
});

describe("the proxy", () => {
  const KEYS = ["PLAYER_APP_URL", "PLAYER_APP_STAGE", "POSTGRES_URL", "TENANT_ROUTING"] as const;
  const saved = Object.fromEntries(KEYS.map((k) => [k, process.env[k]]));
  before(() => {
    process.env.PLAYER_APP_URL = APP;
    delete process.env.POSTGRES_URL;
    delete process.env.TENANT_ROUTING;
  });
  after(() => {
    for (const k of KEYS) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
  });

  test("forwards /profile… at stage 2, before the sign-in check, uncached; below it, as before", async () => {
    const { NextRequest } = await import("next/server");
    const { proxy } = await import("../proxy.ts");
    process.env.PLAYER_APP_STAGE = "2";
    const res = await proxy(new NextRequest("https://club.example/profile/membership", { headers: { cookie: "tw_player=abc" } }));
    assert.equal(res.status, 307);
    assert.equal(res.headers.get("location"), "https://club.example/app-handover?to=%2Fmembership");
    assert.equal(res.headers.get("cache-control"), "no-store");
    const out = await proxy(new NextRequest("https://club.example/profile", { method: "POST" }));
    assert.equal(out.status, 303);
    assert.equal(out.headers.get("location"), `${APP}/signin`);
    process.env.PLAYER_APP_STAGE = "1";
    const stay = await proxy(new NextRequest("https://club.example/profile/membership"));
    assert.equal(stay.status, 307);
    assert.match(stay.headers.get("location") ?? "", /\/login\?next=%2Fprofile%2Fmembership$/, "signed out at stage 1: the website's sign-in, as today");
    const login = await proxy(new NextRequest("https://club.example/login"));
    assert.equal(login.headers.get("location"), null);
  });

  test("the forward is wired before the module and sign-in checks", () => {
    const src = readFileSync(new URL("../proxy.ts", import.meta.url), "utf8");
    const body = src.slice(src.indexOf("export async function proxy"));
    assert.ok(body.indexOf("forwardProfile(") < body.indexOf("moduleBlocking("));
    assert.ok(body.indexOf("forwardProfile(") < body.indexOf("guardProfile("));
  });
});

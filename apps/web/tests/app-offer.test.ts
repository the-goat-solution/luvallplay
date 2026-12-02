// Where the website offers the players' app (the sunset plan's T1.1, T1.2;
// lib/app-offer.ts): the members' banner by stage and "Not today", its
// "Open in the app" to the same screen, and the header's link by stage.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { BANNER_COOKIE, bannerHref, bannerShown, dismissCookie, headerAppLink, localDay } from "../lib/app-offer.ts";
import { DEFAULT_PUBLIC_CLUB, publicClub } from "../lib/club-public.ts";
import { DEFAULT_CLUB_CONFIG } from "../lib/club-config.ts";

const read = (f: string) => readFileSync(new URL(f, import.meta.url), "utf8");

describe("the members' banner", () => {
  test("shown from stage 1, not before; 'Not today' hides it on this device until midnight (a cookie the server reads)", () => {
    assert.equal(bannerShown(0, null), false);
    for (const stage of [1, 2, 3, 4] as const) assert.equal(bannerShown(stage, undefined), true, `stage ${stage}`);
    assert.equal(bannerShown(1, "2026-12-17"), false);
    assert.equal(BANNER_COOKIE, "lvp_app_banner");
    const evening = new Date(2026, 11, 17, 21, 30);
    assert.equal(dismissCookie(evening), "lvp_app_banner=2026-12-17; Path=/; Max-Age=9000; SameSite=Lax", "ends at the device's midnight: back the next day");
    assert.match(dismissCookie(new Date(2026, 11, 17, 23, 59, 50)), /Max-Age=60;/, "at least a minute");
    assert.equal(localDay(new Date(2026, 11, 5, 23, 59)), "2026-12-05");
  });

  test("'Open in the app' hands over to the same screen, # included where the server can't see it", () => {
    assert.equal(bannerHref("/profile", "", ""), "/app-handover?to=%2Fhome");
    assert.equal(bannerHref("/profile/membership", "", ""), "/app-handover?to=%2Fmembership");
    assert.equal(bannerHref("/profile", "?thread=41", ""), "/app-handover?to=%2Finbox%2F41");
    assert.equal(bannerHref("/profile/arena", "?tab=leaderboard", ""), "/app-handover?to=%2Fleaderboard");
    assert.equal(bannerHref("/profile", "", "#shop"), "/app-handover?to=%2Fshop");
    assert.equal(bannerHref("/profile/settings", "", "#shop"), "/app-handover?to=%2Fsettings");
  });

  test("it is on every members' page (the shell), decided on the server (no jump), and the browser adds the query and # when pressed", () => {
    const shell = read("../components/profile/ProfileShell.tsx");
    assert.match(shell, /appBanner && <AppBanner \/>/);
    const layout = read("../app/profile/layout.tsx");
    assert.match(layout, /bannerShown\(stage, jar\.get\(BANNER_COOKIE\)\?\.value\)/);
    const banner = read("../components/profile/AppBanner.tsx");
    assert.doesNotMatch(banner, /localStorage|useSyncExternalStore|useEffect/);
    assert.match(banner, /document\.cookie = dismissCookie\(\)/);
    assert.match(banner, /e\.currentTarget\.href = bannerHref\(pathname, window\.location\.search, window\.location\.hash\)/);
    assert.match(banner, /aria-labelledby/);
    assert.match(banner, /type="button"/);
  });
});

describe("the header's link", () => {
  test("none before stage 1; 'Get the app' at stage 1 with a store link; 'Open the app' (the handover) from stage 2", () => {
    assert.equal(headerAppLink(0, true), null);
    assert.deepEqual(headerAppLink(1, true), { href: "/#get-the-app", label: "getapp_label" });
    assert.deepEqual(headerAppLink(1, false), { href: "/app-handover?to=%2Fhome", label: "nav_open_app" });
    for (const stage of [2, 3, 4] as const) assert.deepEqual(headerAppLink(stage, true), { href: "/app-handover?to=%2Fhome", label: "nav_open_app" });
  });

  test("the stage reaches the browser through the club's public settings (0 by default)", () => {
    assert.deepEqual(DEFAULT_PUBLIC_CLUB.app, { stage: 0, url: null });
    assert.deepEqual(publicClub(DEFAULT_CLUB_CONFIG).app, { stage: 0, url: null });
    assert.deepEqual(publicClub(DEFAULT_CLUB_CONFIG, undefined, { stage: 2, url: "https://app.luvallplay.com" }).app, { stage: 2, url: "https://app.luvallplay.com" });
    assert.match(read("../app/layout.tsx"), /currentCutoverStage\(\)/);
    assert.match(read("../components/Navigation.tsx"), /headerAppLink\(club\.app\.stage/);
  });
});

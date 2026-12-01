// Where the website offers the players' app (the sunset plan's T1.1, T1.2;
// lib/app-offer.ts): the members' banner by stage and "Not today", its
// "Open in the app" to the same screen, and the header's link by stage.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { bannerHref, bannerShown, headerAppLink, localDay } from "../lib/app-offer.ts";
import { DEFAULT_PUBLIC_CLUB, publicClub } from "../lib/club-public.ts";
import { DEFAULT_CLUB_CONFIG } from "../lib/club-config.ts";

const read = (f: string) => readFileSync(new URL(f, import.meta.url), "utf8");

describe("the members' banner", () => {
  test("shown from stage 1, not before; 'Not today' hides it on this device for the day only", () => {
    assert.equal(bannerShown(0, null, "2026-12-17"), false);
    for (const stage of [1, 2, 3, 4] as const) assert.equal(bannerShown(stage, null, "2026-12-17"), true, `stage ${stage}`);
    assert.equal(bannerShown(1, "2026-12-17", "2026-12-17"), false);
    assert.equal(bannerShown(1, "2026-12-16", "2026-12-17"), true, "back the next day");
    assert.equal(bannerShown(1, "garbage", "2026-12-17"), true);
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

  test("it is on every members' page (the shell), in both languages, and only the browser decides to show it", () => {
    const shell = read("../components/profile/ProfileShell.tsx");
    assert.match(shell, /<AppBanner \/>/);
    const banner = read("../components/profile/AppBanner.tsx");
    assert.match(banner, /useSyncExternalStore\([\s\S]*serverNone/, "the server renders nothing (no hydration mismatch)");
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

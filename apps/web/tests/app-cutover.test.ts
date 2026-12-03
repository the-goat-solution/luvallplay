// The sunset plan's stage setting and the path mapping from the website's
// members' pages to the players' app (lib/app-cutover.ts;
// docs/superpowers/plans/2026-12-02-three-wolves-sunset.md,
// docs/plans/phase-4-cutover.md §6).
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { appScreenFor, cutoverStage, handoverHref, stageOverride } from "../lib/app-cutover.ts";
import { handoverScreen } from "../lib/app-handover.ts";

const APP = "https://app.luvallplay.example";

describe("cutover stage", () => {
  test("no app address (or a malformed one): stage 0, whatever the stage says", () => {
    assert.equal(cutoverStage({}), 0);
    assert.equal(cutoverStage({ PLAYER_APP_STAGE: "3" }), 0);
    assert.equal(cutoverStage({ PLAYER_APP_URL: "http://app.luvallplay.example", PLAYER_APP_STAGE: "3" }), 0);
    assert.equal(cutoverStage({ PLAYER_APP_URL: "not a url", PLAYER_APP_STAGE: "2" }), 0);
  });

  test("address set: the stored stage (the cutover job's), 0 when there is none", () => {
    assert.equal(cutoverStage({ PLAYER_APP_URL: APP }), 0);
    for (const stored of [0, 1, 2, 3, 4] as const) assert.equal(cutoverStage({ PLAYER_APP_URL: APP }, stored), stored);
  });

  test("the owner's PLAYER_APP_STAGE wins over the stored stage when it is exactly 0 to 4; anything else is ignored", () => {
    assert.equal(cutoverStage({ PLAYER_APP_URL: APP, PLAYER_APP_STAGE: "2" }, 3), 2);
    assert.equal(cutoverStage({ PLAYER_APP_URL: APP, PLAYER_APP_STAGE: " 3 " }, 1), 3);
    assert.equal(cutoverStage({ PLAYER_APP_URL: APP, PLAYER_APP_STAGE: "4" }), 4);
    assert.equal(cutoverStage({ PLAYER_APP_URL: APP, PLAYER_APP_STAGE: "0" }, 3), 0, "0 undoes everything by hand");
    assert.equal(stageOverride({ PLAYER_APP_STAGE: "1" }), 1);
    for (const s of [undefined, "", "5", "-2", "2.5", "two", "02", "auto"]) {
      assert.equal(stageOverride({ PLAYER_APP_STAGE: s }), null, `stage ${JSON.stringify(s)}`);
      assert.equal(cutoverStage({ PLAYER_APP_URL: APP, PLAYER_APP_STAGE: s }, 2), 2, `stage ${JSON.stringify(s)}`);
    }
  });
});

describe("website members' page → app screen", () => {
  const cases: [string, string, string][] = [
    ["/profile", "", "/home"],
    ["/profile/", "", "/home"],
    ["/profile", "?source=homescreen", "/home"],
    ["/profile", "?thread=41", "/inbox/41"],
    ["/profile", "?thread=41&club=x", "/inbox/41"],
    ["/profile", "?inbox=1", "/inbox"],
    ["/profile", "?card=updated", "/membership?card=updated"],
    ["/profile/membership", "", "/membership"],
    ["/profile/account", "", "/home"],
    ["/profile/me", "", "/home"],
    ["/profile/settings", "", "/settings"],
    ["/profile/player", "", "/player"],
    ["/profile/arena", "", "/arena"],
    ["/profile/arena", "?join=AB12", "/arena?join=AB12"],
    ["/profile/arena", "?vs=17", "/arena?vs=17"],
    ["/profile/arena", "?tab=leaderboard", "/leaderboard"],
    ["/profile/arena", "?tab=ranks", "/player"],
    ["/profile/leaderboard", "", "/leaderboard"],
    ["/profile/leaderboard", "?source=challenges&period=year&key=2025", "/leaderboard?source=challenges&period=year&key=2025"],
    ["/profile/leaderboard", "?hidden=1", "/leaderboard"],
    ["/profile/wolf-vision", "", "/vision/track"],
    ["/profile/wolf-vision", "?challenge=9", "/vision/track?challenge=9"],
    ["/profile/wolf-vision", "?challenge=9&wv_paid=live&session_id=cs_test_a1B2", "/vision/track?challenge=9&wv_paid=live&session_id=cs_test_a1B2"],
    ["/profile/wolf-vision", "?demo=1", "/vision/track?demo=1"],
    ["/profile/wolf-vision/label", "", "/vision/label"],
    ["/profile/something-new", "", "/home"],
  ];
  for (const [path, search, want] of cases) {
    test(`${path}${search} → ${want}`, () => assert.equal(appScreenFor(path, search), want));
  }

  test("values of the wrong shape are dropped, never passed on", () => {
    assert.equal(appScreenFor("/profile", "?thread=41%2F..%2Fadmin"), "/home");
    assert.equal(appScreenFor("/profile", "?thread=0"), "/home");
    assert.equal(appScreenFor("/profile/arena", "?join=%3Cscript%3E"), "/arena");
    assert.equal(appScreenFor("/profile/arena", "?vs=-1"), "/arena");
    assert.equal(appScreenFor("/profile/leaderboard", "?source=%2F%2Fevil.example&key=x"), "/leaderboard");
    assert.equal(appScreenFor("/profile/wolf-vision", "?session_id=https%3A%2F%2Fevil.example&demo=yes"), "/vision/track");
  });

  test("every mapped screen passes the handover's own safe-path rule unchanged", () => {
    for (const [path, search, want] of cases) assert.equal(handoverScreen(appScreenFor(path, search)), want);
  });

  test("the handover address carries the screen encoded", () => {
    assert.equal(handoverHref("/arena?join=AB12"), "/app-handover?to=%2Farena%3Fjoin%3DAB12");
    assert.equal(new URL(handoverHref("/inbox/41"), "https://club.example").searchParams.get("to"), "/inbox/41");
  });
});

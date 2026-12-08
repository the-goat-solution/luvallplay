// Back on every screen that isn't a tab or Home, which screens wear Luvallplay's look with one club, the club's sport
// mark, and which touch screens keep the system's own scrolling (lib/nav.ts, lib/sport.ts, lib/pull.ts).
import { test, describe } from "node:test";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { backTarget, isFocusPath, isGenericPath, TABS } from "../src/lib/nav.ts";
import { clubSportIcon, sportIcon } from "../src/lib/sport.ts";
import { appleTouch } from "../src/lib/pull.ts";

describe("back", () => {
  test("every screen outside the tabs has a way back, and it leads somewhere that has none further than Home", () => {
    const screens = ["/community", "/community/join", "/community/rules", "/community/people/abc", "/community/posts/12", "/shop", "/calendar", "/day/2026-12-04", "/inbox", "/inbox/new", "/inbox/7", "/profile", "/membership", "/family", "/welcome", "/vision/track", "/vision/label"];
    for (const p of screens) {
      const b = backTarget(p);
      assert.ok(b, p);
      assert.notEqual(b.to, p, `${p} doesn't lead to itself`);
      // Following the parents always ends at a tab or Home.
      let at: string = b.to;
      for (let hops = 0; hops < 5 && backTarget(at); hops++) at = backTarget(at)!.to;
      assert.ok(at === "/home" || TABS.some((t) => t.path === at), `${p} ends at ${at}`);
    }
  });
  test("tabs, Home and unknown addresses have no back", () => {
    for (const p of ["/home", "/player", "/arena", "/leaderboard", "/vision", "/", "/signin", "/communityx", "/inbox/1/2"]) assert.equal(backTarget(p), null, p);
  });
  test("a trailing slash is the same screen", () => {
    assert.equal(backTarget("/community/")?.to, "/home");
  });
  test("a post, a person, the rules and joining go back to the feed; the feed goes Home", () => {
    for (const p of ["/community/posts/3", "/community/people/x", "/community/rules", "/community/join"]) assert.equal(backTarget(p)?.to, "/community");
    assert.equal(backTarget("/community")?.to, "/home");
  });
});

describe("the person's own screens", () => {
  test("profile, settings, messages and the club feed are Luvallplay's; the club's own pages are the club's", () => {
    for (const p of ["/profile", "/settings", "/inbox", "/inbox/4", "/community", "/community/posts/1", "/welcome"]) assert.equal(isGenericPath(p), true, p);
    for (const p of ["/home", "/player", "/arena", "/shop", "/membership", "/family", "/inboxes", "/profiles"]) assert.equal(isGenericPath(p), false, p);
  });
});

describe("a club's sport mark", () => {
  test("each sport with a scoring pack has a picture", () => {
    for (const s of ["badminton", "pickleball", "table-tennis", "squash", "volleyball", "tennis", "futsal", "football", "basketball"]) assert.ok(sportIcon(s), s);
  });
  test("names are read loosely, and an unknown sport has none", () => {
    assert.equal(sportIcon(" Table Tennis "), "table-tennis");
    assert.equal(sportIcon("table_tennis"), "table-tennis");
    assert.equal(sportIcon("curling"), null);
  });
  test("a club's mark is its first sport the app can draw", () => {
    assert.equal(clubSportIcon(["curling", "squash", "badminton"]), "squash");
    assert.equal(clubSportIcon([]), null);
    assert.equal(clubSportIcon(undefined), null);
  });
});

describe("scrolling", () => {
  test("iPhones and iPads, and an iPad that says it is a Mac, keep the system's scrolling; Android and desktops don't", () => {
    assert.equal(appleTouch("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)", "iPhone", 5), true);
    assert.equal(appleTouch("Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X)", "iPad", 5), true);
    assert.equal(appleTouch("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", "MacIntel", 5), true);
    assert.equal(appleTouch("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", "MacIntel", 0), false);
    assert.equal(appleTouch("Mozilla/5.0 (Linux; Android 15)", "Linux armv8l", 5), false);
  });
});

describe("the pages the top buttons open", () => {
  test("Messages, My profile and Settings are pages of their own; tabs, Home and the rest are not", () => {
    for (const p of ["/inbox", "/inbox/4", "/inbox/new", "/profile", "/settings", "/membership", "/family", "/shop", "/calendar", "/day/2026-12-04"]) assert.equal(isFocusPath(p), true, p);
    for (const p of ["/home", "/player", "/arena", "/community", "/community/rules", "/vision/track", "/profiles", "/inboxes", "/shopping", "/day", "/day/1/2", "/calendars"]) assert.equal(isFocusPath(p), false, p);
  });
});

describe("whose font", () => {
  const css = readFileSync(new URL("../src/styles/app.css", import.meta.url), "utf8");
  test("a club's faces are worn only by the club's own surfaces: its name, hero, badge, tag and stage", () => {
    const uses = css.split("\n").filter((l) => l.includes("--club-font"));
    assert.equal(uses.length, 2, "only the one rule that hands them to the club's surfaces reads them");
    const rule = css.match(/([^{}]*)\{\s*--font-display: var\(--club-font-display/)?.[1] ?? "";
    for (const sel of [".shell-head .club-name", ".hero", ".stage", ".club-tag", ".club-badge"]) assert.ok(rule.includes(sel), sel);
    for (const generic of [".card", ".button", ".tab", ".shell {", "body", ".page-title", ".greeting"]) assert.ok(!rule.includes(generic), `${generic} stays Luvallplay's`);
  });
});

describe("Compete's switcher (Arena | Leaderboard)", () => {
  test("on a phone it takes the whole width below the system's buttons: the narrow rule is a media query, because the switcher sits outside the .screen container", () => {
    const css = readFileSync(new URL("../src/styles/app.css", import.meta.url), "utf8");
    const rule = css.match(/@media \(max-width: 30rem\) \{\s*\.shell\[data-native-top="overlap"\] \.compete-bar \{([^}]*)\}/);
    assert.ok(rule, "a media rule for .compete-bar on a narrow window");
    assert.match(rule[1], /padding-inline-end: 0/);
    assert.match(rule[1], /margin-top: var\(--native-bar-h/);
    // The container rule beside it never matched: .compete-bar is not inside a `screen` container (Shell.tsx CompeteBar).
    assert.doesNotMatch(css, /@container screen[^{]*\{[^}]*\.compete-bar \{[^}]*padding-inline-end: 0/);
  });
});

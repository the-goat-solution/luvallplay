// The new navigation (build sheet N0), behind its flag: the flag itself, which tabs show, where every address of
// today's navigation goes, the club page's sections, Back, and the club page's small rules (lib/nav-flag.ts,
// lib/nav-v2.ts, screens/club/club-page.ts). With the flag off nothing here is used: tests/screens-nav.test.ts and the
// others keep today's navigation as it is.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { navV2From, NAV_V2_KEY } from "../src/lib/nav-flag.ts";
import {
  backTargetV2,
  clubOfPath,
  clubSections,
  isFocusPathV2,
  sectionOfPath,
  tabV2ForPath,
  TABS_V2,
  titleKeyForPathV2,
  visibleTabsV2,
} from "../src/lib/nav-v2.ts";
import { shortcutV2 } from "../src/lib/home.ts";
import { MOVED_PATHS, oldRouteFor, redirectV2, type ClubPicker } from "../src/lib/nav-v2-moves.ts";
import { spaceClub } from "../src/lib/nav.ts";
import { clubSportName, clubWebsite, coverAltOf, coverOf, clubCountryName } from "../src/screens/club/club-page.ts";

describe("the flag", () => {
  test("off by default; the build turns it on with VITE_NAV_V2=1", () => {
    assert.equal(navV2From(undefined, null), false);
    assert.equal(navV2From("", null), false);
    assert.equal(navV2From("0", null), false);
    assert.equal(navV2From("true", null), false);
    assert.equal(navV2From("1", null), true);
  });
  test("the device's override wins either way; anything else leaves it to the build", () => {
    assert.equal(navV2From(undefined, "1"), true);
    assert.equal(navV2From("1", "0"), false);
    assert.equal(navV2From("1", "yes"), true);
    assert.equal(navV2From(undefined, "yes"), false);
    assert.equal(NAV_V2_KEY, "luvallplay.navV2");
  });
});

const ids = (mods: (readonly string[] | null)[]) => visibleTabsV2(mods).map((t) => t.id);

describe("tabs", () => {
  test("five at most, in order: Home, Community, Clubs, Compete, Me", () => {
    assert.deepEqual(TABS_V2.map((t) => t.id), ["home", "community", "clubs", "compete", "me"]);
    assert.deepEqual(ids([["social", "arena"]]), ["home", "community", "clubs", "compete", "me"]);
  });
  test("no club: Home, Clubs (to find one) and Me", () => {
    assert.deepEqual(ids([]), ["home", "clubs", "me"]);
  });
  test("one club: Community only with Social on, Compete only with the Arena on", () => {
    assert.deepEqual(ids([[]]), ["home", "clubs", "me"]);
    assert.deepEqual(ids([["social"]]), ["home", "community", "clubs", "me"]);
    assert.deepEqual(ids([["arena"]]), ["home", "clubs", "compete", "me"]);
    assert.deepEqual(ids([["shop", "vision", "polls"]]), ["home", "clubs", "me"]);
  });
  test("several clubs: a tab shows when any club has its module", () => {
    assert.deepEqual(ids([["shop"], ["arena"]]), ["home", "clubs", "compete", "me"]);
    assert.deepEqual(ids([["social"], []]), ["home", "community", "clubs", "me"]);
    // Community holds the Marketplace too (its second tab): a club with only that still gets the tab.
    assert.deepEqual(ids([["marketplace"]]), ["home", "community", "clubs", "me"]);
    assert.deepEqual(ids([["shop"], ["marketplace", "arena"]]), ["home", "community", "clubs", "compete", "me"]);
    assert.deepEqual(ids([["social"], ["arena"]]), ["home", "community", "clubs", "compete", "me"]);
  });
  test("a club still loading counts as off, so a tab never flashes up and goes", () => {
    assert.deepEqual(ids([null]), ["home", "clubs", "me"]);
    assert.deepEqual(ids([null, ["arena"]]), ["home", "clubs", "compete", "me"]);
  });
  test("the tab each screen belongs to", () => {
    const at = (p: string) => tabV2ForPath(p)?.id ?? null;
    assert.equal(at("/home"), "home");
    assert.equal(at("/community"), "community");
    assert.equal(at("/community/posts/3"), "community");
    assert.equal(at("/clubs"), "clubs");
    assert.equal(at("/clubs/find"), "clubs");
    assert.equal(at("/c/three-wolves"), "clubs");
    assert.equal(at("/c/three-wolves/day/2026-12-04"), "clubs");
    assert.equal(at("/arena"), "compete");
    assert.equal(at("/leaderboard"), "compete");
    assert.equal(at("/compete"), "compete");
    assert.equal(at("/me"), "me");
    assert.equal(at("/inbox"), null);
    assert.equal(at("/c/Bad_Slug"), null);
  });
});

// The routes of the app (router.tsx): today's under the shell, and the club page's under /c/$club.
const router = readFileSync(new URL("../src/router.tsx", import.meta.url), "utf8");
const shellPaths = [...router.matchAll(/getParentRoute: \(\) => shell,\s*path: "([^"]+)"/g)].map((m) => m[1]);
const clubPaths = [...router.matchAll(/inClub\("([^"]+)"/g)].map((m) => `/c/$club/${m[1]}`);
const routes = [...shellPaths, "/c/$club", ...clubPaths, "/signin", "/handover", "/"];
const pattern = (route: string) => new RegExp(`^${route.replace(/\$[a-z]+/g, "[^/]+")}$`);
const routeOf = (href: string) => routes.find((r) => pattern(r).test(href.split(/[?#]/)[0])) ?? null;
const sample = (route: string) => route.replace("$date", "2026-12-04").replace("$id", "7").replace("$club", "three-wolves");

const pickFirst: ClubPicker = (module, explicit) => explicit ?? (module === "juniors" ? null : "three-wolves");

describe("old addresses (deep links, push and email links, store links)", () => {
  test("the routes are where this test reads them", () => {
    assert.ok(shellPaths.length > 25, `${shellPaths.length} shell routes`);
    assert.ok(clubPaths.includes("/c/$club/play") && clubPaths.includes("/c/$club/day/$date"));
    for (const r of ["/clubs", "/clubs/find", "/community/clubs/$club", "/compete", "/me"]) assert.ok(shellPaths.includes(r), r);
  });
  test("every route of today's navigation still opens a screen with the new one: it stays, or moves to a route that exists", () => {
    const today = shellPaths.filter((r) => !["/clubs", "/clubs/find", "/community/clubs/$club", "/compete"].includes(r));
    for (const route of today) {
      const href = sample(route);
      const to = redirectV2(href, {}, "", pickFirst);
      if (to === null) {
        assert.ok(!(MOVED_PATHS as readonly string[]).includes(route), `${route} is listed as moved but stays`);
        continue;
      }
      assert.ok((MOVED_PATHS as readonly string[]).includes(route), `${route} moves but isn't listed`);
      assert.ok(routeOf(to), `${route} → ${to}, which is no route`);
    }
    // And the list of moved addresses is exactly the routes that move.
    for (const m of MOVED_PATHS) assert.ok(shellPaths.includes(m), `${m} is a route`);
  });
  test("each moved address lands where its screen now is, for the right club", () => {
    const go = (p: string, search: Record<string, unknown> = {}, hash = "") => redirectV2(p, search, hash, pickFirst);
    assert.equal(go("/profile"), "/me");
    assert.equal(go("/profile", {}, "blocked-people"), "/me#blocked-people");
    assert.equal(go("/settings"), "/me#settings");
    assert.equal(go("/player"), "/me/stats", "My stats is a page of its own, opened from Me");
    assert.equal(go("/membership", { card: "updated" }), "/c/three-wolves/about?card=updated");
    assert.equal(go("/calendar"), "/c/three-wolves/play");
    assert.equal(go("/polls"), "/c/three-wolves/polls");
    assert.equal(go("/polls/new"), "/c/three-wolves/polls/new");
    assert.equal(go("/polls/12"), "/c/three-wolves/polls/12");
    assert.equal(go("/vision", { challenge: 4 }), "/c/three-wolves/vision?challenge=4");
    assert.equal(go("/vision/track"), "/c/three-wolves/vision/track");
    assert.equal(go("/vision/label"), "/c/three-wolves/vision/label");
    // ?club= says whose: it wins, and leaves the address (the club is in the path now).
    assert.equal(go("/day/2026-12-04", { club: "north-shore" }), "/c/north-shore/day/2026-12-04");
    assert.equal(go("/shop", { club: "north-shore" }, "product-3"), "/c/north-shore/shop#product-3");
    assert.equal(go("/shop", { club: "Not A Slug" }), "/c/three-wolves/shop");
    // No club has the screen: the Clubs tab.
    assert.equal(go("/family"), "/clubs");
  });
  test("the screens that stay: tabs, the inbox, Community, the Marketplace, welcome", () => {
    for (const p of ["/home", "/me", "/arena", "/leaderboard", "/compete", "/inbox", "/inbox/new", "/inbox/3", "/community", "/community/posts/3", "/market", "/market/new", "/welcome"]) {
      assert.equal(redirectV2(p, {}, "", pickFirst), null, p);
    }
  });
  test("the club an old address means: its own, else the last club when it has the screen, else the first that does (lib/nav.ts spaceClub)", () => {
    const clubs = [{ slug: "a" }, { slug: "b" }, { slug: "c" }];
    const mods: Record<string, string[]> = { a: ["shop"], b: ["vision", "shop"], c: ["polls"] };
    const pick = (module: string | null, chosen: string | null) => spaceClub(clubs, (c) => mods[c.slug], chosen, module)?.slug ?? null;
    assert.equal(pick("vision", "a"), "b");
    assert.equal(pick("shop", "b"), "b");
    assert.equal(pick("shop", null), "a");
    assert.equal(pick("juniors", "a"), null);
    assert.equal(pick(null, "c"), "c");
  });
  test("with the flag off, a new address opens today's screen that shows the same, for its club", () => {
    assert.deepEqual(oldRouteFor("/c/tw/play"), { href: "/calendar", club: "tw" });
    assert.deepEqual(oldRouteFor("/c/tw/shop"), { href: "/shop?club=tw", club: "tw" });
    assert.deepEqual(oldRouteFor("/c/tw/about"), { href: "/membership", club: "tw" });
    assert.deepEqual(oldRouteFor("/c/tw/day/2026-12-04"), { href: "/day/2026-12-04?club=tw", club: "tw" });
    assert.deepEqual(oldRouteFor("/c/tw/polls/9"), { href: "/polls/9", club: "tw" });
    assert.deepEqual(oldRouteFor("/c/tw/vision", { challenge: 2 }), { href: "/vision?challenge=2", club: "tw" });
    assert.deepEqual(oldRouteFor("/compete"), { href: "/arena", club: null });
    assert.deepEqual(oldRouteFor("/clubs"), { href: "/home", club: null });
    assert.deepEqual(oldRouteFor("/community/clubs/tw"), { href: "/community", club: null });
    // The invite link itself is the same address in both: it isn't moved.
    assert.equal(oldRouteFor("/c/tw"), null);
    // Each answer is a route of today's navigation.
    for (const r of clubPaths) {
      const old = oldRouteFor(sample(r));
      assert.ok(old && routeOf(old.href), `${r} → ${old?.href}`);
    }
  });
});

describe("the club page", () => {
  test("the club is the address's", () => {
    assert.equal(clubOfPath("/c/three-wolves"), "three-wolves");
    assert.equal(clubOfPath("/c/three-wolves/"), "three-wolves");
    assert.equal(clubOfPath("/c/three-wolves/day/2026-12-04"), "three-wolves");
    assert.equal(clubOfPath("/clubs"), null);
    assert.equal(clubOfPath("/c/"), null);
  });
  test("a section the club lacks isn't there; Play and Membership always are, in that order; no Posts", () => {
    assert.deepEqual(clubSections([]).map((s) => s.id), ["play", "about"]);
    assert.deepEqual(clubSections([]).map((s) => s.label), ["club_play", "mem_title"]);
    assert.deepEqual(clubSections(["social", "shop", "vision", "arena"]).map((s) => s.id), ["play", "about", "shop", "vision"]);
    assert.deepEqual(clubSections(["shop"]).map((s) => s.id), ["play", "about", "shop"]);
  });
  test("which section an address shows; a page inside one is none", () => {
    assert.equal(sectionOfPath("/c/tw"), "play");
    assert.equal(sectionOfPath("/c/tw/play"), "play");
    assert.equal(sectionOfPath("/c/tw/about/"), "about");
    assert.equal(sectionOfPath("/c/tw/vision"), "vision");
    assert.equal(sectionOfPath("/c/tw/day/2026-12-04"), null);
    assert.equal(sectionOfPath("/c/tw/vision/track"), null);
    assert.equal(sectionOfPath("/play"), null);
  });
  test("Back: none on tabs; a club page and its sections lead to the Clubs tab", () => {
    for (const p of ["/home", "/community", "/clubs", "/compete", "/arena", "/leaderboard", "/me"]) assert.equal(backTargetV2(p), null, p);
    assert.deepEqual(backTargetV2("/c/tw"), { to: "/clubs", parent: "nav_clubs" });
    assert.deepEqual(backTargetV2("/c/tw/play"), { to: "/clubs", parent: "nav_clubs" });
    assert.deepEqual(backTargetV2("/community/clubs/tw"), { to: "/community", parent: "nav_community" });
    assert.deepEqual(backTargetV2("/c/tw/shop"), { to: "/clubs", parent: "nav_clubs" });
    assert.deepEqual(backTargetV2("/c/tw/day/2026-12-04"), { to: "/c/tw/play", parent: "club_play" });
    assert.deepEqual(backTargetV2("/c/tw/polls"), { to: "/c/tw/play", parent: "club_play" });
    assert.deepEqual(backTargetV2("/c/tw/polls/3"), { to: "/c/tw/polls", parent: "polls_title" });
    assert.deepEqual(backTargetV2("/c/tw/vision/track"), { to: "/c/tw/vision", parent: "club_vision" });
    assert.deepEqual(backTargetV2("/c/tw/family"), { to: "/me", parent: "nav_me" });
    assert.deepEqual(backTargetV2("/c/tw/history"), { to: "/me/stats", parent: "nav_stats" }, "the history opens from My stats");
    assert.deepEqual(backTargetV2("/c/tw/photos"), { to: "/me", parent: "nav_me" });
    assert.deepEqual(backTargetV2("/clubs/find"), { to: "/clubs", parent: "nav_clubs" });
    assert.deepEqual(backTargetV2("/inbox/4"), { to: "/inbox", parent: "ann_title" });
    assert.deepEqual(backTargetV2("/settings"), { to: "/me", parent: "nav_me" });
    assert.deepEqual(backTargetV2("/me/stats"), { to: "/me", parent: "nav_me" });
    // The Marketplace is Community's second tab: no Back on it; its pages lead back to it.
    assert.equal(backTargetV2("/market"), null);
    assert.deepEqual(backTargetV2("/market/mine"), { to: "/market", parent: "nav_market" });
    assert.deepEqual(backTargetV2("/market/12"), { to: "/market", parent: "nav_market" });
    assert.deepEqual(backTargetV2("/community/posts/4"), { to: "/community", parent: "nav_community" });
  });
  test("every screen that isn't a tab has a way back that ends at a tab", () => {
    const tabs = TABS_V2.map((t) => t.path as string);
    for (const p of ["/c/tw/day/2026-12-04", "/c/tw/polls/new", "/c/tw/polls/3", "/c/tw/vision/label", "/c/tw/family", "/c/tw/history", "/c/tw/photos", "/clubs/find", "/inbox", "/inbox/2", "/community/rules", "/community/clubs/tw", "/welcome"]) {
      let at = p;
      for (let hops = 0; hops < 5 && backTargetV2(at); hops++) at = backTargetV2(at)!.to;
      assert.ok(tabs.includes(at), `${p} ends at ${at}`);
    }
  });
  test("pages of their own; titles", () => {
    for (const p of ["/inbox", "/inbox/3", "/c/tw/day/2026-12-04", "/c/tw/polls", "/c/tw/polls/4", "/c/tw/family", "/c/tw/history", "/c/tw/photos", "/settings", "/welcome"]) assert.equal(isFocusPathV2(p), true, p);
    for (const p of ["/home", "/me", "/c/tw", "/c/tw/play", "/c/tw/vision/track", "/clubs/find"]) assert.equal(isFocusPathV2(p), false, p);
    assert.equal(titleKeyForPathV2("/me"), "nav_me");
    assert.equal(titleKeyForPathV2("/c/tw/history"), "pl_history_title");
    assert.equal(titleKeyForPathV2("/c/tw/photos"), "ph_title");
    assert.equal(titleKeyForPathV2("/c/tw/play"), "club_play");
    assert.equal(titleKeyForPathV2("/c/tw"), "club_play");
    assert.equal(titleKeyForPathV2("/arena"), "nav_compete");
    assert.equal(titleKeyForPathV2("/c/tw/day/2026-12-04"), "day_title");
  });
  test("Home's shortcuts lead into the club's page; Messages goes (the bell)", () => {
    assert.equal(shortcutV2("/membership", "tw"), "/c/tw/about");
    assert.equal(shortcutV2("/shop", "tw"), "/c/tw/shop");
    assert.equal(shortcutV2("/polls", "tw"), "/c/tw/polls");
    assert.equal(shortcutV2("/inbox", "tw"), null);
    assert.equal(shortcutV2("/shop", null), null);
  });
  test("the cover: an https picture from the config, else none (the court-line fallback)", () => {
    const config = (theme: object, club: object = {}) => ({ theme, club });
    assert.equal(coverOf(null), null);
    assert.equal(coverOf(config({})), null);
    assert.equal(coverOf(config({ coverUrl: "https://cdn.example/c.webp" })), "https://cdn.example/c.webp");
    assert.equal(coverOf(config({}, { coverUrl: "https://cdn.example/d.webp" })), "https://cdn.example/d.webp");
    assert.equal(coverOf(config({ coverUrl: "http://cdn.example/c.webp" })), null);
    assert.equal(coverOf(config({ coverUrl: "javascript:alert(1)" })), null);
    assert.equal(coverOf(config({ coverUrl: "https://x/a.png) , url(https://y" })), null);
  });
  test("the cover's alt text is the admin's words, and only with a cover", () => {
    const config = (theme: object) => ({ theme, club: {} });
    assert.equal(coverAltOf(null), "");
    assert.equal(coverAltOf(config({ coverAlt: "Players on court 3" })), "", "words with no picture say nothing");
    assert.equal(coverAltOf(config({ coverUrl: "https://cdn.example/c.webp" })), "", "a picture with no words is decorative");
    assert.equal(coverAltOf(config({ coverUrl: "https://cdn.example/c.webp", coverAlt: "  Players on court 3 " })), "Players on court 3");
    assert.equal(coverAltOf(config({ coverUrl: "https://cdn.example/c.webp", coverAlt: "x".repeat(300) })).length, 140);
    assert.equal(coverAltOf(config({ coverUrl: "https://cdn.example/c.webp", coverAlt: 5 })), "");
  });
  test("the club's sport in words, for a known club only", () => {
    assert.equal(clubSportName(["badminton"], "en"), "Badminton");
    assert.equal(clubSportName(["curling", "Table Tennis"], "vi"), "Bóng bàn");
    assert.equal(clubSportName([], "en"), null);
  });
});

test("where a club plays is its country's name; the server's region code is never shown", () => {
  assert.equal(clubCountryName("NZ", "en"), "New Zealand");
  assert.equal(clubCountryName("VN", "vi"), "Việt Nam");
  assert.equal(clubCountryName("", "en"), null);
  assert.equal(clubCountryName("not a code", "en"), null);
});

test("the header's website button: an https address only, else no button", () => {
  assert.equal(clubWebsite("https://threewolves.example/"), "https://threewolves.example/");
  assert.equal(clubWebsite(" https://threewolves.example "), "https://threewolves.example/");
  assert.equal(clubWebsite("http://localhost:3000"), null);
  assert.equal(clubWebsite("javascript:alert(1)"), null);
  assert.equal(clubWebsite("not a url"), null);
  assert.equal(clubWebsite(null), null);
  assert.equal(clubWebsite(undefined), null);
});

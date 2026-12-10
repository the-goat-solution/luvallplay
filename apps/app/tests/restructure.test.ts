// The app restructure's pure parts (docs/design/app-restructure): tabs (src/lib/tabs.ts), Community's two tabs
// (src/lib/hub.ts), Home's highlights and a person's own listings (the social and market logic), where the
// Marketplace and My stats sit in the new navigation (src/lib/nav-v2.ts), and the words (the `hub` namespace).
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { hub, type HubKey } from "@luvallplay/i18n/hub";
import { app } from "@luvallplay/i18n/app";
import { zhNs } from "@luvallplay/i18n/app-zh";
import { stepTab, tabOf, tabSearch } from "../src/lib/tabs.ts";
import { hubTabs } from "../src/lib/hub.ts";
import { backLabelV2, isFocusPathV2, tabV2ForPath, titleKeyForPathV2 } from "../src/lib/nav-v2.ts";
import { oldRouteFor } from "../src/lib/nav-v2-moves.ts";
import { highlightPosts } from "../src/screens/social/logic.ts";
import { groupMine, highlightListings } from "../src/screens/market/logic.ts";

describe("tabs", () => {
  const ids = ["overview", "posts", "listings"] as const;
  test("the arrow keys move to the next and the one before, round the ends; Home and End jump", () => {
    assert.equal(stepTab(ids, "overview", "ArrowRight"), "posts");
    assert.equal(stepTab(ids, "listings", "ArrowRight"), "overview");
    assert.equal(stepTab(ids, "overview", "ArrowLeft"), "listings");
    assert.equal(stepTab(ids, "posts", "ArrowDown"), "listings");
    assert.equal(stepTab(ids, "posts", "ArrowUp"), "overview");
    assert.equal(stepTab(ids, "posts", "Home"), "overview");
    assert.equal(stepTab(ids, "posts", "End"), "listings");
  });
  test("any other key is left alone, and so is a lone tab", () => {
    assert.equal(stepTab(ids, "posts", "Tab"), null);
    assert.equal(stepTab(ids, "posts", "Enter"), null);
    assert.equal(stepTab(["posts"], "posts", "ArrowRight"), null);
    assert.equal(stepTab(ids, "gone" as "posts", "ArrowRight"), null);
  });
  test("the tab an address asks for: one of the page's own, else the first", () => {
    assert.equal(tabOf(ids, "listings"), "listings");
    assert.equal(tabOf(ids, undefined), "overview");
    assert.equal(tabOf(ids, "marketplace"), "overview");
    assert.equal(tabOf(ids, 3), "overview");
    assert.equal(tabOf(["overview", "posts"], "listings"), "overview", "a tab this person doesn't have");
  });
  test("what an address may carry as ?tab=: a short word, nothing else", () => {
    assert.deepEqual(tabSearch({ tab: "listings" }), { tab: "listings" });
    assert.deepEqual(tabSearch({ tab: "Listings" }), {});
    assert.deepEqual(tabSearch({ tab: "a b" }), {});
    assert.deepEqual(tabSearch({ tab: 4 }), {});
    assert.deepEqual(tabSearch({}), {});
  });
});

describe("Community's tabs", () => {
  test("Posts with Social, Marketplace with the Marketplace, in that order", () => {
    assert.deepEqual(hubTabs(true, true, "posts"), ["posts", "marketplace"]);
    assert.deepEqual(hubTabs(true, true, "marketplace"), ["posts", "marketplace"]);
  });
  test("only one of the two: that one alone (the screen then shows no tabs)", () => {
    assert.deepEqual(hubTabs(true, false, "posts"), ["posts"]);
    assert.deepEqual(hubTabs(false, true, "marketplace"), ["marketplace"]);
  });
  test("the tab the person stands on is always there", () => {
    assert.deepEqual(hubTabs(false, true, "posts"), ["posts", "marketplace"]);
    assert.deepEqual(hubTabs(false, false, "marketplace"), ["marketplace"]);
  });
});

describe("where they sit in the new navigation", () => {
  const at = (p: string) => tabV2ForPath(p)?.id ?? null;
  test("the Marketplace and its pages keep Community lit; My stats keeps Me lit", () => {
    for (const p of ["/market", "/market/mine", "/market/new", "/market/12", "/community/people/abc123DEF456"]) assert.equal(at(p), "community", p);
    assert.equal(at("/me/stats"), "me");
    assert.equal(at("/me"), "me");
  });
  test("titles: the Marketplace keeps its own name, My stats has one", () => {
    assert.equal(titleKeyForPathV2("/market"), "nav_market");
    assert.equal(titleKeyForPathV2("/market/mine"), "nav_market");
    assert.equal(titleKeyForPathV2("/me/stats"), "nav_stats");
    assert.equal(app.en.nav_stats, "My stats");
    assert.ok(app.vi.nav_stats);
  });
  test("Back from a listing says Marketplace; from the history, My stats", () => {
    assert.deepEqual(backLabelV2("/market", "nav_market"), { key: "nav_market" });
    assert.deepEqual(backLabelV2("/me/stats", "nav_stats"), { key: "nav_stats" });
  });
  test("My stats keeps the tab bar (it is a page under Me, not a page of its own)", () => {
    assert.equal(isFocusPathV2("/me/stats"), false);
    assert.equal(isFocusPathV2("/market"), false);
  });
  test("with the new navigation off, /me/stats is today's My stats tab", () => {
    assert.deepEqual(oldRouteFor("/me/stats"), { href: "/player", club: null });
  });
});

describe("Home's highlights", () => {
  const post = (id: number, author: string, createdAt: string, tags: string[] = []) => ({ id, createdAt, author: { publicId: author }, tags: tags.map((publicId) => ({ publicId })) }) as never as Parameters<typeof highlightPosts>[0][number][number];
  test("posts: only those that involve me (mine, or tagging me), each once, the newest first, five at most", () => {
    const feed = [post(1, "x", "2026-12-10T10:00:00Z"), post(2, "me", "2026-12-08T10:00:00Z"), post(3, "y", "2026-12-09T10:00:00Z", ["me"]), post(4, "y", "2026-12-09T12:00:00Z", ["z"])];
    const mine = [post(2, "me", "2026-12-08T10:00:00Z"), post(5, "me", "2026-12-01T10:00:00Z")];
    assert.deepEqual(highlightPosts([feed, mine], "me").map((p) => p.id), [3, 2, 5]);
    const many = Array.from({ length: 9 }, (_, i) => post(i + 1, "me", `2026-12-0${i + 1}T10:00:00Z`));
    assert.deepEqual(highlightPosts([many], "me").map((p) => p.id), [9, 8, 7, 6, 5]);
    assert.deepEqual(highlightPosts([many], "me", 2).map((p) => p.id), [9, 8]);
  });
  test("posts: nothing involving me is empty; the lists given are left as they were", () => {
    const feed = [post(1, "x", "2026-12-08T10:00:00Z"), post(2, "y", "2026-12-10T10:00:00Z")];
    assert.deepEqual(highlightPosts([feed], "me"), []);
    assert.deepEqual(highlightPosts([], "me"), []);
    assert.deepEqual(highlightPosts([feed], "x", 0), []);
    assert.deepEqual(feed.map((p) => p.id), [1, 2]);
  });
  const card = (id: number, photoUrl: string | null) => ({ id, photoUrl });
  test("listings: those with a photo first, each group in the order it came (newest first), six at most", () => {
    const cards = [card(1, null), card(2, "https://cdn.example/2.jpg"), card(3, "https://cdn.example/3.jpg"), card(4, null), card(5, "https://cdn.example/5.jpg")];
    assert.deepEqual(highlightListings(cards).map((c) => c.id), [2, 3, 5, 1, 4]);
    assert.deepEqual(highlightListings(cards, 2).map((c) => c.id), [2, 3]);
    const many = Array.from({ length: 9 }, (_, i) => card(i + 1, "https://cdn.example/x.jpg"));
    assert.equal(highlightListings(many).length, 6);
  });
  test("listings: a photo that isn't https counts as none; nothing listed is nothing (Home then hides the section)", () => {
    assert.deepEqual(highlightListings([card(1, "http://plain.example/1.jpg"), card(2, "https://cdn.example/2.jpg")]).map((c) => c.id), [2, 1]);
    assert.deepEqual(highlightListings([]), []);
  });
});

describe("a person's own listings", () => {
  const mine = (id: number, status?: string) => ({ id, own: status ? { status } : null });
  test("for sale now: active, and those a buyer is accepted for; the rest is over", () => {
    const { current, ended } = groupMine([mine(1, "sold"), mine(2, "active"), mine(3, "committed"), mine(4, "expired"), mine(5, "removed"), mine(6, "active")]);
    assert.deepEqual(current.map((l) => l.id), [2, 3, 6]);
    assert.deepEqual(ended.map((l) => l.id), [1, 4, 5]);
  });
  test("a listing with no status of its own is for sale; none at all is two empty groups", () => {
    assert.deepEqual(groupMine([mine(1)]).current.map((l) => l.id), [1]);
    assert.deepEqual(groupMine([]), { current: [], ended: [] });
  });
});

describe("the words", () => {
  const keys = Object.keys(hub.en) as HubKey[];
  test("every key is there in English and Vietnamese, with the same {placeholders}", () => {
    const holes = (s: string) => (s.match(/\{[a-z]+\}/g) ?? []).sort().join(",");
    for (const k of keys) {
      assert.ok(hub.vi[k]?.trim(), `vi ${k}`);
      assert.equal(holes(hub.vi[k]), holes(hub.en[k]), k);
    }
    assert.deepEqual(Object.keys(hub.vi).sort(), [...keys].sort());
  });
  test("Chinese has them all too, with the same {placeholders}", () => {
    const zh = (zhNs as Record<string, Record<string, string> | undefined>).hub ?? {};
    const holes = (s: string) => (s.match(/\{[a-z]+\}/g) ?? []).sort().join(",");
    for (const k of keys) {
      assert.ok(zh[k]?.trim(), `zh ${k}`);
      assert.equal(holes(zh[k]), holes(hub.en[k]), k);
    }
  });
  test("no dash used as punctuation, and no emoji", () => {
    for (const lang of ["en", "vi"] as const) for (const k of keys) assert.doesNotMatch(hub[lang][k], /[—–]|\p{Extended_Pictographic}/u, `${lang} ${k}`);
  });
});

// Reactions on a post (build sheet C8a): the set and its rules (@luvallplay/core/social reactions.ts), what the app
// shows before the server answers (src/screens/social/logic.ts), and how each type is drawn and named
// (src/screens/social/reactions.ts): the app's own icons, words in English and Vietnamese, never an emoji.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { format } from "@luvallplay/i18n/format";
import { social, type SocialKey } from "@luvallplay/i18n/social";
import { zhNsC as zhNs } from "@luvallplay/i18n/zh-ns-c";
import { socialReaction } from "@luvallplay/api/schemas";
import { DEFAULT_REACTION, REACTIONS, isReaction, reactionCounts, readReaction, topReactions, withMyReaction } from "@luvallplay/core/social";
import { kudosStateAfter, myReaction, postReactions, reactionAfter, reactionLineShown, reactionsCount, withKudos, type FeedPages, type Post } from "../src/screens/social/logic.ts";
import { REACTION_ICON, REACTION_WORD } from "../src/screens/social/reactions.ts";

const say = (lang: "en" | "vi") => (key: SocialKey, vars?: Record<string, string | number>) => format(social[lang][key], vars, lang);
const t = say("en");

const post = (over: Partial<Post> = {}): Post => ({
  id: 1,
  kind: "text",
  state: "visible",
  author: { publicId: "AAAAAAAAAAAA", displayName: "Sam", avatarUrl: null },
  club: { slug: "three-wolves", name: "Three Wolves" },
  visibility: "club",
  body: "Good games tonight",
  kudos: 0,
  kudosByMe: false,
  comments: 0,
  createdAt: "2026-11-30T09:00:00.000Z",
  mine: false,
  ...over,
});

describe("the set of reactions", () => {
  test("kudos first and the default; five types; the API's list is the same list in the same order", () => {
    assert.equal(REACTIONS[0], "kudos");
    assert.equal(DEFAULT_REACTION, "kudos");
    assert.equal(REACTIONS.length, 5);
    assert.deepEqual([...socialReaction.options], [...REACTIONS]);
  });

  test("the migration's CHECK names exactly these types", () => {
    const sql = readFileSync(new URL("../../../packages/db/migrations/0063_reaction_types.sql", import.meta.url), "utf8");
    const listed = /CHECK \(reaction IN \(([^)]*)\)\)/.exec(sql)?.[1].split(",").map((s) => s.trim().replace(/'/g, ""));
    assert.deepEqual(listed, [...REACTIONS]);
  });

  test("an unknown word (a newer server's type) reads as kudos, never as an error", () => {
    assert.equal(readReaction("wave"), "kudos");
    assert.equal(readReaction(undefined), "kudos");
    assert.equal(readReaction("fire"), "fire");
    assert.equal(isReaction("fire"), true);
    assert.equal(isReaction("FIRE"), false);
    assert.deepEqual(reactionCounts({ fire: 2, wave: 1, kudos: 1, funny: 0, brilliant: -1, well_played: "x" }), { fire: 2, kudos: 2 });
  });

  test("the icons beside the names: most given first, ties in the list's order, at most three; an older server's post is kudos", () => {
    assert.deepEqual(topReactions({ fire: 1, kudos: 3, funny: 3, brilliant: 2 }, 9), ["kudos", "funny", "brilliant"]);
    assert.deepEqual(topReactions(undefined, 4), ["kudos"]);
    assert.deepEqual(topReactions({}, 0), []);
    assert.deepEqual(postReactions(post({ kudos: 2 })), ["kudos"]);
    assert.deepEqual(postReactions(post({ kudos: 3, reactions: { well_played: 2, kudos: 1 } })), ["well_played", "kudos"]);
  });
});

describe("giving, changing and taking back a reaction", () => {
  test("a tap: none yet gives kudos, any takes it back; in the list: the same type takes it back, another changes to it", () => {
    assert.equal(reactionAfter(null, null), "kudos");
    assert.equal(reactionAfter("fire", null), null);
    assert.equal(reactionAfter(null, "fire"), "fire");
    assert.equal(reactionAfter("fire", "funny"), "funny");
    assert.equal(reactionAfter("fire", "fire"), null);
  });

  test("the reader's own: an older server's kudosByMe is kudos", () => {
    assert.equal(myReaction(post({ kudosByMe: true })), "kudos");
    assert.equal(myReaction(post({ kudosByMe: true, myReaction: "brilliant" })), "brilliant");
    assert.equal(myReaction(post({ kudosByMe: false, myReaction: "brilliant" })), null);
  });

  test("shown at once: a new one adds to the total, a change of type moves one count and leaves the total, taking back removes it", () => {
    const fresh = post({ kudos: 2, reactions: { kudos: 2 } });
    const given = kudosStateAfter(fresh, "fire");
    assert.deepEqual(given, { kudos: 3, kudosByMe: true, myReaction: "fire", reactions: { kudos: 2, fire: 1 } });
    const changed = kudosStateAfter(post({ ...given }), "funny");
    assert.deepEqual(changed, { kudos: 3, kudosByMe: true, myReaction: "funny", reactions: { kudos: 2, funny: 1 } });
    const back = kudosStateAfter(post({ ...changed }), null);
    assert.deepEqual(back, { kudos: 2, kudosByMe: false, reactions: { kudos: 2 } });
    // An older server sent no counts: its total is all kudos.
    assert.deepEqual(kudosStateAfter(post({ kudos: 1, kudosByMe: true }), "well_played"), { kudos: 1, kudosByMe: true, myReaction: "well_played", reactions: { well_played: 1 } });
    // Never below zero, whatever the cache held.
    assert.deepEqual(withMyReaction({ kudos: 0, reactions: {} }, "fire", null), { kudos: 0, reactions: {} });
  });

  test("the feed's page takes the new state; what it leaves out (the type, after taking back) is cleared", () => {
    const pages: FeedPages = { pages: [{ posts: [post({ kudos: 1, kudosByMe: true, myReaction: "fire", reactions: { fire: 1 } }), post({ id: 2 })], next: null }], pageParams: [null] };
    const after = withKudos(pages, 1, { kudos: 0, kudosByMe: false, reactions: {} });
    const p = after!.pages[0].posts[0];
    assert.equal(p.kudos, 0);
    assert.equal(p.kudosByMe, false);
    assert.equal("myReaction" in p, false);
    assert.deepEqual(after!.pages[0].posts[1], pages.pages[0].posts[1]);
  });

  test("the line of who reacted shows once someone other than the reader has (the reader's first tap moves nothing)", () => {
    assert.equal(reactionLineShown(post({ kudos: 0 })), false);
    assert.equal(reactionLineShown(post({ kudos: 1, kudosByMe: true })), false);
    assert.equal(reactionLineShown(post({ kudos: 1, kudosByMe: false })), true);
    assert.equal(reactionLineShown(post({ kudos: 2, kudosByMe: true })), true);
  });

  test("the count's words: 'kudos' while every reaction is kudos, 'reactions' once any is another type", () => {
    assert.equal(reactionsCount(post({ kudos: 1 }), t), "1 kudos");
    assert.equal(reactionsCount(post({ kudos: 3, reactions: { kudos: 3 } }), t), "3 kudos");
    assert.equal(reactionsCount(post({ kudos: 3, reactions: { kudos: 2, fire: 1 } }), t), "3 reactions");
    assert.equal(reactionsCount(post({ kudos: 1, reactions: { funny: 1 } }), t), "1 reaction");
    assert.equal(reactionsCount(post({ kudos: 3, reactions: { kudos: 2, fire: 1 } }), say("vi")), "3 cảm xúc");
  });
});

describe("how each type is drawn and named", () => {
  const icons = readFileSync(new URL("../src/components/Icon.tsx", import.meta.url), "utf8");

  test("every type has an icon of the app's own set and a word in English, Vietnamese and Chinese", () => {
    for (const r of REACTIONS) {
      const icon = REACTION_ICON[r];
      assert.match(icons, new RegExp(`^  ${icon}: \\[`, "m"), `${r}: icon ${icon} is in Icon.tsx`);
      const key = REACTION_WORD[r];
      assert.ok(social.en[key] && social.vi[key], `${r}: ${key} in en and vi`);
      assert.ok((zhNs.social as Record<string, string | undefined>)[key], `${r}: ${key} in zh`);
    }
    assert.equal(new Set(Object.values(REACTION_ICON)).size, REACTIONS.length, "no two types share an icon");
  });

  test("no emoji in any reaction word, in any language (build sheet: no emoji)", () => {
    const emoji = /\p{Extended_Pictographic}/u;
    const keys = Object.keys(social.en).filter((k) => k.startsWith("reaction")) as SocialKey[];
    assert.ok(keys.length >= 10);
    for (const k of keys) {
      for (const words of [social.en[k], social.vi[k], (zhNs.social as Record<string, string | undefined>)[k] ?? ""]) assert.doesNotMatch(words, emoji, k);
    }
  });

  test("the new words are in English and Vietnamese with the same placeholders", () => {
    const keys = Object.keys(social.en).filter((k) => k.startsWith("reaction")) as SocialKey[];
    const holes = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
    for (const k of keys) assert.deepEqual(holes(social.vi[k]), holes(social.en[k]), k);
  });
});

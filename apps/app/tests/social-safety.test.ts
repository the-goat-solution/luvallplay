// Reporting a tag or a club's cover, and a moderator's take-down (build sheet item C7), the players' app's pure parts:
// who is offered "Take down as moderator", how a tag is named in a report, the words for a refusal, and the words in
// both languages.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { socialSafety, sst } from "@luvallplay/i18n/social-safety";
import { moderationCommunity } from "@luvallplay/i18n/moderation-community";
import { canModerate, removeErrorKey, tagRef } from "../src/screens/social/safety.ts";

describe("who is offered Take down", () => {
  test("Luvallplay's moderators anywhere; a club's admin in that club only; nobody without moderates", () => {
    assert.equal(canModerate({ moderates: { everywhere: true, clubs: [] } }, "any-club"), true);
    assert.equal(canModerate({ moderates: { everywhere: false, clubs: ["three-wolves"] } }, "three-wolves"), true);
    assert.equal(canModerate({ moderates: { everywhere: false, clubs: ["three-wolves"] } }, "hanoi-smash"), false);
    assert.equal(canModerate({ moderates: { everywhere: false, clubs: [] } }, "three-wolves"), false);
    assert.equal(canModerate({ moderates: { everywhere: false, clubs: ["three-wolves"] } }, undefined), false);
    assert.equal(canModerate({}, "three-wolves"), false);
    assert.equal(canModerate(undefined, "three-wolves"), false);
  });
});

describe("a tag in a report", () => {
  test("named by the post or the comment it is in", () => {
    assert.equal(tagRef({ postId: 12 }), "post:12");
    assert.equal(tagRef({ postId: 12, commentId: 7 }), "comment:7");
  });
});

describe("a refused take-down", () => {
  test("forbidden says to report instead; anything else says to try again", () => {
    assert.equal(removeErrorKey("forbidden"), "mod_remove_forbidden");
    assert.equal(removeErrorKey("not_found"), "mod_remove_failed");
    assert.equal(removeErrorKey(undefined), "mod_remove_failed");
  });
});

describe("the words", () => {
  for (const [name, ns] of [["social-safety", socialSafety], ["moderation-community", moderationCommunity]] as const) {
    test(`${name}: Vietnamese has every key English has, none empty, with the same {placeholders}`, () => {
      const { en, vi } = ns as { en: Record<string, string>; vi: Record<string, string> };
      assert.deepEqual(Object.keys(vi).sort(), Object.keys(en).sort());
      for (const key of Object.keys(en)) {
        assert.ok(vi[key]!.trim().length > 0, key);
        assert.deepEqual(vi[key]!.match(/\{\w+\}/g)?.sort() ?? [], en[key]!.match(/\{\w+\}/g)?.sort() ?? [], key);
      }
    });
  }
  test("in the person's language, English for one the app doesn't have", () => {
    assert.equal(sst("en", "tag_report"), "Report this tag");
    assert.notEqual(sst("vi", "tag_report"), sst("en", "tag_report"));
    assert.equal(sst("xx" as "en", "cover_report"), "Report cover picture");
  });
});

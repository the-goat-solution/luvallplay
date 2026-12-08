// Reply threads and editing in place (build sheet item C6), the players' app's pure parts: comments grouped into
// threads, who a reply answers, the words an edit box starts with, and the thread words in both languages.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { socialThreads, sth } from "@luvallplay/i18n/social-threads";
import { tagToken, toTokens } from "@luvallplay/core/social";
import { fromTokens, repliedTo, threadsOf } from "../src/screens/social/thread.ts";
import type { Comment } from "../src/screens/social/logic.ts";

const ID = "Ab3dEf6hIj9L";
const author = { publicId: "p1", displayName: "Linh" };
const c = (id: number, extra: Partial<Comment> = {}): Comment => ({ id, body: `c${id}`, state: "visible", author, mine: false, createdAt: "2026-12-01T00:00:00Z", ...extra }) as Comment;

describe("threads", () => {
  test("replies go under their top-level comment, in the order written", () => {
    const list = [c(1), c(2), c(3, { parentId: 1, replyToId: 1 }), c(4, { parentId: 1, replyToId: 3 }), c(5, { parentId: 2, replyToId: 2 })];
    const t = threadsOf(list);
    assert.deepEqual(t.map((x) => [x.id, x.top?.id, x.replies.map((r) => r.id)]), [[1, 1, [3, 4]], [2, 2, [5]]]);
  });
  test("a reply whose parent is missing is kept under a gap, never dropped", () => {
    const t = threadsOf([c(1), c(7, { parentId: 6, replyToId: 6 }), c(8, { parentId: 6, replyToId: 7 })]);
    assert.deepEqual(t.map((x) => [x.id, x.top?.id ?? null, x.replies.map((r) => r.id)]), [[1, 1, []], [6, null, [7, 8]]]);
  });
  test("no comments, no threads", () => assert.deepEqual(threadsOf([]), []));
});

describe("who a reply answers", () => {
  const list = [c(1, { author: { publicId: "p2", displayName: "Minh", avatarUrl: null } }), c(2, { parentId: 1, replyToId: 1 })];
  test("the name when that comment is in the list, null when it is gone or the comment is not a reply", () => {
    assert.equal(repliedTo(list[1]!, list), "Minh");
    assert.equal(repliedTo(c(3, { parentId: 1, replyToId: 99 }), list), null);
    assert.equal(repliedTo(list[0]!, list), null);
  });
});

describe("the edit box's words", () => {
  const tags = [{ publicId: ID, displayName: "Linh T" }];
  test("a tag token comes back as @Name and the person is picked, so sending makes the token again", () => {
    const body = `hi ${tagToken(ID)}!`;
    const { text, picks } = fromTokens(body, tags, "someone");
    assert.equal(text, "hi @Linh T!");
    assert.deepEqual(picks, [{ publicId: ID, displayName: "Linh T" }]);
    assert.equal(toTokens(text, picks).body, body);
  });
  test("a tag this person can't see becomes plain @someone, never a token; a second copy is picked once", () => {
    assert.equal(fromTokens(`a ${tagToken(ID)}`, [], "someone").text, "a @someone");
    assert.equal(fromTokens(`a ${tagToken(ID)} b ${tagToken(ID)}`, tags, "someone").picks.length, 1);
  });
  test("plain words are unchanged", () => assert.deepEqual(fromTokens("just words", undefined, "someone"), { text: "just words", picks: [] }));
});

describe("the thread words", () => {
  test("Vietnamese has every key English has, none empty, with the same {placeholders}", () => {
    const { en, vi } = socialThreads;
    assert.deepEqual(Object.keys(vi).sort(), Object.keys(en).sort());
    for (const key of Object.keys(en) as (keyof typeof en)[]) {
      assert.ok(vi[key].trim().length > 0, key);
      assert.deepEqual(vi[key].match(/\{\w+\}/g)?.sort() ?? [], en[key].match(/\{\w+\}/g)?.sort() ?? [], key);
    }
  });
  test("names are filled in, in both languages", () => {
    assert.equal(sth("en", "replying_to", { name: "Linh" }), "Replying to Linh");
    assert.match(sth("vi", "replying_to", { name: "Linh" }), /Linh/);
  });
});

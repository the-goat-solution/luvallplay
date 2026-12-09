// Tagging people (build sheet item C4), the players' app's pure parts: the "@name" being typed, the pick, the
// words a post line shows, the refusal's words, and the tag words in both languages.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { socialTags, st } from "@luvallplay/i18n/social-tags";
import { MAX_TAGS, pickSpans, tagParts, tagToDelete, toTokens } from "@luvallplay/core/social";
import { activeMention, applyPick, bodyLine, tagErrorKey } from "../src/screens/social/logic.ts";

const ID = "Ab3dEf6hIj9L";

describe("the @ being typed", () => {
  test("an @ at the start, or after a space or a new line, with letters after it", () => {
    assert.deepEqual(activeMention("@Li", 3), { start: 0, query: "Li" });
    assert.deepEqual(activeMention("hi @Li", 6), { start: 3, query: "Li" });
    assert.deepEqual(activeMention("hi\n@Li", 6), { start: 3, query: "Li" });
    assert.deepEqual(activeMention("@Linh T", 7), { start: 0, query: "Linh T" });
  });
  test("not an email address, a bare @ opens the picker, not a stray token, not a long run", () => {
    assert.equal(activeMention("me@host", 7), null);
    assert.deepEqual(activeMention("hi @", 4), { start: 3, query: "" });
    assert.equal(activeMention("hi @ x", 6), null);
    assert.equal(activeMention("@{Ab3dEf6hIj9L}", 6), null);
    assert.equal(activeMention(`@${"a".repeat(31)}`, 32), null);
    assert.equal(activeMention("@Li\nne", 6), null);
  });
  test("a name already picked is finished: the words typed after it never reopen the list", () => {
    const text = "@Cassie N. buần!";
    assert.equal(activeMention(text, text.length, [0]), null);
    assert.equal(activeMention("@Cassie N. ", 11, [0]), null);
    assert.deepEqual(activeMention("hi @Cas", 7, [0]), { start: 3, query: "Cas" });
  });
  test("a sentence is not a name: punctuation or too many words ends the search", () => {
    assert.equal(activeMention("@Cassie buần!", 13), null);
    assert.equal(activeMention("@Cassie, thanks", 15), null);
    assert.equal(activeMention("@Cassie what a game", 19), null);
    assert.deepEqual(activeMention("@Mary Jane S.", 13), { start: 0, query: "Mary Jane S." });
  });
  test("only the letters before the caret count", () => {
    assert.deepEqual(activeMention("@Linh and more", 3), { start: 0, query: "Li" });
  });
});

describe("a pick", () => {
  test("replaces the letters with the name and a space, and moves the caret after it", () => {
    const m = activeMention("hi @Li there", 6)!;
    assert.deepEqual(applyPick("hi @Li there", 6, m, "Linh T."), { text: "hi @Linh T.  there", caret: 12 });
  });
  test("what is sent holds the public id, never the name", () => {
    const sent = toTokens("hi @Linh T. there", [{ publicId: ID, displayName: "Linh T." }]);
    assert.equal(sent.body, `hi @{${ID}} there`);
    assert.deepEqual(sent.tagged, [ID]);
  });
  test("a pick whose name was edited away sends no tag", () => {
    assert.equal(toTokens("hi @Lin there", [{ publicId: ID, displayName: "Linh T." }]).body, "hi @Lin there");
  });
  test("the cap is the server's", () => {
    assert.equal(MAX_TAGS, 10);
  });
});

describe("a tagged name inside the box", () => {
  const linh = { publicId: ID, displayName: "Linh T." };
  test("is marked where the person picked stands, and nowhere once edited", () => {
    assert.deepEqual(pickSpans("hi @Linh T. there", [linh]), [{ start: 3, end: 11, publicId: ID }]);
    assert.deepEqual(pickSpans("hi @Linh there", [linh]), []);
    assert.deepEqual(pickSpans("hi @Linh T.x", [linh]), []);
  });
  test("the marks and the tokens are one rule", () => {
    const text = "@Linh T. and @Linh T.";
    assert.equal(pickSpans(text, [linh]).length, 1);
    assert.equal(toTokens(text, [linh]).body, `@{${ID}} and @Linh T.`);
  });
  test("Backspace right after a tagged name takes all of it; Delete right before it too; not in the middle or with a selection", () => {
    const spans = pickSpans("hi @Linh T. there", [linh]);
    assert.deepEqual(tagToDelete(spans, 11, "Backspace", false), spans[0]);
    assert.deepEqual(tagToDelete(spans, 3, "Delete", false), spans[0]);
    assert.equal(tagToDelete(spans, 12, "Backspace", false), null);
    assert.equal(tagToDelete(spans, 7, "Backspace", false), null);
    assert.equal(tagToDelete(spans, 11, "Backspace", true), null);
  });
});

describe("words with tags", () => {
  test("a tag is its person's name; one nobody can see is an ellipsis; never the token", () => {
    const other = "Zz9yXw8vUt7S";
    const line = bodyLine({ body: `hi @{${ID}} and @{${other}}`, tags: [{ publicId: ID, displayName: "Linh T." }] });
    assert.equal(line, "hi @Linh T. and @…");
    assert.ok(!line.includes("@{"));
  });
  test("no words, no line", () => {
    assert.equal(bodyLine({ body: null }), "");
  });
  test("the drawing splits words and tags", () => {
    assert.deepEqual(tagParts(`a @{${ID}} b`), [{ type: "text", text: "a " }, { type: "tag", publicId: ID }, { type: "text", text: " b" }]);
  });
});

describe("refusals and words", () => {
  test("the tag refusals have their own words; others fall through", () => {
    assert.equal(tagErrorKey("tag_invalid"), "err_tag_invalid");
    assert.equal(tagErrorKey("too_many_tags"), "err_too_many_tags");
    assert.equal(tagErrorKey("too_long"), null);
    assert.equal(tagErrorKey(undefined), null);
  });
  test("Vietnamese has every key, none empty, and the same placeholders as English", () => {
    const vars = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join();
    for (const [key, en] of Object.entries(socialTags.en)) {
      const vi = (socialTags.vi as Record<string, string>)[key];
      assert.ok(vi && vi.length > 0, `vi.${key}`);
      assert.equal(vars(vi), vars(en), `placeholders of ${key}`);
    }
  });
  test("a message is filled in and falls back to English", () => {
    assert.equal(st("en", "picker_found", { n: 3 }), "3 people found. Use the arrow keys to choose.");
    assert.match(st("vi", "picker_tagged", { name: "Linh" }), /Linh/);
  });
});

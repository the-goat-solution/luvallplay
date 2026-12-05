// Chinese, phase Z2 part B (packages/i18n/src/zh-ns-b.ts): Compete, ratings, open matches, rotation, phone sign-in, the
// Arena, the lineup, match results, the recap, joining a club, the club page and Family. zhCoverage() only sees
// zh-namespaces.ts, so this checks `zhNsB` on its own: every English key has Chinese (one brand line excepted), the same
// {placeholders}, Simplified script, full-width punctuation, no brand word in Chinese. Also that the screens read these
// words through useNs (never `dict[lang]`, which would show English to a Chinese reader).
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { zhNsB } from "../../../packages/i18n/src/zh-ns-b.ts";
import { arena } from "@luvallplay/i18n/arena";
import { clubJoin } from "@luvallplay/i18n/club-join";
import { clubPage } from "@luvallplay/i18n/club-page";
import { compete } from "@luvallplay/i18n/compete";
import { juniors } from "@luvallplay/i18n/juniors";
import { juniorsEntry } from "@luvallplay/i18n/juniors-entry";
import { lineup } from "@luvallplay/i18n/lineup";
import { matchResults } from "@luvallplay/i18n/match-results";
import { openMatches } from "@luvallplay/i18n/open-matches";
import { ratings } from "@luvallplay/i18n/ratings";
import { recap } from "@luvallplay/i18n/recap";
import { rotation } from "@luvallplay/i18n/rotation";
import { signinPhone } from "@luvallplay/i18n/signin-phone";
import { ARENA_COPY } from "../src/screens/arena/copy.ts";

type Dict = Record<string, string>;
const holes = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");
const namespaces: [string, Dict][] = [
  ["compete", compete.en],
  ["signinPhone", signinPhone.en],
  ["ratings", ratings.en],
  ["recap", recap.en],
  ["juniorsEntry", juniorsEntry.en],
  ["openMatches", openMatches.en],
  ["rotation", rotation.en],
  ["clubJoin", clubJoin.en],
  ["clubPage", clubPage.en],
  ["lineup", lineup.en],
  ["matchResults", matchResults.en],
  ["juniors", juniors.en],
  ["arena", arena.en],
  ["arenaCopy", ARENA_COPY.en as Dict],
];
/** Left in English on purpose: a brand line the Chinese tests forbid translating ("Wolf" may not appear in Chinese). */
const LEFT_IN_ENGLISH: Record<string, string[]> = { arena: ["wv_live"] };

for (const [name, en] of namespaces) {
  describe(`zh-ns-b ${name}`, () => {
    const zh = (zhNsB as Record<string, Dict>)[name];
    test("has every English key (bar the brand line), and no key English lacks", () => {
      assert.ok(zh, `${name} slot`);
      const left = LEFT_IN_ENGLISH[name] ?? [];
      assert.deepEqual(Object.keys(en).filter((k) => !Object.hasOwn(zh, k) && !left.includes(k)), [], `${name}: missing`);
      assert.deepEqual(Object.keys(zh).filter((k) => !Object.hasOwn(en, k)), [], `${name}: extra`);
    });
    test("same {placeholders}, not empty, Simplified, full-width punctuation, no brand words", () => {
      for (const [key, text] of Object.entries(zh)) {
        assert.ok(text.trim(), `${name}.${key} is empty`);
        assert.deepEqual(holes(text), holes(en[key]), `${name}.${key} placeholders`);
        assert.equal(text, text.normalize("NFC"), `${name}.${key} is not NFC`);
        assert.doesNotMatch(text, /[們這說會學從對時間點號個員]/, `${name}.${key} has a Traditional-script character`);
        assert.doesNotMatch(text, /[一-鿿][,.!?:;]|[,.!?:;][一-鿿]/, `${name}.${key} has half-width punctuation beside Chinese`);
        assert.doesNotMatch(text, /[àáảãạăâđèéẻẽẹêìíỉĩịòóỏõọôơùúủũụưỳýỷỹỵ]/i, `${name}.${key} has Vietnamese letters`);
        assert.doesNotMatch(text.replace(/\{\w+\}/g, ""), /狼|Wolf|Luvallplay|视觉|积分榜$/i, `${name}.${key}`);
      }
    });
  });
}

describe("the screens of these namespaces read Chinese through useNs", () => {
  test("none of them indexes its dictionary by the en/vi language any more", () => {
    for (const [file, pattern] of [
      ["../src/screens/arena/words.ts", /arena\[lang\]|ARENA_COPY\[lang\]/],
      ["../src/screens/club/words.ts", /clubPage\[lang\]/],
      ["../src/screens/club/join-data.ts", /clubJoin\[lang\]/],
      ["../src/screens/family/words.ts", /juniors\[lang\]/],
      ["../src/screens/family/Entry.tsx", /juniorsEntry\[lang\]/],
      ["../src/screens/polls/lineup-data.ts", /lineup\[lang\]/],
      ["../src/screens/open-matches/result-data.ts", /matchResults\[lang\]/],
      ["../src/screens/social/RecapCard.tsx", /\brt\(/],
    ] as const) assert.doesNotMatch(read(file), pattern, file);
  });
  test("Chinese's words stay out of the first screen: the shell never imports them", () => {
    assert.doesNotMatch(read("../src/lib/ns-text.ts"), /^import .*zh-ns-b/m);
    assert.doesNotMatch(read("../src/lib/ns-words.ts"), /zh-ns-b/);
  });
});

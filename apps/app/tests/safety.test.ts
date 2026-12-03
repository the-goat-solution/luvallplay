// Report and block outside Social (store launch U7, Apple 1.2): what the
// "···" on an Arena card, a pair and a player's card offers
// (src/screens/safety/logic.ts), and its words in both languages.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { format } from "@luvallplay/i18n/format";
import { en, type AppKey } from "@luvallplay/i18n/app-en";
import { vi } from "@luvallplay/i18n/app-vi";
import { CLUB_TARGET_TYPES } from "@luvallplay/core/social";
import { CLUB_TARGETS, blockedName, cardItems, challengeItems, pairItems } from "../src/screens/safety/logic.ts";

const t = (key: AppKey, vars?: Record<string, string | number>) => format(en[key], vars, "en");
const chip = (id: number, name: string) => ({ id, name });
const pair = (id: number, name: string | null, a: [number, string], b: [number, string]) => ({ id, name, players: [chip(...a), chip(...b)] });
const RUA_SIONE = pair(2, "Smash Bros", [6, "Rua"], [7, "Sione"]);
const ME_PETE = pair(1, "Fast Fours", [3, "Mia"], [4, "Pete"]);
const labels = (items: { label: string }[]) => items.map((i) => i.label);

describe("the ··· menus", () => {
  test("the kinds are the server's", () => assert.deepEqual([...CLUB_TARGETS], [...CLUB_TARGET_TYPES]));

  test("an open challenge someone else posted: report its note and its pair's name, block either of them", () => {
    const items = challengeItems({ id: 30, note: "anyone?", posting: RUA_SIONE, accepting: null }, 3, t);
    assert.deepEqual(labels(items), ["Report this note", "Report the pair name “Smash Bros”", "Block Rua", "Block Sione"]);
    assert.deepEqual(items[0].ask, { kind: "report", type: "arena_note", id: 30, title: "Report this note", block: null });
    assert.deepEqual(items[1].ask, { kind: "report", type: "pair_name", id: 2, title: "Report this pair name", block: null });
    assert.deepEqual(items[2].ask, { kind: "block", playerId: 6, name: "Rua" });
    assert.equal(items[2].danger, true);
  });

  test("your own pair's challenge against theirs: only theirs is offered (never your note, your pair's name, you or your partner)", () => {
    const items = challengeItems({ id: 31, note: "we're ready", posting: ME_PETE, accepting: RUA_SIONE }, 3, t);
    assert.deepEqual(labels(items), ["Report the pair name “Smash Bros”", "Block Rua", "Block Sione"]);
  });

  test("nothing to report: no note, no names; a pair with no name still offers its players", () => {
    assert.deepEqual(labels(challengeItems({ id: 32, note: null, posting: pair(5, null, [8, "Tama"], [9, "Uma"]), accepting: null }, 3, t)), ["Block Tama", "Block Uma"]);
    assert.deepEqual(labels(challengeItems({ id: 33, note: "  ", posting: ME_PETE, accepting: null }, 3, t)), []);
    assert.deepEqual(labels(pairItems(RUA_SIONE, 6, t)), [], "your own pair");
    assert.deepEqual(labels(pairItems(RUA_SIONE, null, t)), ["Report the pair name “Smash Bros”", "Block Rua", "Block Sione"], "signed out never happens in the app, but nothing breaks");
  });

  test("a player's card: report their photo and block them; once blocked, Unblock; never on your own card", () => {
    const card = { id: 6, name: "Rua", avatarUrl: "https://blob.test/a6", isMe: false, blocked: false };
    const items = cardItems(card, t);
    assert.deepEqual(labels(items), ["Report Rua's photo", "Block Rua"]);
    assert.deepEqual(items[0].ask, { kind: "report", type: "avatar", id: 6, title: "Report Rua's photo", block: { playerId: 6, name: "Rua" } });
    assert.deepEqual(labels(cardItems({ ...card, avatarUrl: null }, t)), ["Block Rua"], "no photo, nothing to report");
    assert.deepEqual(cardItems({ ...card, avatarUrl: null, blocked: true }, t).map((i) => i.ask), [{ kind: "unblock", playerId: 6, name: "Rua" }]);
    assert.deepEqual(cardItems({ ...card, isMe: true }, t), []);
  });

  test("blocked in the club feed only: no Unblock here (it would lift nothing), the way to lift it in Settings instead", () => {
    const card = { id: 6, name: "Rua", avatarUrl: null, isMe: false, blocked: false, blockedInSocial: true };
    const items = cardItems(card, t);
    assert.deepEqual(labels(items), ["Blocked in Community: unblock in Settings"]);
    assert.deepEqual(items[0].ask, { kind: "social" });
    // Blocked here as well: Unblock lifts this club's block (the Social one stays, as Social says).
    assert.deepEqual(labels(cardItems({ ...card, blocked: true }, t)), ["Unblock Rua"]);
  });

  test("a blocked player nobody can see any more is still listed, as \"a player\"", () => {
    assert.equal(blockedName({ name: null }, t), "A player");
    assert.equal(blockedName({ name: "Rua G." }, t), "Rua G.");
  });
});

test("every new line is in Vietnamese too, with the same {placeholders}", () => {
  const keys = (Object.keys(en) as AppKey[]).filter((k) => k.startsWith("sf_"));
  assert.ok(keys.length >= 10);
  const vars = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
  for (const k of keys) {
    assert.ok(vi[k] && vi[k] !== en[k], `${k} is translated`);
    assert.deepEqual(vars(vi[k]), vars(en[k]), k);
  }
});

describe("Settings → Report a safety concern", () => {
  const src = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

  test("shown to every signed-in member, not only with Social or the Marketplace: every club has Arena notes, pair names and photos", () => {
    const lazy = src("../src/screens/settings/LazySocial.tsx");
    assert.doesNotMatch(lazy, /if \(!social && !market\) return null/, "the part isn't skipped for a club without Social");
    assert.match(lazy, /if \(!who\) return null/);
    const part = src("../src/screens/settings/Social.tsx");
    const body = part.slice(part.indexOf("export function SocialSettings"), part.indexOf("function BlockedPeople"));
    assert.doesNotMatch(body, /if \(!social && !marketOn\) return null/);
    assert.match(body, /\{\(social \|\| marketOn\) && <BlockedPeople/, "Blocked people stays Social's and the Marketplace's");
    assert.match(body, /\n\s*<SafetyContact /, "the safety card is outside that condition");
  });
});


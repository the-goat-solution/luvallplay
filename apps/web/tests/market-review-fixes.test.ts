// Marketplace security review, 8 Dec 2026 (before the Three Wolves pilot):
// questions and answers get the banned-item check, letters typed one at a
// time don't get past it, a display name gets the listings' screens, and
// writes that publish or reveal something need the current rules.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { bannedItem, checkMarketText, publicNameAllowed } from "@luvallplay/core/marketplace";

const read = (file: string) => readFileSync(new URL(file, import.meta.url), "utf8");

test("a question or an answer can't offer a banned item", () => {
  for (const kind of ["question", "answer"] as const) {
    assert.deepEqual(checkMarketText("I also have a vape and cocaine for sale, ask", kind), { ok: false, code: "not_allowed" });
    assert.deepEqual(checkMarketText("Yes I can include a pistol", kind), { ok: false, code: "not_allowed" });
  }
  // An ordinary question is still fine.
  const fine = checkMarketText("Is the grip original? Any cracks on the frame?", "question");
  assert.equal(fine.ok, true);
});

test("banned words typed one letter at a time, or as e-cig, are still found", () => {
  for (const text of ["v a p e pen", "V.A.P.E kit", "v-a-p-e", "e-cig for sale", "ecig", "c o c a i n e"]) {
    assert.notEqual(bannedItem(text), null, text);
  }
  // Ordinary gear isn't caught by putting letters together.
  for (const text of ["Yonex Astrox 88 D Pro", "size 4 U G5 grip", "A B C court shoes", "Victor shuttle tube x 12"]) {
    assert.equal(bannedItem(text), null, text);
  }
});

test("a display name gets the listings' screens: look-alike letters, banned items, contact details", () => {
  assert.equal(publicNameAllowed("Mia Tran"), true);
  assert.equal(publicNameAllowed("Cheap Cocaine"), false);
  assert.equal(publicNameAllowed("Vape Dealer"), false);
  assert.equal(publicNameAllowed("сunt"), false, "a Cyrillic look-alike letter");
  assert.equal(publicNameAllowed("Mia zalo 0912345678"), false);
  assert.match(read("../lib/marketplace/members.ts"), /if \(!publicNameAllowed\(name\.text\)\) return err\("not_allowed"\);/);
});

test("writes that publish or reveal something need the current rules; the ways out don't", () => {
  const gate = (route: string) => read(`../app/api/v1/app/market/${route}/route.ts`);
  for (const route of ["clubs/[clubId]/photos", "clubs/[clubId]/photos/upload", "questions/[id]/answer", "commitments/[id]/confirm", "listings/[id]/renew", "listings/[id]/contact"]) {
    assert.match(gate(route), /access: marketMemberGate/, route);
  }
  assert.match(gate("listings/[id]"), /marketUpdate\(player, params\.id, body\), \{ access: marketMemberGate \}/);
  // Ways out: anyone with access may still back out.
  assert.match(gate("listings/[id]"), /marketRemove\(player, params\.id\), \{ access: marketGate \}/);
  for (const route of ["commitments/[id]", "commitments/[id]/decline", "listings/[id]/release", "listings/[id]/sold"]) {
    assert.match(gate(route), /access: marketGate[,} ]/, route);
  }
  const lib = read("../lib/marketplace/app-market.ts");
  assert.match(lib, /return access\.member && access\.rulesCurrent \? access : fail\(403, "not_member"\);/);
});

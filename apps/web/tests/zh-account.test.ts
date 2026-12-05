// Chinese (Simplified, "zh") as an account language (build plan Z1, docs/i18n/zh-chinese.md). The column players.lang is
// plain text, so "zh" needs no migration; what has to hold is that the app hears it back while everything the server
// writes (emails, notices, the admin) stays English for it: never a crash, never Vietnamese. No database.
import { test } from "node:test";
import assert from "node:assert/strict";
import { serverLang } from "@luvallplay/i18n";
import { accountLangSchema, langSchema, languageRequest, sessionResponse } from "@luvallplay/api/schemas";
import { emailChannel } from "../lib/messages/channels/email.ts";
import { mapPlayer, type PlayerRow } from "../lib/player-db.ts";

const row = (lang: string): PlayerRow => ({
  id: 7, email: "a@b.co", first_name: "Wei", last_name: "Chen", display_name: null, phone: null, phone_e164: null, phone_verified_at: null,
  lang, stripe_customer_id: null, leaderboard_visible: true, minigame_name: null, created_via: "signup", claimed_at: null, welcome_sent_at: null,
  welcome_card_dismissed_at: null, install_hint_shown_at: null, installed_at: null, created_at: new Date("2026-12-05T00:00:00Z"),
});

test("the account language accepts zh; te reo Maori and anything else are still refused", () => {
  for (const ok of ["en", "vi", "zh"]) assert.equal(accountLangSchema.safeParse(ok).success, true, ok);
  for (const bad of ["mi", "zh-Hans", "ZH", "", "fr"]) assert.equal(accountLangSchema.safeParse(bad).success, false, bad);
  assert.equal(languageRequest.safeParse({ lang: "zh" }).success, true);
  assert.equal(languageRequest.safeParse({ lang: "mi" }).success, false);
});

test("responses never carry zh in `lang` (apps already released only know en and vi): zh is in uiLang", () => {
  assert.deepEqual(langSchema.options, ["en", "vi"]);
  const session = (lang: string, uiLang: string) => sessionResponse.safeParse({ player: { id: 7, email: "a@b.co", firstName: "W", lastName: "C", displayName: "W", lang, uiLang, avatarUrl: null, phoneVerified: false }, signedInAt: "2026-12-05T00:00:00.000Z" }).success;
  assert.equal(session("en", "zh"), true);
  assert.equal(session("zh", "zh"), false);
});

test("a zh account is zh to the app and English to everything the server writes", () => {
  const zh = mapPlayer(row("zh"));
  assert.equal(zh.accountLang, "zh");
  assert.equal(zh.lang, "en", "server-sent text reads English for zh, not Vietnamese");
  assert.equal(mapPlayer(row("vi")).lang, "vi");
  assert.equal(mapPlayer(row("vi")).accountLang, "vi");
  assert.equal(mapPlayer(row("en")).accountLang, "en");
  // An unknown stored value never crashes and reads English everywhere.
  assert.equal(mapPlayer(row("mi")).accountLang, "en");
  assert.equal(mapPlayer(row("mi")).lang, "en");
  // The session answer the app reads is valid with it.
  const answer = { player: { id: 7, email: "a@b.co", firstName: "Wei", lastName: "Chen", displayName: "Wei C.", lang: zh.lang, uiLang: zh.accountLang, avatarUrl: null, phoneVerified: false }, signedInAt: "2026-12-05T00:00:00.000Z" };
  assert.equal(sessionResponse.safeParse(answer).success, true);
});

test("serverLang: Vietnamese only for vi", () => {
  assert.equal(serverLang("vi"), "vi");
  for (const l of ["en", "zh", "mi", "", null, undefined]) assert.equal(serverLang(l), "en", String(l));
});

test("an announcement email to a Chinese reader is the English one", async () => {
  const sent: { cta?: { label: string } }[] = [];
  const channel = emailChannel({ send: async (m) => void sent.push(m), configured: () => true });
  const recipient = { memberId: 1, name: "Wei", lang: "zh", email: "a@b.co" };
  const result = await channel.send({ clubName: "Club", subject: "Hello", body: "Body", path: "/inbox/1" } as never, recipient);
  assert.equal(result.ok, true);
  assert.equal(sent[0]?.cta?.label, "Open");
});

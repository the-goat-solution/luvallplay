// Chinese, Simplified script ("zh") for the players' app's own per-screen namespaces (Compete's board, skill ratings,
// open matches, the rotating-partner card, phone sign-in). The app's main words are in ./app-zh.ts, which re-exports
// `zhNs`, so ONE lazy chunk carries all of Chinese and nothing of it is in the first screen's JavaScript.
//
// Phase Z1 has only the phone sign-in's method labels (sign-in is part of the shell slice). Z2 fills in the rest: one
// PartialMessages per namespace; a key left out reads in English at runtime (apps/app/src/lib/ns-words.ts). When a
// namespace is added to the app, add its slot here (same name as in ./mi-namespaces.ts); the coverage script
// (packages/i18n/scripts/zh-coverage.ts) finds it on its own. EVERY STRING IS A FIRST DRAFT for a fluent Mandarin
// speaker (docs/i18n/zh-chinese.md); keep the same {placeholders} as English (a test checks it) and never translate
// brand names (Luvallplay, Wolf Vision, Wolf Points).
import type { PartialMessages } from "./format.ts";
import type { CompeteKey } from "./compete.ts";
import type { OpenMatchesKey } from "./open-matches.ts";
import type { RatingsKey } from "./ratings.ts";
import type { RotationKey } from "./rotation.ts";
import type { SigninPhoneKey } from "./signin-phone.ts";

const compete: PartialMessages<CompeteKey> = {};
const ratings: PartialMessages<RatingsKey> = {};
const openMatches: PartialMessages<OpenMatchesKey> = {};
const rotation: PartialMessages<RotationKey> = {};

const signinPhone: PartialMessages<SigninPhoneKey> = {
  signin_method_label: "登录方式",
  signin_method_email: "邮箱",
  signin_method_phone: "手机",
  signin_phone: "手机号码",
};

/** Keyed by the name the screen asks for (apps/app/src/lib/ns-words.ts), as ./mi-namespaces.ts's `miNs`. */
export const zhNs = { compete, ratings, openMatches, rotation, signinPhone };

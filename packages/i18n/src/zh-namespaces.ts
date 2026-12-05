// Chinese, Simplified script ("zh") for the players' app's own per-screen namespaces (Compete's board, skill ratings,
// open matches, the rotating-partner card, phone sign-in). The app's main words are in ./app-zh.ts, which re-exports
// `zhNs`, so ONE lazy chunk carries all of Chinese and nothing of it is in the first screen's JavaScript.
//
// Phase Z2 split them over four files (zh-ns-b.ts, zh-ns-c.ts, zh-ns-d.ts, and since the pairs ladder zh-ns-e.ts, and the app's main words in app-zh.ts) which this file
// gathers into the one `zhNs` the app and the coverage script read. Each is one PartialMessages per namespace; a key left out reads in English at runtime (apps/app/src/lib/ns-words.ts). When a
// namespace is added to the app, add its slot here (same name as in ./mi-namespaces.ts); the coverage script
// (packages/i18n/scripts/zh-coverage.ts) finds it on its own. EVERY STRING IS A FIRST DRAFT for a fluent Mandarin
// speaker (docs/i18n/zh-chinese.md); keep the same {placeholders} as English (a test checks it) and never translate
// brand names (Luvallplay, Wolf Vision, Wolf Points).
import { zhNsB } from "./zh-ns-b.ts";
import { zhNsC } from "./zh-ns-c.ts";
import { zhNsD } from "./zh-ns-d.ts";
import { zhNsE } from "./zh-ns-e.ts";

/** Keyed by the name the screen asks for (apps/app/src/lib/ns-words.ts), as ./mi-namespaces.ts's `miNs`. */
export const zhNs = { ...zhNsB, ...zhNsC, ...zhNsD, ...zhNsE };

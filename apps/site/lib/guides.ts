// The shape of the "What you can do" page (build sheet 3.4) and the club setup
// kit (3.6). The words are in lib/messages.ts (`wycd`, `kit`); this file says
// which feature each line is about, so its chip (live, early access, coming
// soon) comes from the availability list and can never say more than the
// platform does.
import type { Availability, AvailabilityItem } from "./types";

export const WYCD_PATH = "/what-you-can-do";
export const KIT_PATH = "/club-setup";

export type SectionId = "play" | "compete" | "track" | "belong";

/**
 * Each section, its icon (from the site's icon set) and its features: the id of
 * the line in `messages.wycd.sections[id].items`, and the availability keys the
 * feature stands on. A feature with two keys is only as available as its
 * weakest one (the weekly recap needs Community and Skill ratings).
 */
export const WYCD_SECTIONS = [
  { id: "play", icon: "calendar", items: [["poll", ["polls"]], ["lineup", ["polls"]], ["open", ["polls"]], ["rotation", ["matchDay"]]] },
  { id: "compete", icon: "flag", items: [["score", ["polls"]], ["challenge", ["challenges"]], ["board", ["rankings"]]] },
  { id: "track", icon: "arc", items: [["rating", ["ratings"]], ["profile", ["ratings"]], ["recap", ["social", "ratings"]]] },
  { id: "belong", icon: "heart", items: [["community", ["social"]], ["club", ["finder"]]] },
] as const satisfies readonly { id: SectionId; icon: string; items: readonly (readonly [string, readonly string[]])[] }[];

export type PlaybookStep = "mon" | "mid" | "sun";
export const PLAYBOOK = [
  ["mon", "calendar"],
  ["mid", "court"],
  ["sun", "star"],
] as const satisfies readonly (readonly [PlaybookStep, string])[];

export const KIT_STEPS = ["signin", "modules", "join", "profiles", "poll", "night"] as const;
export type KitStep = (typeof KIT_STEPS)[number];

/** Real screenshots of the app, when the owner supplies them (see SHOTS). */
export type Shot = { src: string; width: number; height: number; alt: { en: string; vi: string } };

/**
 * Screenshots by section. None are listed on purpose: the repository holds
 * only illustrations with invented names and numbers (apps/web/public/features),
 * and this page shows no numbers or interface that are not real. When the
 * owner supplies a real capture, put the file in apps/site/public/screens/
 * and add it here, e.g.
 *   play: { src: "/screens/play-poll.webp", width: 750, height: 1334, alt: { en: "…", vi: "…" } }
 * tests/guides.test.ts checks the file exists and has alt text in both languages.
 */
export const SHOTS: Partial<Record<SectionId, Shot>> = {};

const RANK: Record<AvailabilityItem["status"], number> = { live: 0, limited: 1, soon: 2 };

/**
 * The state a feature stands in: the weakest of the lines it rests on. An
 * unknown key counts as "soon" (the same rule as notYetLive in lib/site.ts);
 * with no lines at all there is nothing to say.
 */
export function weakest(content: { availability: Availability }, keys: readonly string[]): AvailabilityItem | undefined {
  let worst: AvailabilityItem | undefined;
  for (const key of keys) {
    const item = content.availability.items.find((i) => i.key === key);
    if (!item) return { _key: key, key, group: "players", status: "soon", name: { en: key, vi: key }, note: { en: "", vi: "" } };
    if (!worst || RANK[item.status] > RANK[worst.status]) worst = item;
  }
  return worst;
}

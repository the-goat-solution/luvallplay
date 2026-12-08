// The Arena's words: the website's own dictionary (packages/i18n "arena"),
// with the club's terms filled in and the three lines that name Three
// Wolves swapped for the club's own name. Rank names come from the ladder.
import { useCallback } from "react";
import { arena } from "@luvallplay/i18n/arena";
import { setTerms, type Vars } from "@luvallplay/i18n/format";
import { LADDER, rankName } from "@luvallplay/core/ranks";
import { useCurrentClub, useLang } from "../../hooks.tsx";
import { useNs } from "../../lib/ns-words.ts";
import { ARENA_COPY } from "./copy.ts";

export type ArenaKey = keyof typeof arena.en | keyof typeof ARENA_COPY.en;
export type ArenaT = (key: ArenaKey, vars?: Vars) => string;

export function useArenaT() {
  const { config } = useCurrentClub();
  const lang = useLang();
  const clubName = config?.club.name ?? "";
  const terms = config?.terms ?? null;
  // The website's words, and the app's shorter copy over them (the copy wins), each in the person's language (Chinese too).
  const site = useNs("arena", arena);
  const copy = useNs("arenaCopy", ARENA_COPY);
  const t: ArenaT = useCallback(
    (key, vars) => {
      setTerms(terms ?? { pointsName: "", visionName: "" });
      const own = (k: string): string | null => (k in ARENA_COPY.en ? copy(k as keyof typeof ARENA_COPY.en) : k in arena.en ? site(k as keyof typeof arena.en) : null);
      if (key === "eyebrow") return own("seg_challenges") ?? key;
      if (key === "invite_text") return [own("team_title"), clubName].filter(Boolean).join(" · ");
      if (key in ARENA_COPY.en) return copy(key as keyof typeof ARENA_COPY.en, vars);
      return key in arena.en ? site(key as keyof typeof arena.en, vars) : key;
    },
    [site, copy, terms, clubName],
  );
  const rank = useCallback((index: number) => rankName(LADDER[Math.max(0, Math.min(LADDER.length - 1, index))], lang), [lang]);
  return { t, rank, lang };
}

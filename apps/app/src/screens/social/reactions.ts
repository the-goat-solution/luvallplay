// How each reaction type (build sheet C8a; the set is REACTIONS in @luvallplay/core/social) is drawn and named: an icon of
// the app's own set and a word, never an emoji (build sheet, Community track: "No new colours, no emoji").
import type { Reaction } from "@luvallplay/core/social";
import type { SocialKey } from "@luvallplay/i18n/social";
import type { IconName } from "../../components/Icon.tsx";

export const REACTION_ICON: Record<Reaction, IconName> = {
  kudos: "heart",
  well_played: "trophy",
  fire: "flame",
  brilliant: "star",
  funny: "smile",
};

export const REACTION_WORD: Record<Reaction, SocialKey> = {
  kudos: "reaction_kudos",
  well_played: "reaction_well_played",
  fire: "reaction_fire",
  brilliant: "reaction_brilliant",
  funny: "reaction_funny",
};

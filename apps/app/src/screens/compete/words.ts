// Compete's board's own words (packages/i18n, the `compete` namespace: loaded with this screen, not the first one).
// Te reo Maori's words, where it has them, come from lib/ns-words.ts; the rest read in English.
import type { Vars } from "@luvallplay/i18n/format";
import { compete, type CompeteKey } from "@luvallplay/i18n/compete";
import { useNs } from "../../lib/ns-words.ts";

export function useCompeteT(): (key: CompeteKey, vars?: Vars) => string {
  return useNs("compete", compete);
}

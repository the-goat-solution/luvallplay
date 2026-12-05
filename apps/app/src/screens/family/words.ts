// The Family section's own words (packages/i18n, the `juniors` namespace).
import type { Vars } from "@luvallplay/i18n/format";
import { juniors, type JuniorsKey } from "@luvallplay/i18n/juniors";
import { useNs } from "../../lib/ns-words.ts";

export type FamilyT = (key: JuniorsKey, vars?: Vars) => string;

export function useFamilyT(): FamilyT {
  return useNs("juniors", juniors);
}

/** The message for a refusal's code, or the general one. */
export function errorKey(code: string | undefined): JuniorsKey {
  const key = `err_${code}` as JuniorsKey;
  return code && key in juniors.en ? key : "err_generic";
}

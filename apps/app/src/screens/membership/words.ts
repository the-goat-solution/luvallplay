// The membership screens' words: the app's, plus membership's newer ones (paying cash at the club, changing or
// cancelling a plan) from their own namespace (@luvallplay/i18n/membership-cash), which loads with these screens
// rather than with the first one.
import { useMemo } from "react";
import type { AppKey } from "@luvallplay/i18n/app";
import type { Vars } from "@luvallplay/i18n/format";
import { membershipCash, type MembershipCashKey } from "@luvallplay/i18n/membership-cash";
import { useNs } from "../../lib/ns-words.ts";
import { usePlace } from "../me/parts.tsx";

export type MembershipKey = AppKey | MembershipCashKey;
export type MembershipT = (key: MembershipKey, vars?: Vars) => string;

const own = (key: string): key is MembershipCashKey => Object.hasOwn(membershipCash.en, key);

/** usePlace(), with a `t` that also knows membership's own words. */
export function useMembershipPlace() {
  const place = usePlace();
  const cashT = useNs("membershipCash", membershipCash);
  const appT = place.t;
  const t = useMemo<MembershipT>(() => (key, vars) => (own(key) ? cashT(key, vars) : appT(key, vars)), [cashT, appT]);
  return { ...place, t };
}

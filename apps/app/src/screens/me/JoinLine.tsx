// Home's way into the club (screens/me/Membership.tsx has My profile's cards; this is apart so that Home's first
// screen carries only this line): one line in the status card, the plans themselves on /membership.
import { Link } from "@tanstack/react-router";
import { useEnterClub } from "../../hooks.tsx";
import { ScopeTag } from "../../components/ClubTag.tsx";
import { money } from "../../lib/format.ts";
import type { Me } from "./data.ts";
import { daysName, usePlace } from "./parts.tsx";

/** Home's status card: "Membership from $48 / 4 weeks · Fridays" and Join (the plans are on /membership). */
export function JoinLine({ join }: { join: NonNullable<Me["join"]> }) {
  const { t, currency } = usePlace();
  const enter = useEnterClub();
  const days = join.days.map((d) => daysName(t, d)).join(" · ");
  return (
    <div className="notice alert-inline join join-line">
      <ScopeTag quiet />
      <p className="alert-text">
        {t("home_join_line", { price: money(join.monthly, currency) })}
        {days ? ` · ${days}` : ""}
      </p>
      <div>
        <Link to="/membership" className="button button-small button-primary" onClick={enter}>{t("home_join")}</Link>
      </div>
    </div>
  );
}

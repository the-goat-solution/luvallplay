// The membership card (what they have) and the join card (the way in), as on
// the website. Managing or joining opens the Membership screen (/membership).
// On Home the way in is one line in the status card (JoinLine); the plans
// themselves are on /membership.
import { standingKind } from "./standing.ts";
import type { Me } from "./data.ts";
import { dayLabel, money } from "../../lib/format.ts";
import { Link } from "@tanstack/react-router";
import { useId } from "react";
import { useEnterClub } from "../../hooks.tsx";
import { ScopeTag } from "../../components/ClubTag.tsx";
import { daysName, planName, usePlace } from "./parts.tsx";
import { Icon } from "../../components/Icon.tsx";

type Membership = NonNullable<Me["membership"]>;

const STATUS = {
  active: "mem_status_active",
  ending: "mem_status_ending",
  upcoming: "mem_status_upcoming",
  past_due: "mem_status_past_due",
} as const;

export function MembershipCard({ m }: { m: Membership }) {
  const { t, locale } = usePlace();
  const id = useId();
  const enter = useEnterClub();
  const kind = standingKind(m);
  const when =
    kind === "starts"
      ? t("mem_starts_on", { date: dayLabel(m.periodStart, locale) })
      : kind === "renews"
        ? t("mem_renews_on", { date: dayLabel(m.periodEnd, locale) })
        : t("mem_ends_on", { date: dayLabel(m.periodEnd, locale) });
  return (
    <section className="card stack membership" aria-labelledby={id}>
      <ScopeTag />
      <div className="card-head">
        <div className="stack-tight">
          <h2 className="title" id={id}>{t("mem_plan_line", { plan: planName(t, m.plan), day: daysName(t, m.day) })}</h2>
          {(kind === "past_due" || !m.autoRenews || m.method === "cash" || m.method === "bank_transfer") && (
            <p className="muted small">
              {kind === "past_due" ? t("mem_past_due_note") : m.autoRenews ? "" : t("mem_one_time")}
              {m.method === "cash" ? `${m.autoRenews ? "" : " · "}${t("mem_cash")}` : m.method === "bank_transfer" ? `${m.autoRenews ? "" : " · "}${t("mem_bank_transfer")}` : ""}
            </p>
          )}
        </div>
        <span className={`status status-${m.status}`}>{t(STATUS[m.status])}</span>
      </div>
      <dl className="stats">
        <div className="stat">
          <dt>{t("mem_days_left")}</dt>
          <dd className="stat-value">{m.daysLeft}</dd>
        </div>
        {kind !== "past_due" && <div className="stat">
          <dt>{m.autoRenews ? t("mem_auto_renews") : t("mem_period", { start: dayLabel(m.periodStart, locale), end: dayLabel(m.periodEnd, locale) })}</dt>
          <dd className="stat-when">{when}</dd>
        </div>}
      </dl>
      {m.next && <p className="muted small icon-line"><Icon name="check" size={16} />{t("mem_continuation", { plan: planName(t, m.next.plan), date: dayLabel(m.next.periodStart, locale, true) })}</p>}
      <div><Link to="/membership" className="button" onClick={enter}>{t("me_manage")}</Link></div>
    </section>
  );
}

export function JoinCard({ join }: { join: NonNullable<Me["join"]> }) {
  const { t, currency } = usePlace();
  const id = useId();
  const enter = useEnterClub();
  return (
    <section className="card stack join" aria-labelledby={id}>
      <ScopeTag />
      <div className="stack-tight">
        <h2 className="title" id={id}>{t("mem_join_title")}</h2>
      </div>
      <ul className="plans">
        <li className="plan">
          <span className="plan-name">{t("mem_monthly")}</span>
          <span className="plan-price">
            {money(join.monthly, currency)} <span className="muted small">{t("mem_per_4w")}</span>
          </span>
        </li>
        <li className="plan plan-best">
          <span className="plan-name">
            {t("mem_quarterly")} <span className="tag">{t("mem_best_value")}</span>
          </span>
          <span className="plan-price">
            {money(join.quarterly, currency)} <span className="muted small">{t("mem_per_12w")}</span>
          </span>
        </li>
      </ul>
      {join.days.length > 0 && <p className="muted small">{join.days.map((d) => daysName(t, d)).join(" · ")}</p>}
      <div><Link to="/membership" className="button button-accent" onClick={enter}>{t("me_join")}</Link></div>
    </section>
  );
}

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

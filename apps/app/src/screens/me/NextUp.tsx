// The status card at the top of Home (docs/design/home-makeover.md §4): the
// next play day they're in, with "Can't make it" on a membership day, and
// beside it (`children`) what needs doing about where they stand: a payment
// that didn't go through, a membership ending, or the way in to a club.
//
// The day is on a tile as on the calendar below (the weekday and the date),
// with a chip when it is near ("Tomorrow"), over a court drawn in lines; a
// member also sees their days left and when it ends. Under the day: its place
// in a maps app and the day (or the club's schedule) in a calendar (DayLinks).
import { standingKind } from "./standing.ts";
import { useState, type ReactNode } from "react";
import type { Me, PlayDay } from "./data.ts";
import { useAbsence } from "./data.ts";
import { dayLabel, dayTile, timeRange } from "../../lib/format.ts";
import { daysUntil, todayAt, whenNear } from "../../lib/home.ts";
import { usePlace } from "./parts.tsx";
import { CourtArt } from "../../components/CourtArt.tsx";
import { ScopeTag } from "../../components/ClubTag.tsx";
import { useClubLook } from "../../components/club-look.ts";
import type { ClubConfig } from "../../hooks.tsx";
import { Icon } from "../../components/Icon.tsx";
import { DayLinks, DaySheet, type DaySheetKind } from "./DayLinks.tsx";

type Membership = NonNullable<Me["membership"]>;

/** A member's place in the cycle: the days left, and the plan and when it ends or renews. */
function Standing({ m }: { m: Membership }) {
  const { t, locale } = usePlace();
  const kind = standingKind(m);
  const when = kind === "past_due" ? t("mem_past_due_note") : kind === "starts" ? t("mem_starts_on", { date: dayLabel(m.periodStart, locale) }) : kind === "renews" ? t("mem_renews_on", { date: dayLabel(m.periodEnd, locale) }) : t("mem_ends_on", { date: dayLabel(m.periodEnd, locale) });
  return (
    <p className="hero-standing">
      <span className="hero-stat-value">{m.daysLeft}</span> {t(m.daysLeft === 1 ? "home_days_left_one" : "home_days_left")} · {when}
    </p>
  );
}

/** What they have going: play days in a row (two or more), else their place on this month's attendance board. One chip, not two. */
function Going({ stats }: { stats: Me["stats"] }) {
  const { t } = usePlace();
  const streak = stats.streak >= 2;
  if (!streak && !stats.monthRank) return null;
  return (
    <ul className="hero-chips">
      {streak && <li className="hero-chip"><Icon name="flame" size={16} />{t("home_streak", { n: stats.streak })}</li>}
      {!streak && stats.monthRank ? <li className="hero-chip"><Icon name="star" size={16} />{t("home_month_rank", { n: stats.monthRank })}</li> : null}
    </ul>
  );
}

/** `config`: the club whose day it is, for its look (components/club-look.ts). */
export function NextUp({ day, config, membership, stats, children }: { day: PlayDay | null; config?: ClubConfig | null; membership?: Membership | null; stats?: Me["stats"] | null; children?: ReactNode }) {
  const look = useClubLook(config);
  const { t, locale, timezone } = usePlace();
  const absence = useAbsence();
  const side = Array.isArray(children) ? children.some(Boolean) : !!children;
  const tile = day ? dayTile(day.date, locale) : null;
  const near = day ? whenNear(daysUntil(day.date, todayAt(timezone))) : null;
  const [sheet, setSheet] = useState<DaySheetKind | null>(null);
  return (
    <>
    <section ref={look} className="card stack hero next-up" aria-labelledby="next-up-title">
      <CourtArt />
      <div className="hero-head">
        <h2 id="next-up-title">{t("me_next_up")}</h2>
        {day && <ScopeTag />}
      </div>
      <div className={`next-up-body${side ? " has-side" : ""}`}>
        <div className="stack-tight next-up-day">
          {!day || !tile ? (
            <div className="next-up-empty">
              <span className="next-tile next-tile-empty" aria-hidden="true"><Icon name="shuttle" size={26} /></span>
              <p className="muted">{t("me_next_none")}</p>
            </div>
          ) : (
            <>
              <div className="next-up-main">
                <div className="next-tile" aria-hidden="true">
                  <span className="next-tile-weekday">{tile.weekday}</span>
                  <span className="next-tile-day">{tile.day}</span>
                </div>
                <div className="stack-tight next-up-text">
                  <p className="next-date">{dayLabel(day.date, locale)}</p>
                  <p className="muted next-where">{[timeRange(day.startTime, day.endTime, locale, timezone), day.location].filter(Boolean).join(" · ")}</p>
                  <div className="next-tags">
                    <span className="tag">{day.booked ? t("me_next_booked") : t("me_next_included")}</span>
                    {near && (
                      <span className="tag tag-near">
                        {near.kind === "days" ? t("home_when_days", { n: near.n }) : near.kind === "today" ? t("home_when_today") : t("home_when_tomorrow")}
                      </span>
                    )}
                  </div>
                </div>
              </div>
              <DayLinks day={day} onOpen={setSheet}>
                {day.included && !day.booked && (
                  <button
                    type="button"
                    className={`button button-small ${day.absent ? "button-primary" : ""}`}
                    aria-pressed={day.absent}
                    onClick={() => absence.change({ date: day.date, absent: !day.absent })}
                  >
                    {day.absent ? t("cal_undo_absence") : t("cal_cant_make_it")}
                  </button>
                )}
              </DayLinks>
              {day.absent && <p className="muted">{t("cal_absent")}</p>}
              {absence.waits(day.date) && <p className="muted small" role="status">{t("cal_queued")}</p>}
            </>
          )}
        </div>
        {side && <div className="stack-tight next-up-side">{children}</div>}
      </div>
      {membership && <Standing m={membership} />}
      {stats && <Going stats={stats} />}
    </section>
    <DaySheet kind={sheet} day={day} onClose={() => setSheet(null)} />
    </>
  );
}

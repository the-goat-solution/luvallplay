// The status block at the top of Home (docs/design/home-makeover.md §4, made compact by docs/design/app-restructure):
// the next play day they're in, on one row (the day on a tile, the date and when it is near, the time and the place),
// then one quiet line of where they stand (included or booked; a member's days left and when it renews), what needs
// doing (`children`: a payment that didn't go through, a membership ending, the way in to a club), and one row of
// actions: "Play calendar", which opens the calendar inside this same block (`calendar`), and "Can't make it" on a
// membership day. Directions and "Add to calendar" are behind the "···" beside the day (DayLinks.tsx has the sheets).
//
// The calendar: closed unless the person opened it (kept on this device, store.calOpen), or there is no next play day
// and there are days to pick from. Its button says whether it is open (aria-expanded) and names what it opens.
import { standingKind } from "./standing.ts";
import { Fragment, useId, useState, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { hub } from "@luvallplay/i18n/hub";
import { store } from "../../app.ts";
import { usePrefs, useScopeClub } from "../../hooks.tsx";
import type { Me, PlayDay } from "./data.ts";
import { useAbsence } from "./data.ts";
import { dayLabel, dayTile, timeRange } from "../../lib/format.ts";
import { daysUntil, todayAt, whenNear } from "../../lib/home.ts";
import { navV2Enabled } from "../../lib/nav-flag.ts";
import { useNs } from "../../lib/ns-words.ts";
import { usePlace } from "./parts.tsx";
import { ScopeTag } from "../../components/ClubTag.tsx";
import { useClubLook, type LookSource } from "../../components/club-look.ts";
import { Icon } from "../../components/Icon.tsx";
import { OverflowMenu, type MenuItem } from "../../components/OverflowMenu.tsx";
import { DaySheet, type DaySheetKind } from "./DayLinks.tsx";

type Membership = NonNullable<Me["membership"]>;

/** A member's place in the cycle, in a few words: "5 days left · Renews Fri, 29 Jan". */
function useStanding(m: Membership | null | undefined): string | null {
  const { t, locale } = usePlace();
  if (!m) return null;
  const kind = standingKind(m);
  const when = kind === "past_due" ? t("mem_past_due_note") : kind === "starts" ? t("mem_starts_on", { date: dayLabel(m.periodStart, locale) }) : kind === "renews" ? t("mem_renews_on", { date: dayLabel(m.periodEnd, locale) }) : t("mem_ends_on", { date: dayLabel(m.periodEnd, locale) });
  return `${m.daysLeft} ${t(m.daysLeft === 1 ? "home_days_left_one" : "home_days_left")} · ${when}`;
}

/**
 * `config`: the club whose day it is, for its look (components/club-look.ts). `calendar`: the Play calendar, drawn
 * inside the block when it is open; `days`: how many play days it has (none: the button is not there).
 */
export function NextUp({ day, config, membership, calendar, days = 0, children }: { day: PlayDay | null; config?: LookSource; membership?: Membership | null; calendar?: ReactNode; days?: number; children?: ReactNode }) {
  const look = useClubLook(config);
  const { t, locale, timezone, webUrl } = usePlace();
  const w = useNs("hub", hub);
  const absence = useAbsence();
  const scope = useScopeClub();
  const { calOpen } = usePrefs();
  const calId = useId();
  const side = Array.isArray(children) ? children.some(Boolean) : !!children;
  const tile = day ? dayTile(day.date, locale) : null;
  const near = day ? whenNear(daysUntil(day.date, todayAt(timezone))) : null;
  const standing = useStanding(membership);
  const [sheet, setSheet] = useState<DaySheetKind | null>(null);
  // Nothing coming up, and days to pick from: the calendar is where to go, so it starts open.
  const [open, setOpen] = useState(calOpen || (!day && days > 0));
  const toggle = () => {
    setOpen(!open);
    store.set({ calOpen: !open });
  };
  const place = day?.location?.trim() || null;
  const more: MenuItem[] = [
    ...(place ? [{ label: t("next_map"), onSelect: () => setSheet("map") }] : []),
    ...(day && webUrl ? [{ label: t("next_calendar"), onSelect: () => setSheet("calendar") }] : []),
  ];
  const cant = !!day && day.included && !day.booked;
  return (
    <>
      <section ref={look} className="next-block" aria-labelledby="next-up-title" data-open={open && calendar ? "" : undefined}>
        <div className="card hero next-up">
          <div className="next-up-main">
            {day && tile ? (
              <div className="next-tile" aria-hidden="true">
                <span className="next-tile-weekday">{tile.weekday}</span>
                <span className="next-tile-day">{tile.day}</span>
              </div>
            ) : (
              <span className="next-tile next-tile-empty" aria-hidden="true"><Icon name="shuttle" size={22} /></span>
            )}
            <div className="next-up-text">
              <div className="next-kicker">
                <h2 id="next-up-title">{t("me_next_up")}</h2>
                {day && near && (
                  <span className="tag tag-near">
                    {near.kind === "days" ? t("home_when_days", { n: near.n }) : near.kind === "today" ? t("home_when_today") : t("home_when_tomorrow")}
                  </span>
                )}
              </div>
              {day ? (
                <>
                  {/* A date too long for a narrow phone breaks after the weekday's comma, never inside "11 thg 12". */}
                  <p className="next-date">{dayLabel(day.date, locale).split(", ").map((part, i, all) => <Fragment key={i}><span className="keep-together">{part}</span>{i < all.length - 1 ? ", " : ""}</Fragment>)}</p>
                  <p className="next-where">{[timeRange(day.startTime, day.endTime, locale, timezone), day.location].filter(Boolean).join(" · ")}</p>
                </>
              ) : (
                <p className="next-where">{t(days > 0 ? "me_next_none" : "cal_none")}</p>
              )}
            </div>
            {more.length > 0 && <OverflowMenu label={w("next_more")} items={more} className="next-more" />}
          </div>
          {day && (
            <p className="next-status">
              {/* With several clubs: whose day it is, and with the new navigation the way into that club's page. */}
              {scope && navV2Enabled() ? <Link to="/c/$club" params={{ club: scope.slug }} className="next-club"><ScopeTag quiet /></Link> : <ScopeTag quiet />}
              <span className="icon-line"><Icon name="check" size={16} />{day.absent ? t("cal_absent") : day.booked ? t("me_next_booked") : t("me_next_included")}</span>
              {standing && <span className="next-standing">{standing}</span>}
            </p>
          )}
          {!day && standing && <p className="next-status"><span className="next-standing">{standing}</span></p>}
          {day && absence.waits(day.date) && <p className="next-status" role="status">{t("cal_queued")}</p>}
          {side && <div className="stack-tight next-up-side">{children}</div>}
          {(calendar || cant) && (
            <div className="next-up-foot">
              {calendar && days > 0 ? (
                <button type="button" className="next-cal-toggle" aria-expanded={open} aria-controls={calId} onClick={toggle}>
                  <Icon name="calendar" size={18} />
                  <span>{w("cal_toggle")}</span>
                  <Icon name="chevronDown" size={18} className="next-cal-chevron" />
                </button>
              ) : <span />}
              {cant && day && (
                <button type="button" className="button button-small next-cant" aria-pressed={day.absent} onClick={() => absence.change({ date: day.date, absent: !day.absent })}>
                  {day.absent ? t("cal_undo_absence") : t("cal_cant_make_it")}
                </button>
              )}
            </div>
          )}
        </div>
        {calendar && days > 0 && (
          <div id={calId} className="next-cal" hidden={!open}>
            {open && calendar}
          </div>
        )}
      </section>
      <DaySheet kind={sheet} day={day} onClose={() => setSheet(null)} />
    </>
  );
}

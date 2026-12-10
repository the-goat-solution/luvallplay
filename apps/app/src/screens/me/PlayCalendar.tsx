// Home's Play calendar: the club's play days in two views, the person's
// choice kept on this device (store.calView):
// - Week (the default): a strip of days that scrolls sideways a week at a
//   time, as iOS Calendar's, with a chevron each side (a week back or on,
//   and a sign it can be swiped): the month's name over it follows the
//   scroll, today is a filled circle, the chosen day a ring, and each play
//   day has a dot per session in its club's colour (filled: they're going;
//   hollow: a play day they aren't in). The chosen day's sessions are listed
//   under it.
// - List: the next five play days.
// A row is a short summary (the day, its time and place, where they stand,
// and with several clubs whose it is) that opens the day's own page
// (/day/<date>, screens/Day.tsx); its ⋮ opens the day's actions in a sheet
// (DayActions.tsx: Book, Can't make it or its undo, Directions, Add to
// calendar), fetched when first opened. "Show all" opens /calendar, every
// play day by month (screens/Calendar.tsx).
//
// With several clubs one calendar holds every club's days, each row acting
// on its own club (calendar-data.ts).
import { lazy, Suspense, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { ClubScopeProvider, useCurrentClub, usePrefs, type Club } from "../../hooks.tsx";
import { useClubLook } from "../../components/club-look.ts";
import { ScopeTag } from "../../components/ClubTag.tsx";
import { Icon } from "../../components/Icon.tsx";
import { store, storage } from "../../app.ts";
import { forgetDropped } from "../../lib/offline.ts";
import { todayAt } from "../../lib/home.ts";
import { dayLabel, dayTile, money, monthLabel } from "../../lib/format.ts";
import { useAbsence, useQueue, type PlayDay } from "./data.ts";
import { usePlace } from "./parts.tsx";
import { chosenDay, dayActions, dayStatus, firstDayOf, firstPlayDay, going, keyMove, longDay, monthName, narrowWeekday, shortRange, stripWeeks, upcoming, weekMonth, weekOf, type DayStatus } from "./calendar.ts";
import type { CalendarRow } from "./calendar-data.ts";
import "../../styles/calendar.css";

export type { CalendarRow };

const DayActions = lazy(() => import("./DayActions.tsx"));

type T = ReturnType<typeof usePlace>["t"];

/** Where the person stands on a day, in a word or two (the chip's words without the price). */
export function statusWord(t: T, s: DayStatus, d: PlayDay): string {
  return s === "included" ? t("cal_included")
    : s === "booked" ? t("cal_booked")
    : s === "absent" ? t("cal_cant_make_it")
    : s === "open" ? (d.spots === 1 ? t("cal_spots_one") : t("cal_spots", { n: d.spots }))
    : s === "full" ? t("cal_full")
    : s === "closed" ? t("cal_closed")
    : s === "paused" ? t("cal_paused")
    : t("cal_not_open");
}

function Scoped({ club, children }: { club: Club | null; children: ReactNode }) {
  return club ? <ClubScopeProvider club={club}>{children}</ClubScopeProvider> : <>{children}</>;
}

/**
 * The day's actions sheet: `open(row)` from a row's ⋮, and the sheet itself to place after the list. `onDone` hears
 * what was done ("Thanks for letting us know…"), for the calendar to say.
 */
export function useDayActions(onDone: (text: string) => void) {
  const [row, setRow] = useState<CalendarRow | null>(null);
  const sheet = row && (
    <Suspense fallback={null}>
      <Scoped club={row.club}>
        <DayActions day={row.day} casualPrice={row.casualPrice} onClose={() => setRow(null)} onDone={onDone} />
      </Scoped>
    </Suspense>
  );
  return [setRow, sheet] as const;
}

function RowBody({ r, onActions }: { r: CalendarRow; onActions: (r: CalendarRow) => void }) {
  const { t, locale, timezone, currency, webUrl } = usePlace();
  const absence = useAbsence();
  const d = r.day;
  const s = dayStatus(d);
  const tile = dayTile(d.date, locale);
  const time = shortRange(d.startTime, d.endTime, locale, timezone);
  const chip = s === "open" && currency ? `${statusWord(t, s, d)} · ${money(r.casualPrice, currency)}` : statusWord(t, s, d);
  const actions = dayActions(d, { webUrl });
  // The day's own club's look (components/club-look.ts).
  const own = useCurrentClub();
  const look = useClubLook(own.config ?? own.current);
  return (
    <li ref={look} className={`cal-row cal-row-${s}`}>
      <Link
        to="/day/$date"
        params={{ date: d.date }}
        search={r.club ? { club: r.club.slug } : {}}
        className="cal-row-link"
        onClick={() => r.club && store.set({ club: r.club.slug })}
      >
        <span className="cal-tile" aria-hidden="true">
          <span className="cal-tile-weekday">{tile.weekday}</span>
          <span className="cal-tile-day">{tile.day}</span>
        </span>
        <span className="cal-row-text">
          <span className="visually-hidden">{longDay(d.date, locale)}, </span>
          <strong className="cal-row-time">{time || dayLabel(d.date, locale)}</strong>
          {d.location && <span className="cal-row-where"><span className="visually-hidden">, </span>{d.location}</span>}
          <span className="cal-row-meta">
            <span className="visually-hidden">, </span>
            <span className={`cal-chip cal-chip-${s}`}>{(s === "included" || s === "booked") && <Icon name="check" size={14} />}{chip}</span>
            <ScopeTag quiet />
          </span>
          {absence.waits(d.date) && <span className="small muted">{t("cal_queued")}</span>}
        </span>
      </Link>
      {actions.length > 0 && (
        <button type="button" className="icon-button cal-more" aria-label={t("cal_actions", { date: dayLabel(d.date, locale) })} aria-haspopup="dialog" onClick={() => onActions(r)}>
          <Icon name="moreVertical" size={22} />
        </button>
      )}
    </li>
  );
}

/** One play day as a short row: it opens the day's page; its ⋮ opens the day's actions. */
export function DayRow({ r, onActions }: { r: CalendarRow; onActions: (r: CalendarRow) => void }) {
  return (
    <Scoped club={r.club}>
      <RowBody r={r} onActions={onActions} />
    </Scoped>
  );
}

export const rowKey = (r: CalendarRow) => `${r.club?.slug ?? ""}:${r.day.date}`;

export function DayRows({ rows, onActions }: { rows: readonly CalendarRow[]; onActions: (r: CalendarRow) => void }) {
  return <ul className="cal-rows">{rows.map((r) => <DayRow key={rowKey(r)} r={r} onActions={onActions} />)}</ul>;
}

const smooth = (): ScrollBehavior => (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth");

function WeekStrip({ rows, today, selected, onSelect, onActions }: { rows: CalendarRow[]; today: string; selected: string; onSelect: (day: string) => void; onActions: (r: CalendarRow) => void }) {
  const { t, locale } = usePlace();
  const byDate = useMemo(() => {
    const m = new Map<string, CalendarRow[]>();
    for (const r of rows) m.set(r.day.date, [...(m.get(r.day.date) ?? []), r]);
    return m;
  }, [rows]);
  const last = rows.reduce<string | null>((max, r) => (!max || r.day.date > max ? r.day.date : max), null);
  const weeks = useMemo(() => stripWeeks(today, last, firstDayOf(locale)), [today, last, locale]);
  const strip = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState(() => Math.max(0, weekOf(weeks, selected)));
  const week = weeks[Math.min(shown, weeks.length - 1)];
  const end = weeks[weeks.length - 1][6];

  // Open on the chosen day's week, before the first paint (no jump).
  useLayoutEffect(() => {
    const el = strip.current;
    if (el) el.scrollLeft = shown * el.clientWidth;
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // A jump (a chevron, Today, a key) goes to its week at once in the header and the chevrons; the scroll that carries
  // the strip there doesn't move them back and forth on its way (aria-live would read every month it passes). A
  // second tap while it moves goes on from the target. A swipe, with no target, follows the strip.
  const target = useRef<number | null>(null);
  const go = (i: number) => {
    const el = strip.current;
    const w = Math.max(0, Math.min(weeks.length - 1, i));
    target.current = w;
    setShown(w);
    el?.scrollTo({ left: w * el.clientWidth, behavior: smooth() });
  };
  const onScroll = () => {
    const el = strip.current;
    if (!el?.clientWidth) return;
    const i = Math.round(el.scrollLeft / el.clientWidth);
    if (target.current !== null) {
      if (i === target.current && Math.abs(el.scrollLeft - i * el.clientWidth) < 2) target.current = null;
      return;
    }
    if (i !== shown && i >= 0 && i < weeks.length) setShown(i);
  };
  // Where scrollend exists: the scroll has stopped, wherever it stopped (a finger can take over mid-jump).
  const onScrollEnd = () => {
    target.current = null;
    onScroll();
  };
  const pick = (day: string) => {
    onSelect(day);
    strip.current?.querySelector<HTMLButtonElement>(`[data-date="${day}"]`)?.focus({ preventScroll: true });
    const w = weekOf(weeks, day);
    if (w !== shown) go(w);
  };
  const onKey = (e: KeyboardEvent, day: string, w: readonly string[]) => {
    const to = keyMove(e.key, day, w);
    if (!to) return;
    e.preventDefault();
    if (to >= today && to <= end) pick(to);
  };

  const chosen = byDate.get(selected) ?? [];
  // The month's name, and its year only when it isn't this one ("December"; "January 2027"), as iOS Calendar's header.
  const month = weekMonth(week);
  const heading = month.slice(0, 4) === today.slice(0, 4) ? monthName(month, locale) : monthLabel(month, locale);
  // A week back or on, beside the strip (they also say it can be swiped). At an end the chevron stays where it is,
  // greyed and still focusable (aria-disabled), so a keyboard's focus isn't dropped when the last week comes in.
  const step = (by: -1 | 1) => {
    const off = by < 0 ? shown === 0 : shown >= weeks.length - 1;
    return (
      <button
        type="button"
        className={`icon-button cal-step cal-step-${by < 0 ? "prev" : "next"}`}
        aria-label={t(by < 0 ? "cal_prev_week" : "cal_next_week")}
        aria-disabled={off || undefined}
        onClick={() => !off && go(shown + by)}
      >
        <Icon name={by < 0 ? "chevronLeft" : "chevronRight"} size={20} />
      </button>
    );
  };
  return (
    <div className="cal-week-view">
      <div className="cal-month">
        <p className="cal-month-name" aria-live="polite">{heading}</p>
        <button type="button" className="button button-quiet button-small cal-today" onClick={() => pick(today)}>{t("home_when_today")}</button>
      </div>
      <div className="cal-pager">
      {step(-1)}
      <div className="cal-weekdays" aria-hidden="true">
        {weeks[0].map((d) => <span key={d}>{narrowWeekday(d, locale)}</span>)}
      </div>
      <div className="cal-strip" ref={strip} onScroll={onScroll} onScrollEnd={onScrollEnd} role="group" aria-label={t("cal_title")}>
        {weeks.map((w) => (
          <div className="cal-week" key={w[0]}>
            {w.map((day) => {
              const list = byDate.get(day) ?? [];
              const n = Number(day.slice(8));
              const dots = (
                <span className="cal-dots">
                  {list.slice(0, 3).map((r) => (
                    <span key={rowKey(r)} className={going(r.day) ? "cal-dot" : "cal-dot cal-dot-open"} style={r.colour ? ({ "--club": r.colour } as CSSProperties) : undefined} />
                  ))}
                </span>
              );
              if (day < today) {
                return <span key={day} className="cal-day cal-past" aria-hidden="true"><span className="cal-num">{n}</span>{dots}</span>;
              }
              const label = [
                longDay(day, locale),
                day === today ? t("home_when_today") : "",
                list.length === 0 ? t("cal_no_sessions") : list.length === 1 ? t("cal_sessions_one") : t("cal_sessions", { n: list.length }),
                ...new Set(list.map((r) => statusWord(t, dayStatus(r.day), r.day))),
              ].filter(Boolean).join(", ");
              return (
                <button
                  key={day}
                  type="button"
                  className="cal-day"
                  data-date={day}
                  aria-label={label}
                  aria-pressed={day === selected}
                  aria-current={day === today ? "date" : undefined}
                  tabIndex={day === selected ? 0 : -1}
                  onClick={() => pick(day)}
                  onKeyDown={(e) => onKey(e, day, w)}
                >
                  <span className="cal-num">{n}</span>
                  {dots}
                </button>
              );
            })}
          </div>
        ))}
      </div>
      {step(1)}
      </div>
      <p className="cal-legend" aria-hidden="true">
        <span><span className="cal-dot" />{t("cal_legend_going")}</span>
        <span><span className="cal-dot cal-dot-open" />{t("cal_legend_open")}</span>
      </p>
      <div className="cal-panel">
        <h3 className="cal-panel-title">{longDay(selected, locale)}</h3>
        {chosen.length > 0 ? <DayRows rows={chosen} onActions={onActions} /> : <p className="muted small cal-panel-none">{t("cal_day_none")}</p>}
      </div>
    </div>
  );
}

/** A "Can't make it" (or its undo) the club's server refused: said, not silently put back. */
export function DroppedNotices() {
  const { t, locale } = usePlace();
  const { dropped } = useQueue();
  return (
    <>
      {dropped.map((d) => (
        <div key={`${d.club}:${d.date}`} className="notice notice-error stack-tight" role="alert" data-testid="absence-dropped">
          <p>{t("cal_dropped", { date: dayLabel(d.date, locale) })}</p>
          <div>
            <button type="button" className="button button-small" onClick={() => forgetDropped(storage, d)}>{t("close")}</button>
          </div>
        </div>
      ))}
    </>
  );
}

const LIST_SIZE = 5;

/** `embedded`: inside Home's status block (NextUp.tsx), whose button already names it: the heading is kept for screen readers only. */
export function CalendarCard({ rows, sub, embedded = false }: { rows: CalendarRow[]; sub?: string; embedded?: boolean }) {
  const { t, timezone } = usePlace();
  const titleId = useId();
  const { calView } = usePrefs();
  // Each club's today in its own time zone; the strip starts from the earliest of them (with several clubs a day
  // can still be ahead at one club and over at another).
  const todayOf = (r: CalendarRow) => todayAt(r.timezone ?? timezone);
  const today = rows.reduce((min, r) => (todayOf(r) < min ? todayOf(r) : min), todayAt(timezone));
  const dates = rows.map((r) => r.day.date);
  const [picked, setSelected] = useState(() => firstPlayDay(dates, today));
  // Left open overnight: a day chosen yesterday gives way to the next play day from today.
  const selected = chosenDay(picked, dates, today);
  const [notice, setNotice] = useState("");
  const [openActions, sheet] = useDayActions(setNotice);
  const onActions = (r: CalendarRow) => {
    setNotice("");
    openActions(r);
  };
  const next = upcoming(rows, todayOf, LIST_SIZE);
  return (
    <section className={`card stack cal-card${embedded ? " cal-embedded" : ""}`} aria-labelledby={titleId}>
      <div className="card-head">
        <h2 id={titleId} className={embedded ? "visually-hidden" : undefined}>{t("cal_title")}</h2>
        {rows.length > 0 && (
          <div className="segmented cal-views" role="group" aria-label={t("cal_view")}>
            {(["week", "list"] as const).map((v) => (
              <button key={v} type="button" aria-pressed={calView === v} onClick={() => store.set({ calView: v })}>
                {t(v === "week" ? "cal_view_week" : "cal_view_list")}
              </button>
            ))}
          </div>
        )}
      </div>
      <DroppedNotices />
      {rows.length === 0 ? (
        <div className="stack-tight">
          <p className="muted">{t("cal_none")}</p>
          <p className="muted small">{sub ?? t("cal_sub")}</p>
        </div>
      ) : calView === "week" ? (
        <WeekStrip key={today} rows={rows} today={today} selected={selected} onSelect={setSelected} onActions={onActions} />
      ) : next.length > 0 ? (
        <DayRows rows={next} onActions={onActions} />
      ) : (
        <p className="muted">{t("cal_none")}</p>
      )}
      <p className="small cal-notice" role="status">{notice}</p>
      {rows.length > 0 && (
        <div className="cal-foot">
          <Link to="/calendar" className="button button-quiet button-small">
            {t("home_cal_show_all", { n: rows.length })}
            <Icon name="chevronRight" size={18} />
          </Link>
        </div>
      )}
      {sheet}
    </section>
  );
}

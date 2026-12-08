// One play day on its own page (/day/<date>, ?club=<slug> with several
// clubs), opened from a calendar row: the club, when and where (with
// Directions and Add to calendar), where the person stands, the spots left
// and a casual spot's price, and the day's actions as buttons (Book, Can't
// make it or its undo). Everything is what the club's Me already says
// (screens/me/calendar-rows.ts); nothing more about other people is shown.
// A day that isn't on the calendar (gone, or a made-up address) says so.
import { useEffect, useRef, useState } from "react";
import { Link, useParams, useSearch } from "@tanstack/react-router";
import { store } from "../app.ts";
import { ClubScopeProvider, useCurrentClub, useT } from "../hooks.tsx";
import { ClubTag } from "../components/ClubTag.tsx";
import { Icon } from "../components/Icon.tsx";
import { LoadError } from "../components/LoadError.tsx";
import { Bones } from "../components/Skeleton.tsx";
import { useSkeleton } from "../lib/skeleton-timing.ts";
import { dayTile, money, timeRange } from "../lib/format.ts";
import { dayStatus, longDay } from "./me/calendar.ts";
import type { CalendarRow } from "./me/calendar-data.ts";
import { useCalendarRows } from "./me/calendar-rows.ts";
import { useAbsence } from "./me/data.ts";
import { CalendarChoice, MapChoice } from "./me/DaySheets.tsx";
import { useBooking } from "./me/DayActions.tsx";
import { usePlace } from "./me/parts.tsx";
import { DroppedNotices, statusWord } from "./me/PlayCalendar.tsx";
import "../styles/day.css";

function DayDetail({ row }: { row: CalendarRow }) {
  const { t, locale, timezone, currency, webUrl } = usePlace();
  const { config } = useCurrentClub();
  const absence = useAbsence();
  const [sheet, setSheet] = useState<"map" | "calendar" | null>(null);
  const [notice, setNotice] = useState("");
  // Paid: Book goes at once, though the day reads booked only once the club's webhook has booked it.
  const [paid, setPaid] = useState(false);
  const booking = useBooking(row.day, row.casualPrice, (text) => {
    setPaid(true);
    setNotice(text);
  });
  const d = row.day;
  const place = d.location?.trim() ?? "";
  const s = dayStatus(d);
  const tile = dayTile(d.date, locale);
  const time = timeRange(d.startTime, d.endTime, locale, timezone);
  // As the list's chip: the spots left matter on a day that isn't theirs (and is on); the price on one they could book.
  const mine = s === "included" || s === "booked" || s === "absent";
  const spots = !mine && s !== "paused" && s !== "closed";
  const price = s === "open" || s === "full";
  return (
    <>
      <section className="card stack day-card" aria-labelledby="day-title">
        <div className="day-head">
          <span className={`cal-tile day-tile-big${s === "included" || s === "booked" ? " cal-tile-in" : ""}`} aria-hidden="true">
            <span className="cal-tile-weekday">{tile.weekday}</span>
            <span className="cal-tile-day">{tile.day}</span>
          </span>
          <div className="stack-tight">
            <h2 id="day-title" className="title">{longDay(d.date, locale, true)}</h2>
            {time && <p className="day-time">{time}</p>}
            {row.club && <ClubTag club={row.club} config={config} />}
          </div>
        </div>
        <dl className="day-facts">
          {d.location && (
            <div>
              <dt>{t("day_where")}</dt>
              <dd>{d.location}</dd>
            </div>
          )}
          <div>
            <dt>{t("day_you")}</dt>
            <dd>
              <span className={`cal-chip cal-chip-${s}`}>{(s === "included" || s === "booked") && <Icon name="check" size={14} />}{s === "absent" ? t("cal_absent") : statusWord(t, s, d)}</span>
            </dd>
          </div>
          {spots && (
            <div>
              <dt>{t("day_spots")}</dt>
              <dd>{d.spots > 0 ? d.spots : t("cal_full")}</dd>
            </div>
          )}
          {price && currency && (
            <div>
              <dt>{t("day_price")}</dt>
              <dd>{money(row.casualPrice, currency)}</dd>
            </div>
          )}
        </dl>
        {/* The day's own action first, then its place in a maps app and the day in a calendar (as Next up's DayLinks). */}
        <div className="actions next-up-links">
          {s === "open" && !paid && (
            <button type="button" className="button button-small button-primary" disabled={booking.pending} onClick={booking.start}>
              {t("cal_book", { price: booking.price })}
            </button>
          )}
          {(s === "included" || s === "absent") && (
            <button
              type="button"
              className={`button button-small${s === "absent" ? " button-primary" : ""}`}
              aria-pressed={s === "absent"}
              onClick={() => {
                setNotice(s === "absent" ? "" : t("cal_absence_saved"));
                absence.change({ date: d.date, absent: s !== "absent" });
              }}
            >
              {s === "absent" ? t("cal_undo_absence") : t("cal_cant_make_it")}
            </button>
          )}
          {place && (
            <button type="button" className="button button-small" aria-haspopup="dialog" onClick={() => setSheet("map")}>
              <Icon name="pin" size={18} />
              {t("next_map")}
            </button>
          )}
          {webUrl && (
            <button type="button" className="button button-small" aria-haspopup="dialog" onClick={() => setSheet("calendar")}>
              <Icon name="calendar" size={18} />
              {t("next_calendar")}
            </button>
          )}
        </div>
        {booking.error}
        {absence.waits(d.date) && <p className="muted small" role="status">{t("cal_queued")}</p>}
        <p className="small" role="status">{notice}</p>
      </section>
      {sheet === "map" && place && <MapChoice place={place} onClose={() => setSheet(null)} />}
      {sheet === "calendar" && webUrl && <CalendarChoice day={d} webUrl={webUrl} onClose={() => setSheet(null)} />}
      {booking.dialog}
    </>
  );
}

export default function DayScreen() {
  const { date } = useParams({ strict: false }) as { date?: string };
  // The club: ?club= on /day/<date>, or a club page's own (/c/<club>/day/<date>).
  const { club: inPath } = useParams({ strict: false }) as { club?: string };
  const search = { club: (useSearch({ strict: false }) as { club?: string }).club ?? inPath };
  const { current, config } = useCurrentClub();
  const t = useT(config);
  const slug = search.club ?? current?.slug ?? null;
  const cal = useCalendarRows(slug);
  const known = cal.clubs.some((c) => c.slug === search.club);
  // A link to another club's day (from Home with several clubs, or shared): this page is that club's, in its look.
  // Applied once for each ?club= (once the clubs are known), never again: choosing another club meanwhile stands.
  const applied = useRef<string | null>(null);
  useEffect(() => {
    if (!search.club || !known || applied.current === search.club) return;
    applied.current = search.club;
    if (store.get().club !== search.club) store.set({ club: search.club });
  }, [search.club, known]);
  const row = cal.rows.find((r) => r.day.date === date && (!slug || r.club?.slug === slug)) ?? null;
  const state = row ? "ready" : !cal.settled ? "loading" : cal.failed ? "error" : "missing";
  const phase = useSkeleton(state === "loading");
  return (
    <div className="screen" data-screen="day" data-state={state}>
      <h1 className="page-title">{t("day_title")}</h1>
      {state === "error" ? (
        <LoadError onRetry={cal.retry} />
      ) : row?.club && phase !== 1 ? (
        <ClubScopeProvider club={row.club}>
          <DroppedNotices />
          <DayDetail row={row} />
        </ClubScopeProvider>
      ) : state === "loading" || phase === 1 ? (
        <Bones page="day" />
      ) : (
        <div className="card stack">
          <p>{t("day_missing")}</p>
          <div>
            <Link to="/home" className="button">{t("nav_back_to", { page: t("nav_home") })}</Link>
          </div>
        </div>
      )}
    </div>
  );
}

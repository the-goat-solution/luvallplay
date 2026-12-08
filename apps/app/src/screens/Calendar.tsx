// Every play day on the calendar (the next five weeks), by month: Home's
// Play calendar opened out ("Show all"). The same rows as Home's (each opens
// the day's page; its ⋮ the day's actions). One of Home's pages: with
// several clubs, every club's days together, or the club Home is narrowed to.
import { useState } from "react";
import { useClubs, useCurrentClub, usePrefs, useT } from "../hooks.tsx";
import { LoadError } from "../components/LoadError.tsx";
import { Bones } from "../components/Skeleton.tsx";
import { useSkeleton } from "../lib/skeleton-timing.ts";
import { byMonth, monthLabel } from "../lib/format.ts";
import { useCalendarRows } from "./me/calendar-rows.ts";
import { usePlace } from "./me/parts.tsx";
import { DayRows, DroppedNotices, useDayActions } from "./me/PlayCalendar.tsx";

/** `club`: one club's days only, in its words (a club page's Play, screens/club/Play.tsx). */
export default function CalendarScreen({ club }: { club?: string } = {}) {
  const clubs = useClubs().data?.clubs ?? null;
  const several = !club && (clubs?.length ?? 0) > 1;
  const { homeClub } = usePrefs();
  const { config } = useCurrentClub();
  const t = useT(several ? null : config);
  const { locale } = usePlace();
  const only = club ?? (several && clubs?.some((c) => c.slug === homeClub) ? homeClub : null);
  const cal = useCalendarRows(only);
  const [notice, setNotice] = useState("");
  const [openActions, sheet] = useDayActions(setNotice);
  const months = byMonth(cal.rows.map((r) => ({ ...r, date: r.day.date })));
  const state = cal.rows.length > 0 || cal.settled ? (cal.failed && cal.rows.length === 0 ? "error" : "ready") : "loading";
  const phase = useSkeleton(state === "loading");
  return (
    <div className="screen" data-screen="calendar" data-state={state}>
      <h1 className="page-title">{t("cal_title")}</h1>
      <p className="muted small">{t(several ? "home_cal_sub" : "cal_sub")}</p>
      <DroppedNotices />
      {state === "error" ? (
        <LoadError onRetry={cal.retry} />
      ) : state === "loading" || phase === 1 ? (
        <Bones page="calendar" />
      ) : months.length === 0 ? (
        <p className="card muted">{t("cal_none")}</p>
      ) : (
        months.map(([month, rows]) => (
          <section key={month} className="card stack" aria-label={monthLabel(month, locale)}>
            <h2>{monthLabel(month, locale)}</h2>
            <DayRows rows={rows} onActions={(r) => { setNotice(""); openActions(r); }} />
          </section>
        ))
      )}
      <p className="small" role="status">{notice}</p>
      {sheet}
    </div>
  );
}

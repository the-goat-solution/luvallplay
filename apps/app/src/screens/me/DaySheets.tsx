// The two sheets behind the next play day's "Directions" and "Add to calendar"
// (DayLinks.tsx): loaded when one is opened, so Home's first screen doesn't
// carry them. Maps: Apple Maps, and Google Maps where this phone has it.
// Calendar: this play day, or the club's whole schedule as a subscription
// (lib/native/launch.ts; the feed is the club website's /api/sessions/calendar.ics).
import { useEffect, useState } from "react";
import type { PlayDay } from "./data.ts";
import { usePlace } from "./parts.tsx";
import { dayLabel } from "../../lib/format.ts";
import { calendarLink, googleEventLink, googleSubscribeLink, mapApps, openCalendar, openMap, subscribeLink, type MapApp } from "../../lib/native/launch.ts";
import { platform } from "../../lib/native/platform.ts";
import { Dialog } from "../../components/Dialog.tsx";
import { Icon } from "../../components/Icon.tsx";
import { Bones } from "../../components/Skeleton.tsx";
import "../../styles/day.css";

export function MapChoice({ place, onClose }: { place: string; onClose: () => void }) {
  const { t } = usePlace();
  const [apps, setApps] = useState<MapApp[] | null>(null);
  useEffect(() => {
    let live = true;
    void mapApps().then((a) => live && setApps(a));
    return () => void (live = false);
  }, []);
  return (
    <Dialog label={t("next_map_title")} onClose={onClose} className="pick-sheet sheet">
      <h2>{t("next_map_title")}</h2>
      <p className="muted">{place}</p>
      <div className="pick-list">
        {(apps ?? []).map((app) => (
          <button key={app} type="button" className="button pick-row" onClick={() => { openMap(app, place); onClose(); }}>
            <Icon name="pin" size={20} />
            <span>{t(app === "apple" ? "next_map_apple" : "next_map_google")}</span>
            <Icon name="external" size={16} />
          </button>
        ))}
        {apps === null && <Bones spec="B112" />}
      </div>
      <div><button type="button" className="button button-quiet" onClick={onClose}>{t("close")}</button></div>
    </Dialog>
  );
}

export function CalendarChoice({ day, webUrl, onClose }: { day: PlayDay; webUrl: string; onClose: () => void }) {
  const { t, locale, clubName } = usePlace();
  // Google Calendar is offered where it isn't the phone's own calendar app: Android and a browser.
  const google = platform() !== "ios";
  const go = (url: string) => { openCalendar(url); onClose(); };
  const event = { date: day.date, start: day.startTime, end: day.endTime, location: day.location };
  return (
    <Dialog label={t("next_cal_title")} onClose={onClose} className="pick-sheet sheet">
      <h2>{t("next_cal_title")}</h2>
      <div className="pick-list">
        <button type="button" className="button pick-row" onClick={() => go(calendarLink(webUrl, day.date))}>
          <Icon name="calendar" size={20} />
          <span className="pick-text"><strong>{t("next_cal_day")}</strong><span className="muted small">{t("next_cal_day_hint", { date: dayLabel(day.date, locale) })}</span></span>
        </button>
        {google && (
          <button type="button" className="button pick-row" onClick={() => go(googleEventLink(event, t("next_cal_event", { club: clubName })))}>
            <Icon name="calendar" size={20} />
            <span className="pick-text"><strong>{t("next_cal_day_google")}</strong></span>
            <Icon name="external" size={16} />
          </button>
        )}
        <button type="button" className="button pick-row" onClick={() => go(subscribeLink(webUrl))}>
          <Icon name="bell" size={20} />
          <span className="pick-text"><strong>{t("next_cal_subscribe")}</strong><span className="muted small">{t("next_cal_subscribe_hint")}</span></span>
        </button>
        {google && (
          <button type="button" className="button pick-row" onClick={() => go(googleSubscribeLink(webUrl))}>
            <Icon name="bell" size={20} />
            <span className="pick-text"><strong>{t("next_cal_subscribe_google")}</strong></span>
            <Icon name="external" size={16} />
          </button>
        )}
      </div>
      <div><button type="button" className="button button-quiet" onClick={onClose}>{t("close")}</button></div>
    </Dialog>
  );
}

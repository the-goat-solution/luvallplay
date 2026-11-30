// The status card at the top of Home (docs/design/home-makeover.md §4): the
// next play day they're in, with "Can't make it" on a membership day, and
// beside it (`children`) what needs doing about where they stand: a payment
// that didn't go through, a membership ending, or the way in to a club.
import type { ReactNode } from "react";
import type { PlayDay } from "./data.ts";
import { useAbsence } from "./data.ts";
import { dayLabel, timeRange } from "../../lib/format.ts";
import { usePlace } from "./parts.tsx";
import { ScopeTag } from "../../components/ClubTag.tsx";

export function NextUp({ day, children }: { day: PlayDay | null; children?: ReactNode }) {
  const { t, locale, timezone } = usePlace();
  const absence = useAbsence();
  const side = Array.isArray(children) ? children.some(Boolean) : !!children;
  return (
    <section className="card stack hero next-up" aria-labelledby="next-up-title">
      <div className="hero-head">
        <h2 id="next-up-title">{t("me_next_up")}</h2>
        {day && <ScopeTag />}
      </div>
      <div className={`next-up-body${side ? " has-side" : ""}`}>
        <div className="stack-tight next-up-day">
          {!day ? (
            <p className="muted">{t("me_next_none")}</p>
          ) : (
            <>
              <p className="next-date">{dayLabel(day.date, locale)}</p>
              <p className="muted next-where">
                {[timeRange(day.startTime, day.endTime, locale, timezone), day.location].filter(Boolean).join(" · ")}{" "}
                <span className="tag">{day.booked ? t("me_next_booked") : t("me_next_included")}</span>
              </p>
              {day.absent && <p className="muted">{t("cal_absent")}</p>}
              {absence.waits(day.date) && <p className="muted small" role="status">{t("cal_queued")}</p>}
              {day.included && !day.booked && (
                <div className="next-up-action">
                  <button
                    type="button"
                    className={`button ${day.absent ? "button-primary" : ""}`}
                    aria-pressed={day.absent}
                    onClick={() => absence.change({ date: day.date, absent: !day.absent })}
                  >
                    {day.absent ? t("cal_undo_absence") : t("cal_cant_make_it")}
                  </button>
                </div>
              )}
            </>
          )}
        </div>
        {side && <div className="stack-tight next-up-side">{children}</div>}
      </div>
    </section>
  );
}

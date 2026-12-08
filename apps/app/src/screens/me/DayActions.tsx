// A play day's actions, behind a calendar row's ⋮ (PlayCalendar.tsx): a sheet
// (from the bottom on a phone, as iOS's action sheets) with only what the day
// offers: Book a casual spot (a card payment, Stripe, in a dialog; the webhook
// books it once paid), Can't make it or its undo, Directions, Add to calendar.
// Fetched when first opened, so Home's first screen carries none of it; the
// day's own page (screens/Day.tsx) books through useBooking too.
import { Fragment, useState, type ReactNode } from "react";
import { CardPayment } from "../../components/CardPayment.tsx";
import { ScopeTag } from "../../components/ClubTag.tsx";
import { Dialog } from "../../components/Dialog.tsx";
import { Icon, type IconName } from "../../components/Icon.tsx";
import { dayLabel, money, timeRange } from "../../lib/format.ts";
import { useBook, useRefreshSoon } from "../membership/data.ts";
import { dayActions, longDay, type DayAction } from "./calendar.ts";
import { useAbsence, type PlayDay } from "./data.ts";
import { CalendarChoice, MapChoice } from "./DaySheets.tsx";
import { usePlace } from "./parts.tsx";
import "../../styles/day.css";

/**
 * Booking a casual spot: `start` asks the club for a payment, then `dialog` is the card form; once paid, `onDone`
 * hears "You're booked…" and the day is looked at again shortly (the webhook books it).
 */
export function useBooking(day: PlayDay, casualPrice: number, onDone: (text: string) => void) {
  const { t, locale, currency } = usePlace();
  const book = useBook();
  const refreshSoon = useRefreshSoon();
  const [paying, setPaying] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const price = money(casualPrice, currency);
  const start = () => {
    setFailed(false);
    book.mutate(day.date, { onSuccess: (r) => setPaying(r.clientSecret), onError: () => setFailed(true) });
  };
  const dialog = paying && (
    <Dialog label={t("cal_book_title")} onClose={() => setPaying(null)} dismissOutside={false}>
      <h2>{t("cal_book_title")}</h2>
      <p className="muted">{t("cal_book_for", { date: dayLabel(day.date, locale, true), price })}</p>
      <CardPayment
        clientSecret={paying}
        label={t("mem_pay", { amount: price })}
        returnPath={window.location.pathname + window.location.search}
        onDone={() => {
          setPaying(null);
          onDone(t("cal_booked_done", { date: dayLabel(day.date, locale) }));
          refreshSoon();
        }}
      />
      <div><button type="button" className="button button-quiet" onClick={() => setPaying(null)}>{t("cancel")}</button></div>
    </Dialog>
  );
  const error = failed && <p className="notice notice-error" role="alert">{t("cal_booking_failed")}</p>;
  return { start, pending: book.isPending, price, dialog, error, paying: !!paying };
}

function Choice({ icon, onClick, disabled, children }: { icon: IconName; onClick: () => void; disabled?: boolean; children: ReactNode }) {
  return (
    <button type="button" className="button pick-row" disabled={disabled} onClick={onClick}>
      <Icon name={icon} size={20} />
      <span className="pick-text">{children}</span>
    </button>
  );
}

export default function DayActions({ day, casualPrice, onClose, onDone }: { day: PlayDay; casualPrice: number; onClose: () => void; onDone: (text: string) => void }) {
  const { t, locale, timezone, webUrl } = usePlace();
  const absence = useAbsence();
  const [step, setStep] = useState<"menu" | "map" | "calendar">("menu");
  const booking = useBooking(day, casualPrice, (text) => {
    onDone(text);
    onClose();
  });
  const place = day.location?.trim() ?? "";
  if (booking.paying) return booking.dialog;
  if (step === "map" && place) return <MapChoice place={place} onClose={onClose} />;
  if (step === "calendar" && webUrl) return <CalendarChoice day={day} webUrl={webUrl} onClose={onClose} />;
  const when = [timeRange(day.startTime, day.endTime, locale, timezone), place].filter(Boolean).join(" · ");
  const absent = (value: boolean) => {
    absence.change({ date: day.date, absent: value });
    onDone(value ? t("cal_absence_saved") : "");
    onClose();
  };
  const choice: Record<DayAction, ReactNode> = {
    book: (
      <Choice icon="card" disabled={booking.pending} onClick={booking.start}>
        <strong>{t("cal_book", { price: booking.price })}</strong>
        <span className="muted small">{day.spots === 1 ? t("cal_spots_one") : t("cal_spots", { n: day.spots })}</span>
      </Choice>
    ),
    cant: <Choice icon="close" onClick={() => absent(true)}><strong>{t("cal_cant_make_it")}</strong></Choice>,
    can: <Choice icon="check" onClick={() => absent(false)}><strong>{t("cal_undo_absence")}</strong><span className="muted small">{t("cal_absent")}</span></Choice>,
    map: <Choice icon="pin" onClick={() => setStep("map")}><strong>{t("next_map")}</strong></Choice>,
    calendar: <Choice icon="calendar" onClick={() => setStep("calendar")}><strong>{t("next_calendar")}</strong></Choice>,
  };
  return (
    <Dialog label={t("cal_actions", { date: dayLabel(day.date, locale) })} onClose={onClose} className="pick-sheet sheet">
      <div className="stack-tight">
        <h2>{longDay(day.date, locale)}</h2>
        {when && <p className="muted">{when}</p>}
        <ScopeTag quiet />
      </div>
      <div className="pick-list">
        {dayActions(day, { webUrl }).map((a) => <Fragment key={a}>{choice[a]}</Fragment>)}
      </div>
      {booking.error}
      <button type="button" className="button sheet-cancel" onClick={onClose}>{t("cancel")}</button>
    </Dialog>
  );
}

// A club admin's new availability poll: a question, 2 to 4 times (date, start,
// an optional end and places) and an optional time to stop taking answers.
// Every date and time is the club's own clock (zonedInstant), whatever the
// device's. The server checks it all again (packages/core/src/polls) and says
// what's wrong; a member who opens this page gets that answer too. On a phone
// nothing is wider than the page: the start and end (and the closing date and
// time) sit side by side when there's room, one under the other when not.
import { useState, type FormEvent } from "react";
import { Navigate, useNavigate } from "@tanstack/react-router";
import { zonedInstant } from "../../lib/format.ts";
import { usePlace } from "../me/parts.tsx";
import { errorKey, usePollActions, usePollsApi } from "./data.ts";
import "../../styles/field-pair.css";

type Slot = { key: number; date: string; start: string; end: string; capacity: string };

const MIN_SLOTS = 2;
const MAX_SLOTS = 4;
let nextKey = 1;
const blank = (): Slot => ({ key: nextKey++, date: "", start: "", end: "", capacity: "" });

export default function NewPollScreen() {
  const { on, known } = usePollsApi();
  const { t, timezone } = usePlace();
  const { create } = usePollActions(null);
  const navigate = useNavigate();
  const [title, setTitle] = useState("");
  const [slots, setSlots] = useState<Slot[]>(() => [blank(), blank()]);
  const [closesDate, setClosesDate] = useState("");
  const [closesTime, setClosesTime] = useState("");
  const [local, setLocal] = useState<string | null>(null);
  if (known && !on) return <Navigate to="/home" replace />;

  const set = (key: number, patch: Partial<Slot>) => setSlots((s) => s.map((x) => (x.key === key ? { ...x, ...patch } : x)));

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setLocal(null);
    const options = [];
    for (const s of slots) {
      const startsAt = zonedInstant(s.date, s.start, timezone);
      if (!startsAt) return setLocal(t("polls_err_option_invalid"));
      const endsAt = s.end ? zonedInstant(s.date, s.end, timezone) : null;
      const capacity = s.capacity.trim() === "" ? null : Number(s.capacity);
      if (capacity !== null && !Number.isInteger(capacity)) return setLocal(t("polls_err_capacity_invalid"));
      options.push({ startsAt, endsAt, capacity });
    }
    let closesAt: string | null = null;
    if (closesDate || closesTime) {
      closesAt = zonedInstant(closesDate, closesTime, timezone);
      if (!closesAt) return setLocal(t("polls_err_closes_invalid"));
    }
    create.mutate(
      { title, options, closesAt },
      { onSuccess: (data) => void navigate({ to: "/polls/$id", params: { id: String(data.poll.id) }, replace: true }) },
    );
  };

  const problem = local ?? (create.isError ? t(errorKey(create.error)) : null);
  return (
    <div className="screen stack" data-screen="poll-new" data-state="ready">
      <h1 className="page-title">{t("polls_new_title")}</h1>
      <form className="stack" onSubmit={submit} noValidate>
        <section className="card stack">
          <label className="field">
            {t("polls_form_question")}
            <input type="text" value={title} maxLength={120} required onChange={(e) => setTitle(e.target.value)} aria-describedby="poll-question-hint" />
            <span id="poll-question-hint" className="field-hint muted small">{t("polls_form_question_hint")}</span>
          </label>
        </section>

        <section className="card stack" aria-labelledby="poll-times">
          <h2 id="poll-times">{t("polls_form_times")}</h2>
          <p className="muted small">{t("polls_form_times_hint")}</p>
          {slots.map((s, i) => (
            <fieldset key={s.key} className="stack poll-slot">
              <legend className="field-label">{t("polls_form_time_n", { n: i + 1 })}</legend>
              <label className="field">
                {t("polls_form_date")}
                <input type="date" value={s.date} required onChange={(e) => set(s.key, { date: e.target.value })} />
              </label>
              <div className="field-pair">
                <label className="field">
                  {t("polls_form_start")}
                  <input type="time" value={s.start} required onChange={(e) => set(s.key, { start: e.target.value })} />
                </label>
                <label className="field">
                  {t("polls_form_end")}
                  <input type="time" value={s.end} onChange={(e) => set(s.key, { end: e.target.value })} />
                </label>
              </div>
              <label className="field">
                {t("polls_form_capacity")}
                <input type="number" inputMode="numeric" min={1} max={500} step={1} value={s.capacity} onChange={(e) => set(s.key, { capacity: e.target.value })} />
              </label>
              {slots.length > MIN_SLOTS && (
                <div className="actions">
                  <button type="button" className="button button-small" onClick={() => setSlots((x) => x.filter((y) => y.key !== s.key))}>
                    {t("polls_form_remove", { n: i + 1 })}
                  </button>
                </div>
              )}
            </fieldset>
          ))}
          {slots.length < MAX_SLOTS && (
            <div className="actions">
              <button type="button" className="button" onClick={() => setSlots((x) => [...x, blank()])}>{t("polls_form_add")}</button>
            </div>
          )}
        </section>

        <section className="card stack" aria-labelledby="poll-closes">
          <h2 id="poll-closes">{t("polls_form_closes")}</h2>
          <p className="muted small">{t("polls_form_closes_hint")}</p>
          <div className="field-pair">
            <label className="field">
              {t("polls_form_closes_date")}
              <input type="date" value={closesDate} onChange={(e) => setClosesDate(e.target.value)} />
            </label>
            <label className="field">
              {t("polls_form_closes_time")}
              <input type="time" value={closesTime} onChange={(e) => setClosesTime(e.target.value)} />
            </label>
          </div>
        </section>

        {problem && <p className="notice notice-error" role="alert">{problem}</p>}
        <div className="actions">
          <button type="submit" className="button button-primary" disabled={create.isPending}>
            {create.isPending ? t("polls_form_sending") : t("polls_form_submit")}
          </button>
        </div>
      </form>
    </div>
  );
}

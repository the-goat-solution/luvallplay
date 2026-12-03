// How you play (build sheet item 1.1: profile onboarding): level, preferred side, style and what you play, as big
// choice chips on one screen, about 30 seconds. Nothing is required: tap a chosen chip again to clear it, and in the
// onboarding "Skip for now" always leaves. Used by Welcome's second step and by the card on My profile (to edit).
// Loaded on its own, never on the first screen.
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { useCurrentClub } from "../../hooks.tsx";
import { profileSportFor } from "@luvallplay/core/player-profile";
import { useSavePlaying, usePlayT } from "./data.ts";
import { QUESTIONS, NO_ANSWERS, answerKey, canSave, choose, legendKey, levelHintKey, saveBody, sportKey, type Answers } from "./logic.ts";
import "../../styles/playing.css";

export default function PlayingForm({ mode, initial = NO_ANSWERS, onDone, onLeave }: { mode: "onboarding" | "edit"; initial?: Answers; onDone: () => void; onLeave: () => void }) {
  const t = usePlayT();
  const id = useId();
  const { config } = useCurrentClub();
  const sport = profileSportFor(config?.club.sports);
  const save = useSavePlaying();
  const [answers, setAnswers] = useState<Answers>(initial);
  const form = useRef<HTMLFormElement>(null);
  // A new step or form: it takes the keyboard's and the screen reader's place.
  useEffect(() => form.current?.focus(), []);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!canSave(mode, answers, initial) || save.isPending) return;
    save.mutate(saveBody(sport, answers), { onSuccess: onDone });
  };

  return (
    <form ref={form} tabIndex={-1} className={mode === "onboarding" ? "card stack narrow playing-form" : "stack playing-form"} onSubmit={submit} aria-labelledby={`${id}-title`} data-testid="playing-form" noValidate>
      <div className="stack-tight">
        {mode === "onboarding" ? <h1 id={`${id}-title`}>{t("title")}</h1> : <span id={`${id}-title`} className="visually-hidden">{t("edit_label")}</span>}
        <p className="muted">{t(mode === "onboarding" ? "lead" : "lead_edit")}</p>
        <p className="muted small">{t("for_sport", { sport: t(sportKey(sport)) })}</p>
      </div>
      {QUESTIONS.map((q) => (
        <fieldset key={q.field} className="stack-tight playing-question">
          <legend>{t(legendKey(q.field))}</legend>
          <div className="chips">
            {q.answers.map((a) => (
              <button key={a} type="button" className="chip-button" aria-pressed={answers[q.field] === a} onClick={() => setAnswers((cur) => choose(cur, q.field, a))}>
                {t(answerKey(q.field, a))}
              </button>
            ))}
          </div>
          {q.field === "level" && (
            <p className="muted small playing-hint" aria-live="polite">
              {answers.level ? t(levelHintKey(answers.level)) : " "}
            </p>
          )}
        </fieldset>
      ))}
      {save.isError && <p className="notice notice-error" role="alert">{t("err_failed")}</p>}
      <div className="actions">
        <button type="submit" className="button button-primary" disabled={save.isPending || !canSave(mode, answers, initial)}>
          {save.isPending ? t("saving") : t("save")}
        </button>
        <button type="button" className="button button-quiet" onClick={onLeave} disabled={save.isPending}>
          {t(mode === "onboarding" ? "skip" : "cancel")}
        </button>
      </div>
    </form>
  );
}

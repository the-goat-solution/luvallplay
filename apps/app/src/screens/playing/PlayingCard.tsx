// "How you play" on My profile (build sheet item 1.1): the person's level, preferred side, style and what they play,
// with Edit; or, for someone who has not said yet, a way to add it. Private to them: nobody else is shown this.
// Loaded on its own (screens/playing/LazyCard.tsx), never on the first screen.
import { useId, useRef, useState } from "react";
import { profileSportFor } from "@luvallplay/core/player-profile";
import { LoadError } from "../../components/LoadError.tsx";
import { useCurrentClub } from "../../hooks.tsx";
import { usePlaying, usePlayT } from "./data.ts";
import PlayingForm from "./PlayingForm.tsx";
import { answerKey, answersOf, legendKey, sportKey, summaryRows } from "./logic.ts";
import "../../styles/playing.css";

export default function PlayingCard() {
  const t = usePlayT();
  const id = useId();
  const { config } = useCurrentClub();
  const sport = profileSportFor(config?.club.sports);
  const query = usePlaying();
  const [editing, setEditing] = useState(false);
  const [saved, setSaved] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);

  if (query.isError) return <LoadError compact onRetry={() => void query.refetch()} />;
  if (!query.data) return <section className="card stack" aria-busy="true" aria-labelledby={`${id}-title`}><h2 id={`${id}-title`}>{t("title")}</h2><p className="muted">{t("loading")}</p></section>;

  const answers = answersOf(query.data.profiles.find((p) => p.sport === sport));
  const rows = summaryRows(answers);
  const close = (done: boolean) => {
    setEditing(false);
    setSaved(done);
    // Back where they were: the button that opened the form.
    requestAnimationFrame(() => opener.current?.focus());
  };

  return (
    <section className="card stack" aria-labelledby={`${id}-title`} data-section="playing">
      <div className="legend-row">
        <h2 id={`${id}-title`}>{t("title")}</h2>
        {!editing && rows && (
          <button ref={opener} type="button" className="button button-quiet button-small" aria-label={t("edit_label")} onClick={() => { setSaved(false); setEditing(true); }}>
            {t("edit")}
          </button>
        )}
      </div>
      {editing ? (
        <PlayingForm mode="edit" initial={answers} onDone={() => close(true)} onLeave={() => close(false)} />
      ) : rows ? (
        <>
          <p className="muted small">{t("for_sport", { sport: t(sportKey(sport)) })}</p>
          <dl className="facts playing-facts">
            {rows.map(({ field, answer }) => (
              <div key={field}>
                <dt>{t(legendKey(field))}</dt>
                <dd>{answer ? t(answerKey(field, answer)) : <span className="muted">{t("not_set")}</span>}</dd>
              </div>
            ))}
          </dl>
          <p className="muted small" role="status">{saved ? t("saved") : ""}</p>
        </>
      ) : (
        <>
          <p className="muted">{t("add_lead")}</p>
          <button ref={opener} type="button" className="button" onClick={() => { setSaved(false); setEditing(true); }}>
            {t("add")}
          </button>
        </>
      )}
    </section>
  );
}

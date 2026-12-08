// Compete's one Filters sheet (build sheet N1): the period and where the points come from, as two groups of radio
// buttons (the keyboard's arrows and a screen reader's group names come with them). The choice is a draft until
// "Show results"; Escape or Close leaves the board as it was. A sheet from the bottom on a phone, a dialog on a wide
// screen (components/Dialog.tsx). Loaded only when the button is pressed (screens/compete/Board.tsx), with its styles.
import { useState } from "react";
import { Dialog } from "../../components/Dialog.tsx";
import { Icon } from "../../components/Icon.tsx";
import { useCurrentClub, useLang, useT } from "../../hooks.tsx";
import { DISCIPLINES, NO_FILTERS, PERIODS, SOURCES, type Draft, type Ranking } from "../../lib/compete-board.ts";
import { useRatingsT } from "../ratings/data.ts";
import { PERIOD_LABEL, SOURCE_LABEL, sportLabel } from "./labels.ts";
import { useCompeteT } from "./words.ts";
import "../../styles/compete.css";

function Group<V extends string>({ legend, name, value, options, label, onPick }: { legend: string; name: string; value: V; options: readonly V[]; label: (v: V) => string; onPick: (v: V) => void }) {
  return (
    <fieldset className="filter-group">
      <legend>{legend}</legend>
      <div className="filter-options">
        {options.map((v) => (
          <label key={v} className="filter-option">
            <input type="radio" name={name} value={v} checked={value === v} onChange={() => onPick(v)} />
            <span>{label(v)}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

const RANKINGS: readonly Ranking[] = ["points", "rating"];

/**
 * `ratings` is whether the club ranks by skill rating too (then "Ranked by" is a group); `sports` the club's sports, and
 * `ownSport` the one its rating board shows when none is chosen (the choice is offered with two or more sports).
 */
export function FiltersSheet({ draft: start, ratings, sports, ownSport, onApply, onClose }: { draft: Draft; ratings: boolean; sports: readonly string[]; ownSport: string | null; onApply: (d: Draft) => void; onClose: () => void }) {
  const t = useT(useCurrentClub().config);
  const w = useCompeteT();
  const r = useRatingsT();
  const lang = useLang();
  const [draft, setDraft] = useState<Draft>({ ...start, by: start.by ?? "points" });
  const rating = draft.by === "rating";
  const changed = rating || draft.period !== NO_FILTERS.period || draft.source !== NO_FILTERS.source;
  const shownSport = draft.sport ?? ownSport ?? sports[0];
  return (
    <Dialog label={w("compete_filters")} onClose={onClose} className="filters-sheet sheet">
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          onApply(draft);
        }}
      >
        <div className="filters-head">
          <h2>{w("compete_filters")}</h2>
          <button type="button" className="icon-button" aria-label={w("compete_close")} onClick={onClose}>
            <Icon name="close" size={22} />
          </button>
        </div>
        {ratings && (
          <Group legend={w("compete_ranked_by")} name="by" value={draft.by ?? "points"} options={RANKINGS} label={(v) => w(v === "rating" ? "compete_by_rating" : "compete_by_points")} onPick={(by) => setDraft({ ...draft, by })} />
        )}
        {rating ? (
          <>
            <Group legend={r("discipline_label")} name="discipline" value={draft.discipline ?? "doubles"} options={DISCIPLINES} label={(v) => r(v)} onPick={(discipline) => setDraft({ ...draft, discipline })} />
            {sports.length > 1 && (
              <Group legend={w("compete_sport")} name="sport" value={shownSport} options={sports} label={(v) => sportLabel(v, lang)} onPick={(sport) => setDraft({ ...draft, sport })} />
            )}
          </>
        ) : (
          <>
            <Group legend={t("lb_period")} name="period" value={draft.period} options={PERIODS} label={(v) => t(PERIOD_LABEL[v])} onPick={(period) => setDraft({ ...draft, period })} />
            <Group legend={t("lb_points_from")} name="source" value={draft.source} options={SOURCES} label={(v) => t(SOURCE_LABEL[v])} onPick={(source) => setDraft({ ...draft, source })} />
          </>
        )}
        <div className="filters-actions">
          <button type="submit" className="button button-primary">{w("compete_show_results")}</button>
          <button type="button" className="button button-quiet" disabled={!changed} onClick={() => setDraft({ ...NO_FILTERS, by: "points" })}>{w("compete_clear_all")}</button>
        </div>
      </form>
    </Dialog>
  );
}

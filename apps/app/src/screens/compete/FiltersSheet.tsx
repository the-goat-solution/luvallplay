// Compete's one Filters sheet (build sheet N1): the period and where the points come from, as two groups of radio
// buttons (the keyboard's arrows and a screen reader's group names come with them). The choice is a draft until
// "Show results"; Escape or Close leaves the board as it was. A sheet from the bottom on a phone, a dialog on a wide
// screen (components/Dialog.tsx). Loaded only when the button is pressed (screens/compete/Board.tsx), with its styles.
import { useState } from "react";
import { Dialog } from "../../components/Dialog.tsx";
import { Icon } from "../../components/Icon.tsx";
import { useCurrentClub, useT } from "../../hooks.tsx";
import { NO_FILTERS, PERIODS, SOURCES, type Draft } from "../../lib/compete-board.ts";
import { PERIOD_LABEL, SOURCE_LABEL } from "./labels.ts";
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

export function FiltersSheet({ draft: start, onApply, onClose }: { draft: Draft; onApply: (d: Draft) => void; onClose: () => void }) {
  const t = useT(useCurrentClub().config);
  const w = useCompeteT();
  const [draft, setDraft] = useState<Draft>(start);
  const changed = draft.period !== NO_FILTERS.period || draft.source !== NO_FILTERS.source;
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
        <Group legend={t("lb_period")} name="period" value={draft.period} options={PERIODS} label={(v) => t(PERIOD_LABEL[v])} onPick={(period) => setDraft({ ...draft, period })} />
        <Group legend={t("lb_points_from")} name="source" value={draft.source} options={SOURCES} label={(v) => t(SOURCE_LABEL[v])} onPick={(source) => setDraft({ ...draft, source })} />
        <div className="filters-actions">
          <button type="submit" className="button button-primary">{w("compete_show_results")}</button>
          <button type="button" className="button button-quiet" disabled={!changed} onClick={() => setDraft({ ...NO_FILTERS })}>{w("compete_clear_all")}</button>
        </div>
      </form>
    </Dialog>
  );
}

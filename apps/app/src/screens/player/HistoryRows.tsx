// The rows of a player's history (Me's latest few, and the History page's all): the day, and how the round robin went.
import type { HistoryEntry } from "./history.ts";
import type { T } from "../../lib/messages.ts";

type Rr = { date: string; points: number; wins: number; losses: number; placing: number; teams: number };

export function HistoryRows({ entries, t, ord, date }: { entries: readonly HistoryEntry<Rr>[]; t: T; ord: (n: number) => string; date: (d: string) => string }) {
  return (
    <ul className="rows">
      {entries.map(({ date: d, rr }) => (
        <li key={d} className="row">
          <span className="row-text">
            <time dateTime={d}>{date(d)}</time>
            <span className="muted small">{rr ? t("pl_history_rr", { pts: rr.points, w: rr.wins, l: rr.losses, place: t("pl_rr_place", { place: ord(rr.placing), teams: rr.teams }) }) : t("pl_history_day")}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}

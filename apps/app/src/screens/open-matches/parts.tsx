// Pieces shared by the open matches' screens: a game's one-line facts and its row
// in a list (a link to the game's own page). Loaded with those screens only.
import { Link } from "@tanstack/react-router";
import { instantDayTime } from "../../lib/format.ts";
import { usePlace } from "../me/parts.tsx";
import type { OpenMatch, OpenT } from "./data.ts";
import { DISCIPLINE_KEY, LEVEL_KEY, freeKey } from "./logic.ts";

/** "Fri 12 Dec, 7:00 pm" in the club's own time zone. */
export function useWhen(): (iso: string) => string {
  const { locale, timezone } = usePlace();
  return (iso) => instantDayTime(iso, locale, timezone);
}

/** Who is in, by name: a name hidden from this person is "a player", and the person themselves is "you". */
export function peopleNames(m: OpenMatch, t: OpenT): string[] {
  return m.people.map((p) => (p.you ? t("you") : (p.name ?? t("placeholder_name"))));
}

/** How full a game is, as a tag: free slots while it is open, else its state. */
export function StateTag({ m, t }: { m: OpenMatch; t: OpenT }) {
  if (m.state === "open") {
    const f = freeKey(m.freeSlots);
    return <span className="pill pill-active">{t(f.key, { n: f.n })}</span>;
  }
  return <span className="tag tag-quiet">{t(m.state === "full" ? "state_full" : m.state === "started" ? "state_started" : "state_cancelled")}</span>;
}

/** The hints under a game's time: where, the level and the format. */
export function hintsOf(m: OpenMatch, t: OpenT): string[] {
  return [m.place, m.level ? t("level_line", { level: t(LEVEL_KEY[m.level]) }) : null, m.discipline ? t(DISCIPLINE_KEY[m.discipline]) : null].filter((x): x is string => !!x);
}

/** One game in a list: its time, where, who is in and the free slots; the whole row opens the game. */
export function MatchRow({ m, t }: { m: OpenMatch; t: OpenT }) {
  const when = useWhen();
  const hints = hintsOf(m, t);
  return (
    <li className="row">
      <Link to="/open-matches/$id" params={{ id: String(m.id) }} className="row-text open-match-link">
        <strong>{when(m.startsAt)}</strong>
        {hints.length > 0 && <span className="muted small">{hints.join(" · ")}</span>}
        <span className="muted small">{peopleNames(m, t).join(", ")}</span>
        {(m.joined || m.mine) && <span className="small">{t(m.mine ? "your_match" : "youre_in")}</span>}
      </Link>
      <StateTag m={m} t={t} />
    </li>
  );
}

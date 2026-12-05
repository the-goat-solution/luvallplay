// The "Rotating partners" card on a club's Play page (module `round-robin`, build
// sheet item 2.3): the live leaderboard of the night, the person's own next
// match (court, partner, opponents) and the rounds so far. A chunk of its own
// (React.lazy where it is shown), so neither the first screen nor a club without
// the module carries it; with the module off it draws nothing and asks the
// server nothing. Read only: an admin runs the night and enters every score.
// Social results never change ratings, and the card says so.
// King of the Court (item 2.7): the same card, with the player's court named (court
// 1 is the King court), how they got to it (moved up, moved down, stays), a Court
// column on the table and a one-line note on how the night works.
import { useState } from "react";
import { LoadError } from "../../components/LoadError.tsx";
import { useRotationList, useRotationNight, useRotationApi, useRotationT, type RotationNight, type RotationT } from "./data.ts";
import { chosenNight, mineState, moveKey, shownNights, signed } from "./logic.ts";
import "../../styles/rotation.css";

type Person = RotationNight["standings"][number]["person"];

/** A person's name as shown: "A player" when the server hid it, with "(you)" for the person looking. */
function nameOf(p: Person, t: RotationT): string {
  const name = p.name ?? t("placeholder_name");
  return p.you ? `${name} (${t("you")})` : name;
}
const pair = (people: Person[], t: RotationT) => people.map((p) => nameOf(p, t)).join(" & ");

export default function RotationCard() {
  const { on } = useRotationApi();
  const t = useRotationT();
  const list = useRotationList();
  const [picked, setPicked] = useState<number | null>(null);
  const shown = shownNights(list.data?.events ?? [], new Date());
  const night = chosenNight(shown, picked);
  const detail = useRotationNight(night?.id ?? null, night?.status === "live");
  if (!on) return null;
  const others = shown.filter((e) => e.id !== night?.id);
  return (
    <section className="card stack rotation" aria-labelledby="club-rotation" aria-busy={list.isPending} data-section="rotation">
      <div className="card-head">
        <h2 id="club-rotation">{t("title")}</h2>
      </div>
      {list.isPending ? (
        <p className="muted">{t("loading")}</p>
      ) : list.isError && !list.data ? (
        <LoadError compact onRetry={() => void list.refetch()} />
      ) : !night ? (
        <>
          <p className="muted">{t("card_lead")}</p>
          <p><strong>{t("empty_title")}</strong></p>
          <p className="muted">{t("empty_body")}</p>
        </>
      ) : detail.isPending ? (
        <p className="muted">{t("loading")}</p>
      ) : detail.isError && !detail.data ? (
        <LoadError compact onRetry={() => void detail.refetch()} />
      ) : (
        <Night night={detail.data.event} t={t} />
      )}
      {others.length > 0 && (
        <details className="rotation-others">
          <summary>{t("earlier_nights")}</summary>
          <ul className="rows">
            {others.map((e) => (
              <li key={e.id}>
                <button type="button" className="button button-quiet rotation-pick" onClick={() => setPicked(e.id)}>
                  <span>{e.title}</span>
                  <span className="muted">{e.playedOn}</span>
                </button>
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}

function Night({ night, t }: { night: RotationNight; t: RotationT }) {
  const live = night.status === "live";
  const state = mineState(night);
  const anyScore = night.standings.some((s) => s.played > 0);
  const king = night.kind === "king_of_court";
  return (
    <>
      <div className="rotation-head">
        <p className="rotation-title">{night.title}</p>
        <span className={live ? "pill pill-active" : "pill"}>{t(live ? "status_live" : "status_finished")}</span>
      </div>
      <p className="muted">
        {t("meta", { date: night.playedOn, players: night.players, points: night.pointsPerMatch })}
        {" · "}
        {live ? t("rounds_progress", { n: night.roundsStarted, total: night.roundsPlanned }) : t("rounds_progress_finished", { n: night.roundsStarted, total: night.roundsPlanned })}
      </p>
      {night.kind === "mexicano" && <p className="muted">{t("format_mexicano_note")}</p>}
      {king && <p className="muted">{t("format_king_note")}</p>}

      <div className={`rotation-mine${state === "next" ? " rotation-mine-next" : ""}`} aria-live="polite" data-state={state}>
        <h3>{t("mine_title")}</h3>
        {state === "next" && night.me?.next && (
          <>
            <p className="rotation-court">{t(king && night.me.next.court === 1 ? "mine_court_king" : "mine_court", { n: night.me.next.court })}</p>
            {king && moveKey(night.me.next) && <p className="muted">{t(moveKey(night.me.next)!)}</p>}
            <p className="muted">{t("mine_round", { n: night.me.next.round })}</p>
            <p>{t("mine_partner", { name: nameOf(night.me.next.partner, t) })}</p>
            <p>{t("mine_against", { names: pair(night.me.next.opponents, t) })}</p>
          </>
        )}
        {state === "sitting_out" && <p>{t("mine_sit_out")}</p>}
        {state === "waiting" && <p className="muted">{t("mine_waiting")}</p>}
        {state === "finished" && <p className="muted">{t("mine_finished")}</p>}
        {state === "not_playing" && <p className="muted">{t("mine_not_playing")}</p>}
        {night.me?.rank != null && <p className="rotation-rank">{t("mine_rank", { rank: night.me.rank })}</p>}
      </div>

      <h3>{t("board_title")}</h3>
      {anyScore ? (
        <div className="rotation-table-wrap">
          <table className="rotation-table">
            <caption className="visually-hidden">{t("board_title")}</caption>
            <thead>
              <tr>
                <th scope="col">{t("col_rank")}</th>
                <th scope="col">{t("col_player")}</th>
                {king && <th scope="col" title={t("col_court_long")}>{t("col_court")}</th>}
                <th scope="col" title={t("col_played_long")}>{t("col_played")}</th>
                <th scope="col" title={t("col_wins_long")}>{t("col_wins")}</th>
                <th scope="col" title={t("col_points_long")}>{t("col_points")}</th>
                <th scope="col" title={t("col_diff_long")}>{t("col_diff")}</th>
              </tr>
            </thead>
            <tbody>
              {night.standings.map((s, i) => (
                <tr key={i} className={s.person.you ? "rotation-you" : undefined}>
                  <td>{s.rank}</td>
                  <th scope="row">{nameOf(s.person, t)}</th>
                  {king && <td>{s.court ?? "-"}</td>}
                  <td>{s.played}</td>
                  <td>{s.wins}</td>
                  <td>{s.pointsFor}</td>
                  <td>{signed(s.diff)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="muted">{t("board_empty")}</p>
      )}
      <p className="muted rotation-note">{t(king ? "board_note_king" : "board_note")}</p>

      {night.rounds.length > 0 && (
        <details className="rotation-rounds">
          <summary>{t("rounds_title")}</summary>
          <ol className="rotation-round-list">
            {[...night.rounds].reverse().map((r) => (
              <li key={r.round} className="rotation-round">
                <p className="rotation-round-head">
                  <strong>{t("round_n", { n: r.round })}</strong>
                  <span className={r.status === "live" ? "pill pill-active" : "pill"}>{t(r.status === "live" ? "round_live" : "round_done")}</span>
                </p>
                <ul className="rotation-matches">
                  {r.matches.map((m) => (
                    <li key={m.court} className={m.mine ? "rotation-match rotation-you" : "rotation-match"}>
                      <span className="rotation-match-court">{t(king && m.court === 1 ? "court_king" : "court_n", { n: m.court })}</span>
                      <span className="rotation-match-names">{pair(m.a, t)}</span>
                      <span className="rotation-match-score">{m.scoreA !== null && m.scoreB !== null ? `${m.scoreA} – ${m.scoreB}` : t("not_scored")}</span>
                      <span className="rotation-match-names">{pair(m.b, t)}</span>
                    </li>
                  ))}
                </ul>
                {r.byes.length > 0 && <p className="muted">{t("sitting_out", { names: pair(r.byes, t) })}</p>}
              </li>
            ))}
          </ol>
        </details>
      )}
    </>
  );
}

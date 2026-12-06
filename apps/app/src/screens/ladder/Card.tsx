// The "Pairs ladder" card on a club's Play page (module `polls`, build sheet item 2.8):
// the person's own pair (or the way to start one), the ladder with a Challenge button
// on each pair they may challenge, the challenges going (answer, take back, enter the
// score in the challenge's game) and the last results. A chunk of its own (React.lazy
// where it is shown), so neither the first screen nor a club without the module
// carries it; with the module off it draws nothing and asks the server nothing.
// Who may challenge, who may answer and every name shown are the server's; this only
// draws what comes back. No chat: a pair talks to the other in person.
import { useState, type FormEvent } from "react";
import { Link } from "@tanstack/react-router";
import { LoadError } from "../../components/LoadError.tsx";
import { useLadder, useLadderActions, useLadderApi, useLadderT, usePartners, type Ladder, type LadderChallenge, type LadderPair, type LadderT } from "./data.ts";
import { dayOf, ladderErrorKey, otherSide, pairLabel, pauseDays, pauseView, resultLine, returnDay } from "./logic.ts";
import "../../styles/ladder.css";

type Actions = ReturnType<typeof useLadderActions>;

const NAME_MAX = 40;

export default function LadderCard() {
  const { on } = useLadderApi();
  const t = useLadderT();
  const list = useLadder();
  const actions = useLadderActions();
  if (!on) return null;
  const data = list.data;
  const failed = Object.values(actions).find((m) => m.isError)?.error;
  return (
    <section className="card stack ladder" aria-labelledby="club-ladder" aria-busy={list.isPending} data-section="ladder">
      <div className="card-head">
        <h2 id="club-ladder">{t("title")}</h2>
      </div>
      {list.isPending ? (
        <p className="muted">{t("loading")}</p>
      ) : list.isError && !data ? (
        <LoadError compact onRetry={() => void list.refetch()} />
      ) : data ? (
        <>
          <p className="muted">{t("card_lead")}</p>
          {failed != null && <p role="alert" className="ladder-error">{t(ladderErrorKey(failed), { n: data.rules.maxReach })}</p>}
          <Mine data={data} t={t} actions={actions} />
          <Open data={data} t={t} actions={actions} />
          <Board data={data} t={t} actions={actions} />
          <Recent data={data} t={t} />
          <Season data={data} t={t} />
          <Rules data={data} t={t} />
        </>
      ) : null}
    </section>
  );
}

/** The person's own pair: waiting for the partner, asked by someone, on the ladder, or nothing yet (pick a partner). */
function Mine({ data, t, actions }: { data: Ladder; t: LadderT; actions: Actions }) {
  const [leaving, setLeaving] = useState(false);
  const me = data.me;
  if (!me) return <Start t={t} actions={actions} />;
  const pair = me.pair;
  const partner = pair.players.find((p) => !p.you);
  const partnerName = partner?.name ?? t("placeholder_name");
  if (pair.status === "pending") {
    return (
      <div className="ladder-mine" data-state="pending">
        <h3>{t("your_pair")}</h3>
        {me.proposedByMe ? (
          <>
            <p>{t("asked_wait", { name: partnerName })}</p>
            <button type="button" className="button button-quiet" disabled={actions.leave.isPending} onClick={() => actions.leave.mutate(pair.id)}>{t("take_back")}</button>
          </>
        ) : (
          <>
            <p><strong>{t("invited_title", { name: partnerName })}</strong></p>
            <p className="muted">{t("invited_body")}</p>
            <div className="actions">
              <button type="button" className="button button-primary" disabled={actions.answerPair.isPending} onClick={() => actions.answerPair.mutate({ id: pair.id, accept: true })}>{t("accept")}</button>
              <button type="button" className="button button-quiet" disabled={actions.answerPair.isPending} onClick={() => actions.answerPair.mutate({ id: pair.id, accept: false })}>{t("decline")}</button>
            </div>
          </>
        )}
      </div>
    );
  }
  return (
    <div className="ladder-mine" data-state="active">
      <h3>{pair.name ?? t("your_pair")}</h3>
      <p>{t("pair_active", { n: pair.position ?? "", name: partnerName }).replace("..", ".")}</p>
      <p className="muted small">{[t("record", { won: pair.wins, lost: pair.losses }), t("pair_points", { n: pair.points })].join(" · ")}</p>
      <Pause data={data} t={t} actions={actions} />
      {leaving ? (
        <div className="stack">
          <p>{t("leave_confirm")}</p>
          <div className="actions">
            <button type="button" className="button button-danger" disabled={actions.leave.isPending} onClick={() => actions.leave.mutate(pair.id, { onSuccess: () => setLeaving(false) })}>{t("leave_pair")}</button>
            <button type="button" className="button button-quiet" onClick={() => setLeaving(false)}>{t("decline")}</button>
          </div>
        </div>
      ) : (
        <button type="button" className="button button-quiet button-small" onClick={() => setLeaving(true)}>{t("leave_pair")}</button>
      )}
    </div>
  );
}

/** No pair yet: pick a partner (searching by name) and, if wanted, name the pair. */
function Start({ t, actions }: { t: LadderT; actions: Actions }) {
  const [q, setQ] = useState("");
  const [partner, setPartner] = useState("");
  const [name, setName] = useState("");
  const partners = usePartners(q.trim(), true);
  const list = partners.data?.partners ?? [];
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const id = Number(partner);
    if (!Number.isSafeInteger(id) || id <= 0) return;
    actions.pair.mutate({ partnerId: id, name: name.trim() || null });
  };
  return (
    <form className="ladder-mine stack" onSubmit={submit} data-state="none">
      <h3>{t("no_pair_title")}</h3>
      <p className="muted">{t("no_pair_body")}</p>
      <label className="field">
        <span>{t("partner_search")}</span>
        <input type="search" value={q} maxLength={40} autoComplete="off" onChange={(e) => setQ(e.target.value)} />
      </label>
      <label className="field">
        <span>{t("partner_label")}</span>
        <select value={partner} required onChange={(e) => setPartner(e.target.value)}>
          <option value="">{list.length === 0 && !partners.isPending ? t("partner_none") : t("partner_choose")}</option>
          {list.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      </label>
      <label className="field">
        <span>{t("pair_name_label")}</span>
        <input type="text" value={name} maxLength={NAME_MAX} autoComplete="off" onChange={(e) => setName(e.target.value)} />
        <span className="muted small">{t("pair_name_hint", { n: NAME_MAX })}</span>
      </label>
      <div className="actions">
        <button type="submit" className="button button-primary" disabled={!partner || actions.pair.isPending}>{t("ask_button")}</button>
      </div>
    </form>
  );
}

/** The ladder, position 1 first. A Challenge button only on the pairs the server says the person may challenge now. */
function Board({ data, t, actions }: { data: Ladder; t: LadderT; actions: Actions }) {
  const n = data.pairs.length;
  return (
    <div className="ladder-board">
      <h3>{t("ladder_title")}</h3>
      {n === 0 ? (
        <>
          <p><strong>{t("empty_title")}</strong></p>
          <p className="muted">{t("empty_body")}</p>
        </>
      ) : (
        <>
          <p className="muted small">{n === 1 ? t("ladder_count_one") : t("ladder_count", { n })}</p>
          <ol className="rows ladder-list">
            {data.pairs.map((p) => (
              <li key={p.id} className={`row ladder-row${p.mine ? " ladder-you" : ""}`}>
                <span className="ladder-place" aria-label={t("position", { n: p.position ?? "" })}>{p.position}</span>
                <span className="row-text">
                  <strong>{pairLabel(p, t)}{p.mine ? ` (${t("you")})` : ""}</strong>
                  <span className="muted small">{[t("record", { won: p.wins, lost: p.losses }), t("points_short", { n: p.points })].join(" · ")}</span>
                  {p.pausedUntil ? (
                    <span className="ladder-badge" data-badge="paused">{t("paused_badge", { date: dayOf(p.pausedUntil) })}</span>
                  ) : p.protectedUntil ? (
                    <span className="ladder-badge ladder-badge-quiet" data-badge="resting">{t("resting_badge", { date: dayOf(p.protectedUntil) })}</span>
                  ) : null}
                </span>
                {p.canChallenge && (
                  <button type="button" className="button button-small" disabled={actions.challenge.isPending} aria-label={t("challenge_label", { name: pairLabel(p, t) })} onClick={() => actions.challenge.mutate(p.id)}>
                    {t("challenge_button")}
                  </button>
                )}
              </li>
            ))}
          </ol>
        </>
      )}
    </div>
  );
}

/** The challenge as one sentence for whoever is looking: incoming, outgoing, accepted (to play), or someone else's. */
function openLine(c: LadderChallenge, t: LadderT): string {
  const other = pairLabel(otherSide(c), t);
  if (c.status === "pending") {
    const by = dayOf(c.respondBy);
    if (c.side === "defender") return t("incoming", { name: other, date: by });
    if (c.side === "challenger") return t("outgoing", { name: other, date: by });
    return t("waiting", { name: pairLabel(c.challenger, t), other: pairLabel(c.defender, t), date: by });
  }
  const by = dayOf(c.playBy ?? c.respondBy);
  if (c.side) return t("accepted_you", { name: other, date: by });
  return t("accepted_other", { name: pairLabel(c.challenger, t), other: pairLabel(c.defender, t), date: by });
}

/** Challenges still going, with what the person may do about each. */
function Open({ data, t, actions }: { data: Ladder; t: LadderT; actions: Actions }) {
  return (
    <div className="ladder-open">
      <h3>{t("open_title")}</h3>
      {data.open.length === 0 ? (
        <p className="muted">{t("open_none")}</p>
      ) : (
        <ul className="rows">
          {data.open.map((c) => (
            <li key={c.id} className="row ladder-challenge">
              <span className="row-text">
                {openLine(c, t)}
                {c.canAnswer && c.declineCostsPlace && <span className="ladder-warn small">{t("decline_costs_place", { days: data.rules.declineWindowDays ?? 30, name: pairLabel(c.challenger, t) })}</span>}
              </span>
              <span className="actions">
                {c.canAnswer && (
                  <>
                    <button type="button" className="button button-primary button-small" disabled={actions.answerChallenge.isPending} onClick={() => actions.answerChallenge.mutate({ id: c.id, accept: true })}>{t("accept_challenge")}</button>
                    {/* Past the free decline the button says what it costs, so no "are you sure?" is needed. */}
                    <button type="button" className={`button button-small ${c.declineCostsPlace ? "button-danger" : "button-quiet"}`} disabled={actions.answerChallenge.isPending} onClick={() => actions.answerChallenge.mutate({ id: c.id, accept: false })}>{t(c.declineCostsPlace ? "decline_give_place" : "decline_challenge")}</button>
                  </>
                )}
                {c.canCancel && (
                  <button type="button" className="button button-quiet button-small" disabled={actions.cancel.isPending} onClick={() => actions.cancel.mutate(c.id)}>{t("withdraw")}</button>
                )}
                {c.status === "accepted" && c.side && c.openMatchId !== null && (
                  <Link to="/open-matches/$id" params={{ id: String(c.openMatchId) }} className="button button-small">{t("enter_score")}</Link>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** The last challenges that ended, newest first: who won, whether the pairs swapped, the bonus. */
function Recent({ data, t }: { data: Ladder; t: LadderT }) {
  return (
    <div className="ladder-recent">
      <h3>{t("recent_title")}</h3>
      {data.recent.length === 0 ? (
        <p className="muted">{t("recent_none")}</p>
      ) : (
        <ul className="rows">
          {data.recent.map((c) => {
            const r = resultLine(c);
            const parts = [t(r.key, { winner: pairLabel(r.winner, t), loser: pairLabel(r.loser, t) })];
            if (c.status === "played" || c.forfeit) {
              parts.push(c.swapped ? t("recent_swapped") : t("recent_kept"));
              if (c.bonus > 0) parts.push(t("recent_bonus", { n: c.bonus }));
            }
            return <li key={c.id} className="row"><span className="row-text">{parts.join(" ")}</span></li>;
          })}
        </ul>
      )}
    </div>
  );
}

/** The rules in the server's own numbers, folded away until asked for. */
function Rules({ data, t }: { data: Ladder; t: LadderT }) {
  const r = data.rules;
  return (
    <details className="ladder-rules">
      <summary>{t("rules_title")}</summary>
      <ul className="stack">
        <li>{t("rules_reach", { n: r.maxReach })}</li>
        <li>{t("rules_answer", { days: r.respondDays, cooldown: r.forfeitCooldownDays })}</li>
        {r.freeDeclines != null && r.declineWindowDays != null && <li>{t("rules_decline", { free: r.freeDeclines, window: r.declineWindowDays })}</li>}
        <li>{t("rules_play", { days: r.playDays })}</li>
        <li>{t("rules_win", { points: r.winBonus })}</li>
        {r.rematchCooldownDays != null && <li>{t("rules_rematch", { days: r.rematchCooldownDays })}</li>}
        {r.pauseMaxDays != null && r.pausesPerYear != null && r.pauseGraceDays != null && <li>{t("rules_pause", { max: r.pauseMaxDays, times: r.pausesPerYear, grace: r.pauseGraceDays })}</li>}
      </ul>
    </details>
  );
}

/**
 * Holiday pause for the person's own pair. Paused: the date it ends and a way to end it early. Otherwise a button that opens a
 * small form (how many days); when a challenge is still waiting, pausing cancels it, so the person ticks a box to say so first.
 * Accepted challenge or both pauses used: the reason, in words. The rules and the refusals are the server's.
 */
function Pause({ data, t, actions }: { data: Ladder; t: LadderT; actions: Actions }) {
  const [open, setOpen] = useState(false);
  const [days, setDays] = useState("7");
  const [agree, setAgree] = useState(false);
  const me = data.me;
  if (!me || me.pair.status !== "active") return null;
  const view = pauseView(me, new Date());
  const info = me.pause;
  if (view.kind === "paused") {
    return (
      <div className="ladder-pause stack" data-state="paused" role="status">
        <p><strong>{t("paused_you", { date: dayOf(me.pair.pausedUntil ?? "") })}</strong></p>
        <p className="muted small">{t("pause_end_note", { days: data.rules.pauseGraceDays ?? 3 })}</p>
        <div className="actions">
          <button type="button" className="button button-quiet button-small" disabled={actions.pauseEnd.isPending} onClick={() => actions.pauseEnd.mutate(me.pair.id)}>{t("pause_end")}</button>
        </div>
      </div>
    );
  }
  const resting = me.pair.protectedUntil ? <p className="muted small">{t("resting_you", { date: dayOf(me.pair.protectedUntil) })}</p> : null;
  if (view.kind === "none") return resting;
  if (view.kind === "accepted") return <>{resting}<p className="muted small">{t("pause_blocked_accepted")}</p></>;
  if (view.kind === "limit") return <>{resting}<p className="muted small">{t("pause_limit", { date: dayOf(info?.nextAt ?? "") })}</p></>;
  const max = info?.maxDays ?? data.rules.pauseMaxDays ?? 21;
  if (!open) {
    return (
      <>
        {resting}
        <button type="button" className="button button-quiet button-small" onClick={() => setOpen(true)}>{t("pause_open")}</button>
      </>
    );
  }
  const n = pauseDays(days, max);
  const pendingWith = data.open.filter((c) => c.status === "pending" && c.side !== null).map((c) => pairLabel(otherSide(c), t))[0] ?? "";
  const mustAgree = view.pending > 0 && !agree;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (n === null || mustAgree) return;
    actions.pauseStart.mutate({ id: me.pair.id, days: n, confirmCancel: view.pending > 0 }, { onSuccess: () => { setOpen(false); setAgree(false); } });
  };
  return (
    <form className="ladder-pause stack" onSubmit={submit} data-state="form">
      <h4>{t("pause_title")}</h4>
      <p className="muted small">{t("pause_lead", { max })}</p>
      <label className="field">
        <span>{t("pause_days")}</span>
        <input type="number" inputMode="numeric" min={1} max={max} step={1} value={days} required aria-describedby="ladder-pause-hint" onChange={(e) => setDays(e.target.value)} />
        <span id="ladder-pause-hint" className="muted small">{[t("pause_days_hint", { max }), n !== null ? t("pause_return", { date: returnDay(new Date(), n) }) : ""].filter(Boolean).join(" ")}</span>
      </label>
      {info && <p className="muted small">{t("pause_left", { left: info.left, total: data.rules.pausesPerYear ?? 2 })}</p>}
      {view.pending > 0 && (
        <>
          <p className="ladder-warn small">{t("pause_cancel_warn", { name: pendingWith })}</p>
          <label className="ladder-check">
            <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} />
            <span>{t("pause_cancel_check", { name: pendingWith })}</span>
          </label>
        </>
      )}
      <div className="actions">
        <button type="submit" className="button button-primary" disabled={n === null || mustAgree || actions.pauseStart.isPending}>{t("pause_start")}</button>
        <button type="button" className="button button-quiet" onClick={() => { setOpen(false); setAgree(false); }}>{t("pause_not_now")}</button>
      </div>
    </form>
  );
}

/** The final table of the season that ended last, read-only and folded away until asked for. */
function Season({ data, t }: { data: Ladder; t: LadderT }) {
  const s = data.lastSeason;
  if (!s || s.lines.length === 0) return null;
  const mine = s.lines.find((l) => l.mine);
  return (
    <details className="ladder-season">
      <summary>{t("season_title")}</summary>
      <div className="stack">
        <p className="muted small">{t("season_lead", { date: dayOf(s.endedAt) })}</p>
        {mine && <p><strong>{t("season_you", { n: mine.position, points: mine.points })}</strong></p>}
        <ol className="rows ladder-list">
          {s.lines.map((l) => (
            <li key={l.position} className={`row ladder-row${l.mine ? " ladder-you" : ""}`}>
              <span className="ladder-place" aria-label={t("position", { n: l.position })}>{l.position}</span>
              <span className="row-text">
                <strong>{l.name ?? t("pair_names", { a: l.players[0]?.name ?? t("placeholder_name"), b: l.players[1]?.name ?? t("placeholder_name") })}{l.mine ? ` (${t("you")})` : ""}</strong>
                <span className="muted small">{t("points_short", { n: l.points })}</span>
              </span>
            </li>
          ))}
        </ol>
      </div>
    </details>
  );
}

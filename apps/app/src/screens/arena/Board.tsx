// The Arena board's cards: your pair (or a request), your challenges, games
// live now, open challenges, and the crown, feed and hot streak.
import { useState, type CSSProperties, type FormEvent } from "react";
import { storage } from "../../app.ts";
import { feedFor, readFeedView, saveFeedView, wonBy, type FeedView } from "./feed.ts";
import { Link } from "@tanstack/react-router";
import { useCurrentClub, useT } from "../../hooks.tsx";
import { localeOf, openFor } from "../../lib/format.ts";
import { errorCode, faces, isSingles, pairTitle, useArenaAction, type ArenaState, type Challenge, type Chip, type Pair } from "./data.ts";
import type { ArenaT } from "./words.ts";
import { MatchStats } from "./Stats.tsx";
import { RankIcon } from "../../components/RankIcon.tsx";
import { useVisionStatus } from "../vision/data.ts";
import { Icon } from "../../components/Icon.tsx";
import { Duo, Rays, Sticker } from "../../components/Stage.tsx";
import { ChallengeMore, PairMore } from "../safety/Safety.tsx";
import type { SafetyAsk } from "../safety/logic.ts";
import { InfoTip } from "../../components/InfoTip.tsx";
import { recordStatsHint } from "../../lib/native/platform.ts";
import { Picture } from "../../components/Picture.tsx";

/** "Set up {visionName}", with "Free now" during the tracker's free trial (as on the website; the store app has its own dates and names no price). */
function RecordStats({ id, t, hint = false }: { id: number; t: ArenaT; hint?: boolean }) {
  const { free: trial, hint: hintKey } = recordStatsHint(!!useVisionStatus().data?.trial);
  return (
    <span className="stack-tight">
      <Link to="/vision" search={{ challenge: id } as never} className="button">
        <Icon name="vision" size={18} />
        {noEmoji(t("rec_stats"))}
        {trial && <em className="tag free-tag">{t("rec_stats_free")}</em>}
      </Link>
      {hint && <span className="muted small">{t(hintKey)}</span>}
    </span>
  );
}

/** The shared dictionary's few emoji stand-ins, dropped: the app draws its own icons. */
const noEmoji = (s: string) => s.replace(/^\p{Extended_Pictographic}\uFE0F?\s*/u, "");

/** `onAsk`: report or block from a card's "···" (screens/safety); without it, no "···". */
type Props = { t: ArenaT; rank: (i: number) => string; onError: (code: string) => void; onAsk?: (ask: SafetyAsk) => void };
type MeView = NonNullable<ArenaState["me"]>;
const HOUR = 3_600_000;

function Person({ p, rank }: { p: Chip; rank: (i: number) => string }) {
  return (
    <span className="person">
      <span className="board-face">
        <Picture className="avatar avatar-small" src={p.avatarUrl} initials={p.initials} />
        <RankIcon index={p.rank} px={20} className="board-face-rank" />
      </span>
      <span className="person-text">
        <strong>{p.name}</strong>
        <span className="muted small">{rank(p.rank)}</span>
      </span>
    </span>
  );
}

/**
 * A pair. Compact (the board's match cards): both faces with their rank
 * badges, the pair's name and the two ranks in short. Full (your own pair):
 * each player on a line with the whole rank name.
 */
function PairBlock({ pair, rank, full = false }: { pair: Pair; rank: (i: number) => string; full?: boolean }) {
  const people = faces(pair.players);
  // A singles side: one player, with their whole rank.
  if (people.length === 1) {
    return (
      <div className="pair-block pair-compact">
        <Duo players={people} size="sm" rankLabel />
        <strong className="pair-name">{people[0].name}</strong>
        <span className="muted small">{rank(people[0].rank).split(" + ")[0]}</span>
      </div>
    );
  }
  if (full) {
    return (
      <div className="pair-block">
        {pair.name && <strong className="pair-name">{pair.name}</strong>}
        <Person p={pair.players[0]} rank={rank} />
        <Person p={pair.players[1]} rank={rank} />
      </div>
    );
  }
  const short = (i: number) => rank(i).split(" + ")[0];
  return (
    <div className="pair-block pair-compact">
      <Duo players={pair.players} size="sm" rankLabel />
      <strong className="pair-name">{pair.name || pairTitle(pair)}</strong>
      <span className="muted small">{pair.name ? `${pair.players[0].name} & ${pair.players[1].name}` : `${short(pair.players[0].rank)} · ${short(pair.players[1].rank)}`}</span>
    </div>
  );
}

/** Someone wants to team up (or you asked someone). */
export function Requests({ me, t, onError }: { me: MeView } & Omit<Props, "rank">) {
  const action = useArenaAction();
  const run = (a: Parameters<typeof action.mutate>[0]) => action.mutate(a, { onError: (e) => onError(errorCode(e)) });
  if (me.incomingRequest) {
    return (
      <section className="card stack arena-me" aria-labelledby="req-title" id="arena-me">
        <h2 id="req-title">{t("request_in", { name: me.incomingRequest.name })}</h2>
        <p className="muted">{t("request_in_body")}</p>
        {me.pair && <p className="notice">{t("replaces_pair")}</p>}
        <div className="actions">
          <button type="button" className="button button-primary" disabled={action.isPending} onClick={() => run({ action: "pair_respond", accept: true })}>{t("accept")}</button>
          <button type="button" className="button button-quiet" disabled={action.isPending} onClick={() => run({ action: "pair_respond", accept: false })}>{t("decline")}</button>
        </div>
      </section>
    );
  }
  if (!me.pair && me.outgoingRequest) {
    return (
      <section className="card stack arena-me" id="arena-me">
        <p role="status">{t("request_out", { name: me.outgoingRequest.name })}</p>
        <div><button type="button" className="button button-quiet" disabled={action.isPending} onClick={() => run({ action: "pair_cancel" })}>{t("cancel")}</button></div>
      </section>
    );
  }
  return null;
}

/** Your pair: its record, putting it up for a challenge (or taking it down), naming and splitting. */
export function PairPanel({ me, state, t, rank, onError, lang }: { me: MeView; state: ArenaState; lang: string } & Props) {
  const action = useArenaAction();
  const run = (a: Parameters<typeof action.mutate>[0], then?: () => void) => action.mutate(a, { onSuccess: then, onError: (e) => onError(errorCode(e)) });
  const pair = me.pair!;
  const partner = pair.players.find((p) => p.id !== me.id) ?? pair.players[1];
  const up = state.mine.find((c) => c.status === "open");
  const busy = state.mine.some((c) => ["accepted", "live", "awaiting", "disputed"].includes(c.status));
  const [composing, setComposing] = useState(false);
  const [days, setDays] = useState<0 | 3 | 7>(3);
  const [note, setNote] = useState("");
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState(pair.name ?? "");
  const post = (e?: FormEvent) => {
    e?.preventDefault();
    run({ action: "post", days, note: note.trim() }, () => { setComposing(false); setNote(""); });
  };
  const until = (iso: string) => new Date(iso).toLocaleString(localeOf(lang, ""), { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
  return (
    <section className="card stack arena-me" aria-labelledby="pair-title" id="arena-me">
      <div className="pair-head">
        <Duo players={pair.players} size="lg" />
        <div className="pair-head-text">
          <h2 className="title" id="pair-title">{pair.name || t("you_and", { name: partner.name })}</h2>
          <p className="muted small icon-line">
            {t("pair_record", { w: pair.record.won, l: pair.record.lost })}
            {pair.record.streak >= 2 && <> · {t("in_a_row", { n: pair.record.streak })}</>}
          </p>
        </div>
      </div>
      <PairBlock pair={pair} rank={rank} full />
      {up ? (
        <div className="stack up-now">
          <strong>{t("up_now")}</strong>
          <span className="muted small">{t("up_until", { when: until(up.availableUntil) })}</span>
          <div><button type="button" className="button" disabled={action.isPending} onClick={() => run({ action: "cancel", id: up.id })}>{t("take_down")}</button></div>
        </div>
      ) : busy ? null : composing ? (
        <form className="stack" onSubmit={post}>
          <fieldset className="stack">
            <legend>{t("open_for")}</legend>
            <div className="actions">
              {([0, 3, 7] as const).map((d) => (
                <label key={d} className="choice">
                  <input type="radio" name="days" checked={days === d} onChange={() => setDays(d)} />
                  <span>{t(`days_${d}`)}</span>
                </label>
              ))}
            </div>
          </fieldset>
          <label className="field">
            <span>{t("note_ph")}</span>
            <input value={note} maxLength={120} onChange={(e) => setNote(e.target.value)} />
          </label>
          <div className="actions">
            <button type="submit" className="button button-primary" disabled={action.isPending}>{t("post_btn")}</button>
            <button type="button" className="button button-quiet" onClick={() => setComposing(false)}>{t("cancel")}</button>
          </div>
        </form>
      ) : (
        <div className="stack">
          <button type="button" className="slab" disabled={action.isPending} onClick={() => run({ action: "post", days: 3, note: "" })}>
            <span className="slab-inner"><Icon name="bolt" size={22} />{t("throw_down")}</span>
          </button>
          <p className="muted small slab-hint">{t("throw_hint")}</p>
          <div className="actions">
            <button type="button" className="button button-quiet" onClick={() => setComposing(true)}>{t("post_options")}</button>
          </div>
        </div>
      )}
      {naming ? (
        <form className="actions" onSubmit={(e) => { e.preventDefault(); run({ action: "pair_rename", name: name.trim() }, () => setNaming(false)); }}>
          <label className="field grow">
            <span>{t("name_pair")}</span>
            <input value={name} maxLength={24} placeholder={t("name_ph")} onChange={(e) => setName(e.target.value)} />
          </label>
          <button type="submit" className="button" disabled={action.isPending}>{t("save")}</button>
          <button type="button" className="button button-quiet" onClick={() => setNaming(false)}>{t("cancel")}</button>
        </form>
      ) : (
        <div className="actions">
          {!busy && <button type="button" className="button button-quiet" onClick={() => setNaming(true)}>{t("name_pair")}</button>}
          <button
            type="button"
            className="button button-quiet"
            disabled={action.isPending}
            onClick={() => window.confirm(t("split_confirm", { name: partner.name })) && run({ action: "pair_leave" })}
          >
            {t("split")}
          </button>
        </div>
      )}
    </section>
  );
}

const scoreText = (c: Challenge, t: ArenaT) => (c.retiredBy ? t("retired_score") : `${c.scorePosting ?? 0}–${c.scoreAccepting ?? 0}`);

/** Why you can't accept, in words: the board's short line for it, else the Arena's error line. */
function blockerText(code: string, t: ArenaT): string {
  const short = t(`block_${code}` as Parameters<ArenaT>[0]);
  if (short !== `block_${code}`) return short;
  const long = t(`err_${code}` as Parameters<ArenaT>[0]);
  return long !== `err_${code}` ? long : t("err_generic");
}

/** "Singles · 1v1" on a singles card, so the format is never a guess (doubles is the board's usual). */
function FormatTag({ c, t }: { c: Challenge; t: ArenaT }) {
  return isSingles(c) ? (
    <span className="tag tag-bonus icon-line format-tag"><Icon name="oneVsOne" size={14} />{t("singles_tag")}</span>
  ) : null;
}

/** One of your challenges: a singles one waiting for an answer, or one under way (check in, call off, enter or answer a score). */
function MyChallenge({ c, t, rank, onError, onScore, onAsk, meId }: { c: Challenge; onScore: (c: Challenge) => void; meId: number | null } & Props) {
  const action = useArenaAction();
  const run = (a: Parameters<typeof action.mutate>[0]) => action.mutate(a, { onError: (e) => onError(errorCode(e)) });
  const [disputing, setDisputing] = useState(false);
  const visionOn = !!useCurrentClub().config?.modules.includes("vision");
  const info = useT(useCurrentClub().config)("info_label");
  const [note, setNote] = useState("");
  const them = c.mySide === "posting" ? c.accepting : c.posting;
  const names = them ? pairTitle(them) : "";
  const singles = isSingles(c);
  // A singles challenge waiting for its answer: sent by you (take it back) or to you (accept or decline).
  if (singles && c.status === "open") {
    const sentByMe = c.mySide === "posting";
    const other = sentByMe ? (c.invited?.name ?? "") : pairTitle(c.posting);
    return (
      <article className={`card stack challenge${sentByMe ? "" : " challenge-invite"}`} id={`challenge-${c.id}`} aria-label={sentByMe ? t("singles_waiting_short", { name: other }) : t("singles_incoming", { name: other })}>
        <p className="chips"><FormatTag c={c} t={t} /></p>
        <div className="versus">
          <PairBlock pair={c.posting} rank={rank} />
          <span className="vs vs-disc" aria-hidden="true">{t("vs")}</span>
          {c.invited ? <PairBlock pair={{ id: 0, name: null, players: [c.invited, c.invited], avgRank: c.invited.rank }} rank={rank} /> : <span />}
        </div>
        {c.note && <p className="note">“{c.note}”</p>}
        {sentByMe ? (
          <>
            <p className="muted">{t("singles_waiting_short", { name: other })}</p>
            <div className="actions">
              <button type="button" className="button button-quiet" disabled={action.isPending} onClick={() => run({ action: "cancel", id: c.id })}>{t("singles_take_back")}</button>
            </div>
          </>
        ) : (
          <>
            <p><strong>{t("singles_incoming", { name: other })}</strong></p>
            <p className="muted small">{t("singles_incoming_body")}</p>
            {c.offer && (c.offer.giantKiller || c.offer.newRival) && (
              <p className="chips">
                {c.offer.giantKiller && <span className="tag tag-bonus"><Icon name="bolt" size={14} />{t("chip_gk")}</span>}
                {c.offer.newRival && <span className="tag tag-bonus"><Icon name="sparkles" size={14} />{t("chip_nr")}</span>}
              </p>
            )}
            {c.blocker && <p className="muted small">{blockerText(c.blocker, t)}</p>}
            <div className="actions">
              <button type="button" className="button button-accent" disabled={action.isPending || !!c.blocker} onClick={() => run({ action: "accept", id: c.id })}>{t("accept")}</button>
              <button type="button" className="button button-quiet" disabled={action.isPending} onClick={() => run({ action: "decline", id: c.id })}>{t("decline")}</button>
            </div>
          </>
        )}
        <ChallengeMore c={c} meId={meId} onAsk={onAsk} />
      </article>
    );
  }
  return (
    <article className="card stack challenge matchup" data-you={c.mySide === "accepting" ? "right" : "left"} id={`challenge-${c.id}`} aria-label={c.accepting ? `${pairTitle(c.posting)} ${t("vs")} ${pairTitle(c.accepting)}` : pairTitle(c.posting)}>
      {singles && <p className="chips"><FormatTag c={c} t={t} /></p>}
      <div className="versus">
        <PairBlock pair={c.posting} rank={rank} />
        <span className="vs vs-disc" aria-hidden="true">{t("vs")}</span>
        {c.accepting && <PairBlock pair={c.accepting} rank={rank} />}
      </div>
      {c.status === "accepted" && (
        <>
          <p>{t("st_accepted")}</p>
          <div className="actions">
            <button type="button" className="button button-primary" disabled={action.isPending} onClick={() => run({ action: "checkin_now", id: c.id })}>{t("were_here")}</button>
            <button type="button" className="button button-quiet" disabled={action.isPending} onClick={() => run({ action: "call_off", id: c.id })}>{t("call_off")}</button>
          </div>
        </>
      )}
      {c.status === "live" && (
        <>
          <p className="icon-line"><span className="live-badge"><span className="live-dot" aria-hidden="true" />{t("live")}</span> {t("st_live")}</p>
          <div className="actions">
            <button type="button" className="button button-primary" onClick={() => onScore(c)}>{t("score_title")}</button>
            {visionOn && !singles && <RecordStats id={c.id} t={t} />}
            <button type="button" className="button button-quiet" disabled={action.isPending} onClick={() => run({ action: "call_off", id: c.id })}>{t("call_off")}</button>
          </div>
        </>
      )}
      {c.status === "awaiting" && c.enteredByMySide && (
        <p className="muted">{t("st_awaiting_mine", { names, score: scoreText(c, t) })} <InfoTip label={info}>{t("auto_confirm")}</InfoTip></p>
      )}
      {c.status === "awaiting" && !c.enteredByMySide && (
        <>
          <p>{t("st_awaiting_theirs", { names, score: scoreText(c, t) })}</p>
          {!disputing ? (
            <div className="actions">
              <button type="button" className="button button-primary" disabled={action.isPending} onClick={() => run({ action: "confirm", id: c.id })}>{t("confirm")}</button>
              <button type="button" className="button button-quiet" onClick={() => setDisputing(true)}>{t("wrong")}</button>
            </div>
          ) : (
            <form className="stack" onSubmit={(e) => { e.preventDefault(); run({ action: "dispute", id: c.id, note: note.trim() }); }}>
              <label className="field">
                <span>{t("dispute_ph")}</span>
                <input value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} />
              </label>
              <div className="actions">
                <button type="submit" className="button button-danger" disabled={action.isPending}>{t("dispute_send")}</button>
                <button type="button" className="button button-quiet" onClick={() => setDisputing(false)}>{t("cancel")}</button>
              </div>
            </form>
          )}
        </>
      )}
      {c.status === "disputed" && <p className="muted">{t("st_disputed")}</p>}
      <ChallengeMore c={c} meId={meId} onAsk={onAsk} />
    </article>
  );
}

export function Mine({ state, ...props }: { state: ArenaState; onScore: (c: Challenge) => void } & Props) {
  // Your pair's open doubles challenge is on your pair's card; a singles one waiting for an answer is here, the ones sent to you first.
  const list = state.mine
    .filter((c) => c.status !== "open" || isSingles(c))
    .sort((a, b) => Number(isSingles(b) && b.status === "open" && b.mySide === "accepting") - Number(isSingles(a) && a.status === "open" && a.mySide === "accepting"));
  if (!list.length) return null;
  return (
    <section className="stack" aria-labelledby="mine-title">
      <h2 id="mine-title" className="stage-title">{props.t("mine")}</h2>
      {list.map((c) => <MyChallenge key={c.id} c={c} meId={state.me?.id ?? null} {...props} />)}
    </section>
  );
}

export function Live({ state, t, rank, onAsk }: { state: ArenaState } & Omit<Props, "onError">) {
  const config = useCurrentClub().config;
  const visionOn = !!config?.modules.includes("vision");
  // "<the club's tracker> · LIVE" (the shared dictionary's line names one club's tracker).
  const trackingLive = [config?.terms.visionName, t("live")].filter(Boolean).join(" · ");
  if (!state.live.length) return null;
  const now = Date.parse(state.now);
  return (
    <section className="stack" aria-labelledby="live-title">
      <h2 id="live-title" className="stage-title">
        {t("live_now")}
        <span className="title-meta">{state.live.length}</span>
      </h2>
      {state.live.map((c, i) => (
        <article key={c.id} className="card stack challenge live-card enter" style={{ "--i": i } as CSSProperties} aria-label={`${pairTitle(c.posting)} ${t("vs")} ${c.accepting ? pairTitle(c.accepting) : ""}`}>
          {/* The rally: a ball flies once along the arc between the two pairs. */}
          <svg className="live-arc" viewBox="0 0 360 80" aria-hidden="true" focusable="false">
            <path className="live-arc-path" d="M30 66 Q 180 -14 330 66" />
            <circle className="live-ball" r="5" />
          </svg>
          <div className="versus">
            <PairBlock pair={c.posting} rank={rank} />
            <span className="live-centre">
              <span className="live-badge"><span className="live-dot" aria-hidden="true" />{t("live")}</span>
              {c.checkedInAt && <span className="muted small">{t("minutes", { n: Math.max(0, Math.round((now - Date.parse(c.checkedInAt)) / 60_000)) })}</span>}
            </span>
            {c.accepting && <PairBlock pair={c.accepting} rank={rank} />}
          </div>
          {isSingles(c) && <p className="chips"><FormatTag c={c} t={t} /></p>}
          {c.tracking ? (
            <p className="muted small icon-line"><span className="live-dot" aria-hidden="true" /> {trackingLive} · {t("wv_live_stats", { rallies: c.tracking.rallies, hits: c.tracking.hits })}</p>
          ) : (
            visionOn && !isSingles(c) && <RecordStats id={c.id} t={t} hint />
          )}
          <ChallengeMore c={c} meId={state.me?.id ?? null} onAsk={onAsk} />
        </article>
      ))}
    </section>
  );
}

/** An open challenge anyone's pair can take. */
function FightCard({ c, i, count, me, now, t, rank, onError, onAsk }: { c: Challenge; i: number; count: number; me: MeView | null; now: number } & Props) {
  const action = useArenaAction();
  const partner = me?.pair?.players.find((p) => p.id !== me.id);
  const leftMs = Date.parse(c.availableUntil) - now;
  const open = openFor(leftMs);
  const left = open.unit === "today" ? t("open_today") : open.unit === "hours" ? t("open_hours", { n: open.n }) : t("open_days", { n: open.n });
  const chips = [
    c.offer?.crown && ([t("chip_crown"), "crown"] as const),
    c.offer?.giantKiller && ([t("chip_gk"), "bolt"] as const),
    c.offer?.newRival && ([t("chip_nr"), "sparkles"] as const),
  ].filter(Boolean) as (readonly [string, "crown" | "bolt" | "sparkles"])[];
  const ribbon = c.crownMatch ? t("crown_ribbon") : i === 0 && count > 2 ? t("hot_ribbon") : null;
  return (
    <article className={`card stack challenge fight enter${c.crownMatch ? " fight-crown" : ""}`} style={{ "--i": i } as CSSProperties} id={`challenge-${c.id}`} aria-label={pairTitle(c.posting)}>
      {ribbon && <span className="ribbon">{ribbon}</span>}
      <div className="versus">
        <PairBlock pair={c.posting} rank={rank} />
        <span className="vs vs-disc" aria-hidden="true">{t("vs")}</span>
        <div className="pair-block slot">
          <span className="slot-mark" aria-hidden="true">?</span>
          <span className="slot-who">{partner ? t("slot_you", { name: partner.name }) : t("slot_anyone")}</span>
          {c.h2h && <span className="muted small">{c.h2h.won + c.h2h.lost === 0 ? t("h2h_never") : t("h2h", { w: c.h2h.won, l: c.h2h.lost })}</span>}
        </div>
      </div>
      {c.note && <p className="note">“{c.note}”</p>}
      <p className="chips">
        {chips.length ? (
          chips.map(([x, icon]) => <span key={x} className="tag tag-bonus"><Icon name={icon} size={14} />{x}</span>)
        ) : (
          <span className="tag tag-bonus">{t("chip_even")}</span>
        )}
        <span className="tag tag-quiet icon-line"><Icon name="calendar" size={14} />{left}</span>
      </p>
      {c.blocker ? (
        <p className="muted small">{t(`block_${c.blocker}` as Parameters<ArenaT>[0])}</p>
      ) : (
        <div className="fight-foot">
          <button type="button" className="button button-accent" disabled={action.isPending} onClick={() => action.mutate({ action: "accept", id: c.id }, { onError: (e) => onError(errorCode(e)) })}>
            {t("accept_btn")}
          </button>
        </div>
      )}
      <ChallengeMore c={c} meId={me?.id ?? null} onAsk={onAsk} />
    </article>
  );
}

export function Open({ state, ...props }: { state: ArenaState } & Props) {
  const now = Date.parse(state.now);
  return (
    <section className="stack" aria-labelledby="open-title">
      <h2 id="open-title" className="stage-title" tabIndex={-1}>{props.t("open_title")}</h2>
      {state.open.length ? (
        state.open.map((c, i) => <FightCard key={c.id} c={c} i={i} count={state.open.length} me={state.me} now={now} {...props} />)
      ) : (
        <p className="card muted empty-court">{props.t("open_empty")}</p>
      )}
    </section>
  );
}

export function Side({ state, t, rank, lang, onAsk }: { state: ArenaState; lang: string } & Omit<Props, "onError">) {
  const meId = state.me?.id ?? null;
  const now = Date.parse(state.now);
  const when = (iso: string) => new Date(iso).toLocaleString(localeOf(lang, ""), { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
  const [statsFor, setStatsFor] = useState<number | null>(null);
  const info = useT(useCurrentClub().config)("info_label");
  // "All" or "Mine" in the feed, kept on this device; "Mine" needs you signed in.
  const [view, setView] = useState<FeedView>(() => readFeedView(storage));
  const mineOnly = view === "mine" && meId !== null;
  const items = feedFor(state, mineOnly ? "mine" : "all", meId);
  const pick = (v: FeedView) => { setView(v); saveFeedView(storage, v); };
  const toOpen = () => {
    const title = document.getElementById("open-title");
    title?.scrollIntoView({ block: "start", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    title?.focus({ preventScroll: true });
  };
  return (
    <div className="stack">
      {statsFor !== null && <MatchStats id={statsFor} t={t} onClose={() => setStatsFor(null)} />}
      <section className={`card stack crown${state.crown ? " crown-held" : ""}`} aria-labelledby="crown-title">
        <Rays />
        <h2 id="crown-title" className="icon-title crown-title"><Icon name="crown" size={18} />{t("crown")}</h2>
        {state.crown ? (
          <>
            <Duo players={state.crown.pair.players} side="crown" size="lg" />
            <p className="crown-names">{pairTitle(state.crown.pair)}</p>
            <PairBlock pair={state.crown.pair} rank={rank} />
            <p className="muted small">{t("crown_held", { d: Math.max(0, Math.floor((now - Date.parse(state.crown.since)) / (24 * HOUR))), n: state.crown.defences })}</p>
            <p><Sticker>{t("crown_bounty")}</Sticker></p>
            <PairMore pairs={[state.crown.pair]} meId={meId} onAsk={onAsk} />
          </>
        ) : (
          <>
            <strong>{t("crown_vacant")}<InfoTip label={info}>{t("crown_vacant_body")}</InfoTip></strong>
          </>
        )}
        {state.packLeader && (
          <p className="small"><strong>{t("pack_leader")}</strong> · {t("pack_leader_body", { name: state.packLeader.player.name, n: state.packLeader.games })}</p>
        )}
        {state.champion && (
          <p className="small">
            <strong>{t("champion", { key: state.champion.key.replace(/^(\d{4})-(Q\d)$/, "$2 $1") })}</strong> · {t("champion_body", { name: state.champion.player.name, wp: state.champion.wp })}
          </p>
        )}
      </section>
      <section className="card stack feed-card" aria-labelledby="feed-title">
        <h2 id="feed-title">{t("feed")}</h2>
        {meId !== null && (
          <div className="segmented" role="group" aria-label={t("feed_filter")}>
            {(["all", "mine"] as const).map((v) => (
              <button key={v} type="button" aria-pressed={mineOnly === (v === "mine")} onClick={() => pick(v)}>{t(v === "all" ? "feed_all" : "feed_mine")}</button>
            ))}
          </div>
        )}
        {items.length ? (
          <ul className="rows feed">
            {items.map((f, i) => (
              <li key={f.kind === "result" ? `r${f.id}` : `u${i}`} className={`row feed-row${f.kind === "rankup" ? " feed-rankup" : ""}`}>
                {f.kind === "result" ? <Duo players={faces(f.winners.players)} size="sm" /> : <RankIcon index={f.rank} px={46} className="feed-rank-art" />}
                <span className="row-text">
                  {f.kind === "result" ? (
                    <span>
                      <strong>{pairTitle(f.winners)}</strong> {t("beat")} {pairTitle(f.losers)}{" "}
                      {f.retired ? t("retired_note") : f.scoreW != null && `${f.scoreW}–${f.scoreL}`}
                      {f.format === "singles" && <> · {t("singles_tag")}</>}
                    </span>
                  ) : (
                    <span><strong>{f.player.name}</strong> {t("reached")} {rank(f.rank)}</span>
                  )}
                  <span className="muted small">
                    {when(f.at)}
                    {mineOnly && wonBy(f, meId) !== null && <span className={`tag ${wonBy(f, meId) ? "tag-bonus" : "tag-quiet"} feed-sticker`}>{t(wonBy(f, meId) ? "feed_won" : "feed_lost")}</span>}
                    {f.kind === "result" && f.stickers.map((s, k) => <Sticker key={s} tone={k % 2 ? "them" : "flood"} className="feed-sticker">{t(`st_${s}` as Parameters<ArenaT>[0])}</Sticker>)}
                  </span>
                  {f.kind === "result" && f.hasStats && (
                    <span>
                      <button type="button" className="button button-small" aria-haspopup="dialog" onClick={() => setStatsFor(f.id)}><Icon name="podium" size={16} />{noEmoji(t("stats_btn"))}</button>
                    </span>
                  )}
                </span>
                {/* A pair's name is someone's words: report it (or block its players) from here. Unnamed pairs are just their players' names. */}
                {f.kind === "result" && (f.winners.name || f.losers.name) && <PairMore pairs={[f.winners, f.losers].filter((p) => p.name)} meId={meId} onAsk={onAsk} />}
              </li>
            ))}
          </ul>
        ) : mineOnly ? (
          <div className="stack-tight" role="status">
            <p className="muted">{t("feed_mine_empty")}</p>
            <div><button type="button" className="button" onClick={toOpen}>{t("feed_mine_open")}</button></div>
          </div>
        ) : (
          <p className="muted">{t("feed_empty")}</p>
        )}
        {state.hot && <p className="on-fire icon-line"><Icon name="flame" size={20} />{t("on_fire", { name: state.hot.player.name, n: state.hot.streak })}</p>}
      </section>
    </div>
  );
}

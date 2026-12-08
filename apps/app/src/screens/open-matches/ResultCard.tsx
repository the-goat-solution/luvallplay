// The score of a game that has started (build sheet item 1.5, module `polls`):
// set-by-set entry with big number steppers, each game marked live as possible
// or not (the same rules the server asks again on save), and, once a score is
// in, its status with Confirm / Dispute for the other side, Withdraw for whoever
// entered it, and Validate / Void for a club admin. Lazy: loaded by the open
// match page only when the game has started, never with the first screen.
import { useState } from "react";
import type { RuleSet } from "@luvallplay/core/match-results";
import { Dialog } from "../../components/Dialog.tsx";
import { useResultActions, useResultState, useResultT, type MatchResult, type ResultState, type ResultT } from "./result-data.ts";
import { blankRows, boxValue, canAddGame, liveCheck, matchProblemKey, problemKey, resultErrorKey, statusKey, type Row } from "./result-logic.ts";

type Entry = NonNullable<ResultState["entry"]>;

export default function ResultCard({ matchId }: { matchId: number }) {
  const t = useResultT();
  const state = useResultState(matchId);
  const actions = useResultActions(matchId);
  const data = state.data;
  if (!data) return null;
  if (data.result) return <ResultView r={data.result} t={t} actions={actions} />;
  if (data.entry) return <ScoreEntry entry={data.entry} t={t} actions={actions} />;
  // Not a player, or no rules for the sport yet: nothing to enter, and no card.
  return null;
}

type Actions = ReturnType<typeof useResultActions>;

function Stepper({ label, value, onChange, bad, id }: { label: string; value: string; onChange: (v: string) => void; bad: boolean; id: string }) {
  const n = boxValue(value);
  const step = (d: number) => onChange(String(Math.max(0, Math.min(99, (n !== null && Number.isFinite(n) ? n : 0) + d))));
  return (
    <div className="stepper result-stepper">
      <div className="stepper-row">
        <button type="button" className="button" aria-label={`${label}: −1`} onClick={() => step(-1)}>−</button>
        <input id={id} aria-label={label} aria-invalid={bad} inputMode="numeric" value={value} onChange={(e) => onChange(e.target.value.replace(/\D/g, "").slice(0, 3))} />
        <button type="button" className="button" aria-label={`${label}: +1`} onClick={() => step(1)}>+</button>
      </div>
    </div>
  );
}

function capPart(set: RuleSet, t: ResultT): string {
  return set.cap === null ? "" : t("rules_cap", { cap: set.cap });
}

function ScoreEntry({ entry, t, actions }: { entry: Entry; t: ResultT; actions: Actions }) {
  const [rules, setRules] = useState<RuleSet>({ sport: entry.sport, ...entry.defaults });
  const [rows, setRows] = useState<Row[]>(blankRows);
  const [partner, setPartner] = useState<string>("");
  const live = liveCheck(rules, rows);
  const doubles = entry.discipline === "doubles";
  const ready = live.send !== null && (!doubles || partner !== "");
  const set = (i: number, side: 0 | 1, v: string) => setRows((rs) => rs.map((r, j) => (j === i ? (side === 0 ? [v, r[1]] : [r[0], v]) : r)));
  const pickTarget = (target: number) => {
    const c = entry.choices.targets.find((x) => x.target === target);
    if (c) setRules((r) => ({ ...r, target: c.target, winBy: c.winBy, cap: c.cap }));
  };
  const submit = () => {
    if (!live.send) return;
    const isDefault = rules.target === entry.defaults.target && rules.bestOf === entry.defaults.bestOf;
    actions.enter.mutate({ games: live.send, partnerId: doubles ? Number(partner) : null, target: isDefault ? null : rules.target, bestOf: isDefault ? null : rules.bestOf });
  };
  return (
    <section className="card stack result-entry" aria-labelledby="result-entry-title" data-result="entry">
      <h2 id="result-entry-title">{t("enter_title")}</h2>
      <p className="muted small">{t("enter_hint")}</p>
      <p className="small">{t("rules_line", { target: rules.target, winBy: rules.winBy, capPart: capPart(rules, t), bestOf: rules.bestOf })}</p>

      {(entry.choices.targets.length > 1 || entry.choices.bestOf.length > 1) && (
        <div className="result-pickers">
          {entry.choices.targets.length > 1 && (
            <label className="field">
              <span>{t("pick_target")}</span>
              <select value={rules.target} onChange={(e) => pickTarget(Number(e.target.value))}>
                {entry.choices.targets.map((c) => <option key={c.target} value={c.target}>{t("target_n", { n: c.target })}</option>)}
              </select>
            </label>
          )}
          {entry.choices.bestOf.length > 1 && (
            <label className="field">
              <span>{t("pick_best_of")}</span>
              <select value={rules.bestOf} onChange={(e) => { const n = Number(e.target.value); setRules((r) => ({ ...r, bestOf: n })); setRows((rs) => rs.slice(0, n)); }}>
                {entry.choices.bestOf.map((n) => <option key={n} value={n}>{t("best_of_n", { n })}</option>)}
              </select>
            </label>
          )}
        </div>
      )}

      {doubles && (
        <label className="field">
          <span>{t("pick_partner")}</span>
          <select value={partner} onChange={(e) => setPartner(e.target.value)}>
            <option value="">{t("pick_partner_none")}</option>
            {entry.players.map((p) => <option key={p.id} value={p.id}>{p.name ?? "…"}</option>)}
          </select>
        </label>
      )}

      <ol className="result-games">
        {rows.map((row, i) => {
          const s = live.rows[i];
          return (
            <li key={i} className={`result-game result-${s.state}`} data-game={i + 1}>
              <div className="result-game-head">
                <strong>{t("game_n", { n: i + 1 })}</strong>
                {rows.length > 1 && i === rows.length - 1 && (
                  <button type="button" className="button button-quiet button-small" onClick={() => setRows((rs) => rs.slice(0, -1))}>{t("remove_game", { n: i + 1 })}</button>
                )}
              </div>
              <div className="result-pair">
                <Stepper id={`rg-${i}-a`} label={t("your_points", { n: i + 1 })} value={row[0]} onChange={(v) => set(i, 0, v)} bad={s.state === "bad"} />
                <Stepper id={`rg-${i}-b`} label={t("their_points", { n: i + 1 })} value={row[1]} onChange={(v) => set(i, 1, v)} bad={s.state === "bad"} />
              </div>
              <p className={`result-live ${s.state === "bad" ? "score-bad" : s.state === "ok" ? "score-ok" : "muted"}`} role="status">
                {s.state === "bad" ? t(problemKey(s.problem), { game: i + 1, a: row[0], b: row[1], target: rules.target, winBy: rules.winBy, cap: rules.cap ?? "" }) : s.state === "ok" ? t("game_ok") : t("game_empty")}
              </p>
            </li>
          );
        })}
      </ol>

      {live.match && live.rows.every((r) => r.state === "ok") && (
        <p className="score-bad" role="status">{t(matchProblemKey(live.match.problem), { game: (live.match.game ?? 0) + 1 })}</p>
      )}
      {live.won && <p className="score-ok" role="status">{live.won.you > live.won.them ? t("match_won", { a: live.won.you, b: live.won.them }) : t("match_lost", { a: live.won.you, b: live.won.them })}</p>}

      {canAddGame(rules, rows) && !live.won && (
        <div><button type="button" className="button" onClick={() => setRows((rs) => [...rs, ["", ""]])}>{t("add_game")}</button></div>
      )}

      <p className="muted small">{entry.confirmationRequired ? t("needs_confirm") : t("counts_now")}</p>
      {actions.enter.error && <p className="notice notice-error" role="alert">{t(resultErrorKey(actions.enter.error))}</p>}
      <div className="actions">
        <button type="button" className="button button-primary" disabled={!ready || actions.enter.isPending} onClick={submit}>{actions.enter.isPending ? t("saving") : t("save")}</button>
      </div>
    </section>
  );
}

function names(side: MatchResult["sideA"], you: string): string {
  return side.map((p) => (p.you ? you : p.name ?? "…")).join(" / ");
}

function ResultView({ r, t, actions }: { r: MatchResult; t: ResultT; actions: Actions }) {
  const [asking, setAsking] = useState(false);
  const [note, setNote] = useState("");
  // The scores are stored with the entering side first; show them with the viewer's side first.
  const mineIsA = r.yourSide !== "b";
  const you = t("you");
  const left = mineIsA ? r.sideA : r.sideB;
  const right = mineIsA ? r.sideB : r.sideA;
  const failure = actions.confirm.error ?? actions.dispute.error ?? actions.withdraw.error ?? actions.resolve.error;
  const busy = actions.confirm.isPending || actions.dispute.isPending || actions.withdraw.isPending || actions.resolve.isPending;
  const wonByLeft = (r.winner === "a") === mineIsA;
  return (
    <section className="card stack result-card" aria-labelledby="result-title" data-result={r.status}>
      <h2 id="result-title">{t("title")}</h2>
      <p className="result-names"><strong>{names(left, you)}</strong> <span className="muted">{t("versus")}</span> <strong>{names(right, you)}</strong></p>
      <p className="result-games-line" aria-label={r.games.map(([a, b]) => (mineIsA ? `${a}-${b}` : `${b}-${a}`)).join(", ")}>
        {r.games.map(([a, b], i) => <span key={i} className="result-score">{mineIsA ? a : b}–{mineIsA ? b : a}</span>)}
      </p>
      <p className="small">{r.yourSide ? (wonByLeft ? t("winner_you") : t("winner_them")) : null}</p>
      <p><span className={`tag result-status result-status-${r.status}`}>{t(statusKey(r.status))}</span></p>
      {r.status === "validated" && r.validatedBy && <p className="muted small">{t(`validated_${r.validatedBy}`)}</p>}
      {r.status === "disputed" && <p className="notice" role="status">{t("disputed_body")}</p>}
      {r.status === "disputed" && r.disputeNote && <p className="muted small">{t("dispute_note_label")}: {r.disputeNote}</p>}
      {r.canConfirm && <p>{t("ask_confirm")}</p>}
      {failure && <p className="notice notice-error" role="alert">{t(resultErrorKey(failure))}</p>}
      <div className="actions">
        {r.canConfirm && <button type="button" className="button button-primary" disabled={busy} onClick={() => actions.confirm.mutate(r.id)}>{actions.confirm.isPending ? t("working") : t("confirm")}</button>}
        {r.canDispute && <button type="button" className="button" disabled={busy} onClick={() => setAsking(true)}>{t("dispute")}</button>}
        {r.canWithdraw && <button type="button" className="button button-quiet" disabled={busy} onClick={() => actions.withdraw.mutate(r.id)}>{t("withdraw")}</button>}
        {r.canResolve && <button type="button" className="button button-primary" disabled={busy} onClick={() => actions.resolve.mutate({ id: r.id, outcome: "validate" })}>{t("validate")}</button>}
        {r.canResolve && <button type="button" className="button button-danger" disabled={busy} onClick={() => actions.resolve.mutate({ id: r.id, outcome: "void" })}>{t("void_it")}</button>}
      </div>
      {asking && (
        <Dialog label={t("dispute_title")} onClose={() => setAsking(false)}>
          <h2>{t("dispute_title")}</h2>
          <p>{t("dispute_body")}</p>
          <label className="field open-match-dialog">
            <span>{t("dispute_note")}</span>
            <textarea maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} />
          </label>
          <div className="actions">
            <button type="button" className="button button-primary" disabled={actions.dispute.isPending} onClick={() => actions.dispute.mutate({ id: r.id, note }, { onSettled: () => setAsking(false) })}>
              {actions.dispute.isPending ? t("working") : t("dispute_send")}
            </button>
            <button type="button" className="button" onClick={() => setAsking(false)}>{t("keep")}</button>
          </div>
        </Dialog>
      )}
    </section>
  );
}

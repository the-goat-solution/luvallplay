import { notFound } from "next/navigation";
import { ROTATION_LIMITS, plansEachRound, scheduleStats, type ScheduleRound } from "@luvallplay/core/rotation";
import { rt, type RotationKey } from "@luvallplay/i18n/rotation";
import { Badge, ConfirmButton, EmptyState, FormPanel, PageHeader, Section, kit } from "@/components/admin/kit";
import adminStyles from "@/components/admin/admin.module.css";
import { AdminLink } from "@/components/admin/AdminLink";
import { SubmitButton } from "@/components/admin/SubmitButton";
import { db, currentAdmin } from "@/lib/admin-access";
import { adminLang } from "@/lib/admin-lang";
import { clubClock } from "@/lib/club";
import { getClubToday } from "@/lib/dates";
import { tenantSlugSetting } from "@/lib/tenant-settings";
import { getForAdmin, listMembers, type EventView, type MatchView, type PersonView, type RoundView } from "@/lib/rotation/store";
import { cancelNight, finishNight, saveScore, startNextRound } from "../actions";
import { STATUS_TONE } from "../tone";
import { PlanForm } from "../PlanForm";
import styles from "../rotation.module.css";

// Admin → Play → Rotating partners → one night: the plan while it is a draft,
// then the round being played with a score box for each match, the standings,
// and the buttons that start the next round (players are told their court and
// partner) and finish the night (players are told where they came out). Scores
// can be corrected until the night is finished; the table follows. A Mexicano
// or King of the Court night shows only round 1 while it is a draft: each later
// round is made from the scores when the admin starts it (the table; or who won
// and lost on which court), and "Add a round" keeps it going. King of the Court
// has a help paragraph here and a Court column in its table. Club owners
// and admins only. Results never change ratings.

export const dynamic = "force-dynamic";

type T = (key: RotationKey, vars?: Record<string, string | number>) => string;

/** The roster for a draft's preview, as the schedule's own shape (for its stats). */
const planOf = (view: EventView): ScheduleRound<number>[] =>
  view.rounds.map((r) => ({
    round: r.round,
    byes: r.byes.map((p) => p.id),
    matches: r.matches.map((m) => ({ court: m.court, a: [m.a[0].id, m.a[1].id], b: [m.b[0].id, m.b[1].id] })),
  }));

export default async function RotationNightPage({ params }: { params: Promise<{ id: string }> }) {
  const { id: raw } = await params;
  const id = /^[1-9][0-9]{0,9}$/.test(raw) ? Number(raw) : null;
  const lang = await adminLang();
  const ctx = await currentAdmin();
  if (id === null || !ctx) notFound();
  const row = (await db.query(`SELECT id FROM tenants WHERE slug = $1`, [tenantSlugSetting()])).rows[0];
  const clubId = Number(row?.id);
  const view = Number.isSafeInteger(clubId) ? await getForAdmin(db, clubId, id, ctx.player.id) : null;
  if (!view) notFound();
  const t: T = (key, vars) => rt(lang, key, vars);
  const draft = view.status === "draft";
  const live = view.status === "live";
  const started = view.rounds.filter((r) => r.status !== "pending");
  const liveRound = view.rounds.find((r) => r.status === "live");
  const nextRound = view.rounds.find((r) => r.status === "pending");
  const names = (people: PersonView[]) => people.map((p) => p.name ?? t("placeholder_name")).join(" & ");
  const members = draft ? await listMembers(db, clubId) : [];

  const mexicano = view.format === "mexicano";
  const king = view.format === "king_of_court";
  // Mexicano and King of the Court make each round from the scores, when it starts.
  const eachRound = plansEachRound(view.format);
  const stats = draft && !eachRound ? scheduleStats(view.playerIds, view.courts, planOf(view)) : null;
  const startConfirm: RotationKey = king ? "a_start_confirm_king" : mexicano ? "a_start_confirm_mexicano" : "a_start_confirm";
  // Such a night's later rounds don't exist until they start: nothing to show for them yet.
  const planned = view.rounds.filter((r) => r.matches.length > 0);

  return (
    <div className={adminStyles.page}>
      <PageHeader
        title={view.title}
        subtitle={t("a_meta", { date: view.playedOn, players: view.players, courts: view.courts, points: view.pointsPerMatch })}
        actions={<AdminLink href="/admin/rotation">{t("a_back")}</AdminLink>}
      >
        <div className={styles.facts}>
          <Badge tone={STATUS_TONE[view.status]}>{t(`a_status_${view.status}`)}</Badge>
          <Badge tone="default">{t(`a_format_${view.format}`)}</Badge>
          <span className={kit.muted}>{view.roundsStarted} / {view.roundsPlanned}</span>
        </div>
      </PageHeader>

      {draft && (
        <Section title={t("a_plan_title")}>
          <p className={styles.hint}>{t(king ? "a_plan_lead_king" : mexicano ? "a_plan_lead_mexicano" : "a_plan_lead")}</p>
          {king && <p className={styles.hint}>{t("a_king_help")}</p>}
          {stats && (
            <p className={styles.hint}>
              {t("a_plan_stats", { partners: stats.partnerRepeats, opponents: stats.opponentRepeats, byes: stats.byesMin === stats.byesMax ? String(stats.byesMin) : `${stats.byesMin} - ${stats.byesMax}` })}
            </p>
          )}
          <div className={styles.actions}>
            <form action={startNextRound}>
              <input type="hidden" name="id" value={view.id} />
              <ConfirmButton tone="primary" confirm={t("a_start_confirm", { n: 1 })}>{t("a_start_first")}</ConfirmButton>
            </form>
            <form action={cancelNight}>
              <input type="hidden" name="id" value={view.id} />
              <ConfirmButton tone="danger" confirm={t("a_cancel_confirm")}>{t("a_cancel_night")}</ConfirmButton>
            </form>
          </div>
          <FormPanel summary={t("a_replan")} title={t("a_replan_title")}>
            <p className={styles.hint}>{t("a_replan_hint")}</p>
            <PlanForm
              lang={lang}
              members={members}
              today={getClubToday(new Date(), await clubClock()).dateKey}
              draft={{ id: view.id, format: view.format, title: view.title, playedOn: view.playedOn, courts: view.courts, pointsPerMatch: view.pointsPerMatch, rounds: view.roundsPlanned, playerIds: view.playerIds }}
            />
          </FormPanel>
          <Section title={t("a_show_planned")}>
            <div className={styles.rounds}>
              {planned.map((r) => (
                <RoundCard key={r.round} round={r} view={view} t={t} names={names} editable={false} />
              ))}
            </div>
          </Section>
        </Section>
      )}

      {live && (
        <Section title={t("a_rounds_section")}>
          {king && <p className={styles.hint}>{t("a_king_help")}</p>}
          {liveRound ? (
            <p className={styles.hint}>{t("a_round_open_hint")}</p>
          ) : (
            <div className={styles.actions}>
              {nextRound ? (
                <form action={startNextRound}>
                  <input type="hidden" name="id" value={view.id} />
                  <ConfirmButton tone="primary" confirm={t(startConfirm, { n: nextRound.round })}>{t("a_start_next", { n: nextRound.round })}</ConfirmButton>
                </form>
              ) : eachRound && view.roundsPlanned < ROTATION_LIMITS.maxRounds ? (
                <>
                  <p className={styles.hint}>{t("a_all_rounds_played_mexicano")}</p>
                  <form action={startNextRound}>
                    <input type="hidden" name="id" value={view.id} />
                    <input type="hidden" name="extend" value="1" />
                    <ConfirmButton tone="primary" confirm={t(startConfirm, { n: view.roundsPlanned + 1 })}>{t("a_add_round", { n: view.roundsPlanned + 1 })}</ConfirmButton>
                  </form>
                </>
              ) : (
                <p className={styles.hint}>{t("a_all_rounds_played")}</p>
              )}
              <form action={finishNight}>
                <input type="hidden" name="id" value={view.id} />
                <ConfirmButton tone={nextRound || eachRound ? "secondary" : "primary"} confirm={t("a_finish_confirm")}>{t("a_finish")}</ConfirmButton>
              </form>
            </div>
          )}
        </Section>
      )}

      {(live || view.status === "finished") && (
        <>
          <Section title={t("a_standings")}>
            <Standings view={view} t={t} />
          </Section>
          <Section title={t("a_rounds_section")}>
            <div className={styles.rounds}>
              {[...started].reverse().map((r) => (
                <RoundCard key={r.round} round={r} view={view} t={t} names={names} editable={live} />
              ))}
            </div>
          </Section>
        </>
      )}
    </div>
  );
}

function Standings({ view, t }: { view: EventView; t: T }) {
  if (view.standings.every((s) => s.played === 0)) return <EmptyState>{t("a_standings_empty")}</EmptyState>;
  const king = view.format === "king_of_court";
  return (
    <table className={styles.table}>
      <caption className={kit.srOnly}>{t("a_standings")}</caption>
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
        {view.standings.map((s) => (
          <tr key={s.person.id}>
            <td>{s.rank}</td>
            <td>{s.person.name ?? t("placeholder_name")}</td>
            {king && <td>{s.court ?? "-"}</td>}
            <td>{s.played}</td>
            <td>{s.wins}</td>
            <td>{s.pointsFor}</td>
            <td>{s.diff > 0 ? `+${s.diff}` : s.diff}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function RoundCard({ round, view, t, names, editable }: { round: RoundView; view: EventView; t: T; names: (p: PersonView[]) => string; editable: boolean }) {
  const isLive = round.status === "live";
  const body = (
    <>
      <ul className={styles.matches}>
        {round.matches.map((m) => (
          <li key={m.court} className={styles.match}>
            <MatchRow round={round.round} match={m} view={view} t={t} names={names} editable={editable && round.status !== "pending"} />
          </li>
        ))}
      </ul>
      {round.byes.length > 0 && <p className={styles.bye}>{t("a_byes", { names: names(round.byes) })}</p>}
    </>
  );
  const head = (
    <>
      {t("a_round_title", { n: round.round })}
      <Badge tone={isLive ? "good" : round.status === "done" ? "default" : "warn"}>{t(isLive ? "a_round_live" : round.status === "done" ? "a_round_done" : "a_round_pending")}</Badge>
    </>
  );
  // The round being played is open; a finished one folds away until someone needs to correct it.
  if (round.status === "done") {
    return (
      <details className={styles.round}>
        <summary className={styles.roundHead}>{head}</summary>
        {body}
      </details>
    );
  }
  return (
    <section className={`${styles.round} ${isLive ? styles.roundLive : ""}`} aria-label={t("a_round_title", { n: round.round })}>
      <h3 className={styles.roundHead}>{head}</h3>
      {body}
    </section>
  );
}

function MatchRow({ round, match, view, t, names, editable }: { round: number; match: MatchView; view: EventView; t: T; names: (p: PersonView[]) => string; editable: boolean }) {
  const a = names(match.a);
  const b = names(match.b);
  const scored = match.scoreA !== null && match.scoreB !== null;
  return (
    <>
      <span className={styles.court}>{t(view.format === "king_of_court" && match.court === 1 ? "court_king" : "a_court", { n: match.court })}</span>
      <div className={styles.sides}>
        <span className={styles.names}>{a}</span>
        <span className={styles.vs}>{t("vs")}</span>
        <span className={styles.names}>{b}</span>
      </div>
      {editable ? (
        <form action={saveScore} className={styles.scoreForm}>
          <input type="hidden" name="id" value={view.id} />
          <input type="hidden" name="round" value={round} />
          <input type="hidden" name="court" value={match.court} />
          <div className={styles.scoreRow}>
            <input className={`${kit.input} ${styles.score}`} name="scoreA" type="number" inputMode="numeric" min={0} max={view.pointsPerMatch} required defaultValue={match.scoreA ?? undefined} aria-label={t("a_score_for", { names: a })} />
            <input className={`${kit.input} ${styles.score}`} name="scoreB" type="number" inputMode="numeric" min={0} max={view.pointsPerMatch} required defaultValue={match.scoreB ?? undefined} aria-label={t("a_score_for", { names: b })} />
            <SubmitButton>{scored ? t("a_correct_score") : t("a_save_score")}</SubmitButton>
          </div>
          <p className={styles.hint}>{t("a_score_hint", { n: view.pointsPerMatch })}</p>
        </form>
      ) : (
        <span className={styles.scored}>
          {scored ? t("a_scored", { a: match.scoreA!, b: match.scoreB! }) : t("not_scored")}
        </span>
      )}
    </>
  );
}

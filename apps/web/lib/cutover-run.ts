// The daily cutover job's work (app/api/cron/app-cutover runs it each
// morning): gather what the rules need, decide (lib/cutover-engine.ts), and
// act on it: move the stage, email members, tell the platform admins, write
// the admin audit log. lib/setup-check.ts shows the same inputs and decision
// without acting.
//
// Takes its database and its senders as arguments, so tests run it against a
// real Postgres with stand-in senders (tests/cutover-run.test.ts).
import { cutoverStage, playerAppUrl, stageOverride } from "./app-cutover.ts";
import {
  decideCutover,
  readCutoverEnv,
  addDays,
  type CutoverDecision,
  type CutoverEmailKind,
  type CutoverState,
  type DateKey,
} from "./cutover-engine.ts";
import { readCutoverState, releaseCutoverLease, saveCutoverState, takeCutoverLease, forgetStoredCutoverStage, type Db } from "./cutover-state.ts";
import { ACTIVE_DAYS, IN_APP, clubIdSql, cutoverUsage, dayIn } from "./surface-seen.ts";
import type { ClubConfig } from "./club-config.ts";
import { DOW_TO_WEEKDAY } from "./constants.ts";
import { storeLinks } from "./store-links.ts";

export type CutoverRecipient = { id: number; email: string; firstName: string; lang: "en" | "vi" };

export type CutoverDeps = {
  db: Db;
  clubSlug: string;
  now: Date;
  env: Record<string, string | undefined>;
  timeZone: string;
  /** The club's play weekdays (0 = Sunday): Wednesday and Friday for Three Wolves. Sessions in the calendar count too. */
  playWeekdays: readonly number[];
  /** Both store links are real store addresses (lib/store-links.ts). */
  storeLinks: boolean;
  /** Member emails one run sends at most (Resend's free plan allows 100 a day, rosters and reminders included). */
  batch: number;
};

/** Member emails per run unless CUTOVER_EMAIL_BATCH says otherwise: Resend's free plan allows 100 a day, rosters and reminders included. */
export const DEFAULT_EMAIL_BATCH = 40;

/** This deployment's club as the cutover sees it: its database, time zone, play weekdays, store links and email batch. */
export function clubCutoverDeps(input: { db: Db; clubSlug: string; config: ClubConfig; now?: Date; env?: Record<string, string | undefined> }): CutoverDeps {
  const env = input.env ?? process.env;
  const links = storeLinks();
  const batch = Number(env.CUTOVER_EMAIL_BATCH);
  return {
    db: input.db,
    clubSlug: input.clubSlug,
    now: input.now ?? new Date(),
    env,
    timeZone: input.config.timezone,
    playWeekdays: input.config.memberships.days.map((d) => DOW_TO_WEEKDAY.indexOf(d)).filter((d) => d >= 0),
    storeLinks: Boolean(links.appStore && links.playStore),
    batch: Number.isInteger(batch) && batch >= 0 && batch <= 500 && env.CUTOVER_EMAIL_BATCH?.trim() ? batch : DEFAULT_EMAIL_BATCH,
  };
}

export type RunDeps = CutoverDeps & {
  /**
   * Sends one member's email; throws when it wasn't sent. `idempotencyKey` is
   * the same for every try of the same email to the same member, so the email
   * service never delivers it twice (a retry after a lost answer).
   */
  sendMember: (to: CutoverRecipient, kind: CutoverEmailKind, pagesMoveDate: DateKey | null, opts: { idempotencyKey: string }) => Promise<void>;
  /** Tells the platform admins (never throws for the run's sake: failures are logged). */
  notifyAdmins: (subject: string, lines: string[]) => Promise<void>;
  log?: (line: string) => void;
  /** Waits between two member emails (SEND_GAP_MS); tests pass one that doesn't. */
  pause?: (ms: number) => Promise<void>;
};

/** The gap between two member emails: Resend allows a few requests a second. */
export const SEND_GAP_MS = 250;

// ── Members to email ─────────────────────────────────────────────────────────

export const CUTOVER_EMAIL_EVENT = "cutover_email";
/** A try that failed, one row each (player_events, the same detail). */
export const CUTOVER_EMAIL_FAILED_EVENT = "cutover_email_failed";
/** After this many failed tries a member isn't tried again: one bad address never holds stage 2 back. */
export const MAX_EMAIL_ATTEMPTS = 3;

/**
 * The email service's key for one email to one member: the same on every try.
 * Resend keeps a key 24 hours and a failed try is retried the next morning, so
 * the key mostly guards a retry within a run. The window it leaves: Resend
 * accepted an email but its answer was lost, the run recorded a failure, and
 * the next morning's retry comes after the key expired: that member gets the
 * email twice. A lost answer is rare and a duplicate of these emails is
 * harmless, so the window is accepted (Ruling R24).
 */
export const cutoverIdempotencyKey = (detail: string, playerId: number) => `cutover/${detail}/${playerId}`;

/** An address our own check refuses before anything is sent: counts as a failed try. */
const SENDABLE = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;

/** Given-up members of an email over all it went or goes to: stage 2 waits while more than 1 in 10 couldn't be told. */
async function undeliverable(db: Db, clubSlug: string, kind: CutoverEmailKind, pending: number): Promise<{ gaveUp: number; total: number }> {
  const detail = cutoverEmailDetail(clubSlug, kind);
  const { rows } = await db.query(
    `SELECT
       (SELECT count(*)::int FROM (
          SELECT player_id FROM player_events WHERE event = '${CUTOVER_EMAIL_FAILED_EVENT}' AND detail = $1
          GROUP BY player_id HAVING count(*) >= ${MAX_EMAIL_ATTEMPTS}) g
        WHERE NOT EXISTS (SELECT 1 FROM player_events s WHERE s.player_id = g.player_id AND s.event = '${CUTOVER_EMAIL_EVENT}' AND s.detail = $1)) AS gave_up,
       (SELECT count(*)::int FROM player_events WHERE event = '${CUTOVER_EMAIL_EVENT}' AND detail = $1) AS told;`,
    [detail],
  );
  const gaveUp = Number(rows[0]?.gave_up ?? 0);
  return { gaveUp, total: gaveUp + Number(rows[0]?.told ?? 0) + pending };
}

/** Why the member emails stopped on the last run (a key, the sender, the service), if they did. */
export function emailsStoppedReason(lastRun: unknown): string | null {
  const v = (lastRun as { emailsStopped?: unknown } | null)?.emailsStopped;
  return typeof v === "string" && v ? v : null;
}

/** The record of one email to one member, in player_events: the club and the email (each club's cutover is its own). */
export const cutoverEmailDetail = (clubSlug: string, kind: CutoverEmailKind) => `${clubSlug}:${kind}`;

/**
 * Members `kind` is still to go to: an active member of the club with an
 * email, who hasn't turned club emails off (Settings → Notifications:
 * notify_channels), hasn't had it yet, isn't using the app already (seen
 * there in the last 30 days: they have moved), and hasn't failed it
 * MAX_EMAIL_ATTEMPTS times (given up on).
 */
const RECIPIENTS = `
  FROM players p
  JOIN club_members cm ON cm.user_id = p.id AND cm.status = 'active' AND cm.tenant_id = ${clubIdSql(1)}
  WHERE p.deleted_at IS NULL AND position('@' in p.email) > 1
    AND NOT EXISTS (SELECT 1 FROM notify_channels n WHERE n.player_id = p.id AND n.email = false)
    AND NOT EXISTS (SELECT 1 FROM player_events e WHERE e.player_id = p.id AND e.event = '${CUTOVER_EMAIL_EVENT}' AND e.detail = $2)
    AND (SELECT count(*) FROM player_events f WHERE f.player_id = p.id AND f.event = '${CUTOVER_EMAIL_FAILED_EVENT}' AND f.detail = $2) < ${MAX_EMAIL_ATTEMPTS}
    AND NOT ${IN_APP("p.id", 3)}`;

const since = (now: Date) => new Date(now.getTime() - ACTIVE_DAYS * 86_400_000).toISOString();

export async function countCutoverRecipients(db: Db, clubSlug: string, kind: CutoverEmailKind, now: Date): Promise<number> {
  const { rows } = await db.query(`SELECT count(*)::int AS n ${RECIPIENTS};`, [clubSlug, cutoverEmailDetail(clubSlug, kind), since(now)]);
  return Number(rows[0]?.n ?? 0);
}

export async function listCutoverRecipients(db: Db, clubSlug: string, kind: CutoverEmailKind, limit: number, now: Date): Promise<CutoverRecipient[]> {
  const { rows } = await db.query(`SELECT p.id, p.email, p.first_name, p.lang ${RECIPIENTS} ORDER BY p.id LIMIT $4;`, [
    clubSlug,
    cutoverEmailDetail(clubSlug, kind),
    since(now),
    Math.max(0, limit),
  ]);
  return rows.map((r) => ({ id: Number(r.id), email: String(r.email), firstName: String(r.first_name ?? ""), lang: r.lang === "vi" ? "vi" : "en" }));
}

/**
 * Claims one member's email before sending it: true when no record exists yet.
 * The run's lease keeps other runs out meanwhile. The record carries the run's
 * time, which is what "sent today" counts.
 */
async function claimEmail(db: Db, playerId: number, detail: string, now: Date): Promise<boolean> {
  const res = await db.query(
    `INSERT INTO player_events (player_id, event, detail, created_at)
     SELECT $1, '${CUTOVER_EMAIL_EVENT}', $2, $3::timestamptz
     WHERE NOT EXISTS (SELECT 1 FROM player_events WHERE player_id = $1 AND event = '${CUTOVER_EMAIL_EVENT}' AND detail = $2);`,
    [playerId, detail, now.toISOString()],
  );
  return (res.rowCount ?? 0) > 0;
}

/**
 * Member emails of this club's cutover already sent on the club's day of `now`:
 * a second run the same day (a cron delivered twice, a call by hand) sends only
 * what is left of the day's batch.
 */
export async function cutoverEmailsSentToday(db: Db, clubSlug: string, timeZone: string, now: Date): Promise<number> {
  const { rows } = await db.query(
    `SELECT count(*)::int AS n FROM player_events
     WHERE event = '${CUTOVER_EMAIL_EVENT}' AND detail LIKE $1
       AND (created_at AT TIME ZONE $2)::date = ($3::timestamptz AT TIME ZONE $2)::date;`,
    [`${clubSlug}:%`, timeZone, now.toISOString()],
  );
  return Number(rows[0]?.n ?? 0);
}

/** A failed try: the claim is given back and the try counted. Returns how many tries have failed. */
async function failEmail(db: Db, playerId: number, detail: string, now: Date): Promise<number> {
  await db.query(`DELETE FROM player_events WHERE player_id = $1 AND event = '${CUTOVER_EMAIL_EVENT}' AND detail = $2;`, [playerId, detail]);
  await db.query(`INSERT INTO player_events (player_id, event, detail, created_at) VALUES ($1, '${CUTOVER_EMAIL_FAILED_EVENT}', $2, $3::timestamptz);`, [playerId, detail, now.toISOString()]);
  const { rows } = await db.query(`SELECT count(*)::int AS n FROM player_events WHERE player_id = $1 AND event = '${CUTOVER_EMAIL_FAILED_EVENT}' AND detail = $2;`, [playerId, detail]);
  return Number(rows[0]?.n ?? 0);
}

// ── Inputs and decision ──────────────────────────────────────────────────────

/** Days with a play session in the calendar, from `from` for `days` days. */
async function sessionDays(db: Db, clubSlug: string, from: DateKey, days: number): Promise<Set<DateKey>> {
  const { rows } = await db.query(
    `SELECT date::text AS d FROM sessions WHERE tenant_id = ${clubIdSql(1)} AND date >= $2::date AND date <= $3::date AND google_event_id IS NOT NULL;`,
    [clubSlug, from, addDays(from, days)],
  );
  return new Set(rows.map((r) => String(r.d)));
}

export type CutoverView = { today: DateKey; state: CutoverState & { lastRun: unknown }; decision: CutoverDecision; pending: Record<CutoverEmailKind, number> };

/** Everything the rules look at, and what they decide today. Reads only. */
export async function inspectCutover(deps: CutoverDeps): Promise<CutoverView> {
  const { db, clubSlug, now, env } = deps;
  const today = dayIn(deps.timeZone, now);
  const [state, usage, invite, pagesMove, sessions] = await Promise.all([
    readCutoverState(db, clubSlug),
    cutoverUsage(db, clubSlug, now),
    countCutoverRecipients(db, clubSlug, "invite", now),
    countCutoverRecipients(db, clubSlug, "pages_move", now),
    sessionDays(db, clubSlug, today, 120),
  ]);
  const isPlayDay = (d: DateKey) => sessions.has(d) || deps.playWeekdays.includes(new Date(`${d}T00:00:00Z`).getUTCDay());
  const pending = { invite, pages_move: pagesMove };
  const notReached = await undeliverable(db, clubSlug, "pages_move", pagesMove);
  const decision = decideCutover({
    today,
    env: readCutoverEnv(env, { appUrl: Boolean(playerAppUrl(env.PLAYER_APP_URL ?? "")), storeLinks: deps.storeLinks, override: stageOverride(env) }),
    state,
    isPlayDay,
    usage,
    pending,
    undeliverable: notReached,
    batch: deps.batch,
  });
  return { today, state, decision, pending };
}

// ── The run ──────────────────────────────────────────────────────────────────

export type RunResult =
  | { ran: false; reason: string }
  | {
      ran: true;
      today: DateKey;
      stage: number;
      mode: CutoverDecision["mode"];
      advancedTo: number | null;
      announced: DateKey | null;
      emails: Record<CutoverEmailKind, { sent: number; failed: number; dryRun: number; gaveUp: number }>;
      share: CutoverDecision["share"];
      waiting: string[];
      failed?: true;
    };

async function audit(db: Db, clubSlug: string, action: string, target: string, meta: Record<string, unknown>): Promise<void> {
  await db.query(
    `INSERT INTO admin_audit_log (tenant_id, actor_player_id, actor_kind, action, target, meta) VALUES (${clubIdSql(1)}, NULL, 'system', $2, $3, $4::jsonb);`,
    [clubSlug, action, target, JSON.stringify(meta)],
  );
}

const STAGE_NAMES: Record<number, string> = { 0: "before the move", 1: "invite", 2: "redirect", 3: "links", 4: "closed" };

export async function runCutover(deps: RunDeps): Promise<RunResult> {
  const { db, clubSlug, now } = deps;
  const log = deps.log ?? ((l: string) => console.log(`[cutover] ${l}`));
  if (!(await takeCutoverLease(db, clubSlug, now))) return { ran: false, reason: "Another run holds the lease." };
  try {
    const { today, state, decision } = await inspectCutover(deps);
    const next: CutoverState = { stage: state.stage, reached: { ...state.reached }, pagesMove: state.pagesMove };
    const emails: Record<CutoverEmailKind, { sent: number; failed: number; dryRun: number; gaveUp: number }> = {
      invite: { sent: 0, failed: 0, dryRun: 0, gaveUp: 0 },
      pages_move: { sent: 0, failed: 0, dryRun: 0, gaveUp: 0 },
    };
    const sharePct = decision.share.percent === null ? "not known yet" : `${decision.share.percent}% (${decision.share.inApp} of ${decision.share.active})`;
    const send = deps.env.CUTOVER_EMAILS?.trim().toLowerCase() === "send";

    if (decision.advanceTo !== null) {
      next.stage = decision.advanceTo;
      next.reached[`${decision.advanceTo}`] = today;
    }
    if (decision.announce) next.pagesMove = { date: decision.announce.date, announcedOn: today };
    // The decision is stored before anything is done about it (the lease is kept): a run that
    // dies after this (a timeout mid-batch) never moves a stage again today, and never names
    // members another day than the one they were told.
    if (decision.advanceTo !== null || decision.announce) {
      await saveCutoverState(db, clubSlug, next, state.lastRun, { keepLease: true });
      forgetStoredCutoverStage();
    }

    if (decision.advanceTo !== null) {
      const to = decision.advanceTo;
      await audit(db, clubSlug, "cutover.stage", `stage ${to}`, { from: state.stage, to, day: today, share: decision.share });
      log(`stage ${state.stage} → ${to} (${STAGE_NAMES[to]})`);
      await deps
        .notifyAdmins(`App move: stage ${to} (${STAGE_NAMES[to]}) today`, [
          `The cutover job moved the members' pages to stage ${to} (${STAGE_NAMES[to]}) this morning (${today}).`,
          `Recently active members using the app: ${sharePct}.`,
          decision.next ? `Next: stage ${decision.next.stage}${decision.next.earliest ? `, not before ${decision.next.earliest}` : ""}.` : "That was the last stage the job makes.",
          "To undo: set PLAYER_APP_STAGE to the stage wanted in Vercel and redeploy. To freeze: PLAYER_APP_CUTOVER=hold.",
        ])
        .catch((err) => log(`admin email failed: ${(err as Error)?.message ?? err}`));
    }

    if (decision.announce) {
      await audit(db, clubSlug, "cutover.pages_move_announced", decision.announce.date, { day: today, share: decision.share });
      log(`members told: My profile opens the app from ${decision.announce.date}`);
      await deps
        .notifyAdmins(`App move: members told "My profile opens the app from ${decision.announce.date}"`, [
          `${sharePct} of recently active members already use the app, so the job has started emailing the rest: from ${decision.announce.date}, My profile opens the app.`,
          `Stage 2 (redirect) follows on ${decision.announce.date} unless PLAYER_APP_CUTOVER=hold or PLAYER_APP_STAGE is set.`,
        ])
        .catch((err) => log(`admin email failed: ${(err as Error)?.message ?? err}`));
    }

    // The day's batch, less what an earlier run sent today.
    let budget = Math.max(0, deps.batch - (decision.send.length ? await cutoverEmailsSentToday(db, clubSlug, deps.timeZone, now) : 0));
    let failedAny = false;
    let sentOne = false;
    let stopForToday = false;
    let stoppedBecause: string | null = null;
    const pause = deps.pause ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
    for (const kind of decision.send) {
      if (budget <= 0 || stopForToday) break;
      const list = await listCutoverRecipients(db, clubSlug, kind, budget, now);
      const date = kind === "pages_move" ? next.pagesMove?.date ?? null : null;
      const detail = cutoverEmailDetail(clubSlug, kind);
      for (const r of list) {
        if (stopForToday) break;
        budget--;
        if (!send) {
          emails[kind].dryRun++;
          log(`dry run: would send "${kind}" to member #${r.id} (${r.lang})`);
          continue;
        }
        try {
          if (!(await claimEmail(db, r.id, detail, now))) continue;
          if (!SENDABLE.test(r.email)) throw Object.assign(new Error("not an email address our checks accept"), { recipientProblem: true });
          if (sentOne) await pause(SEND_GAP_MS);
          sentOne = true;
          await deps.sendMember(r, kind, date, { idempotencyKey: cutoverIdempotencyKey(detail, r.id) });
          emails[kind].sent++;
        } catch (err) {
          if ((err as { rateLimited?: unknown })?.rateLimited === true) {
            // The email service says "not now": this one is given back untried, and the rest wait for tomorrow.
            await db.query(`DELETE FROM player_events WHERE player_id = $1 AND event = '${CUTOVER_EMAIL_EVENT}' AND detail = $2;`, [r.id, detail]).catch(() => {});
            stopForToday = true;
            log(`the email service is rate-limiting: the rest of today's member emails wait for tomorrow`);
            continue;
          }
          if ((err as { recipientProblem?: unknown })?.recipientProblem !== true) {
            // Not this member's address (a missing key or sender, a refused login, an outage, an email that
            // couldn't be built): it would fail for everyone. Nobody is charged a try; the day's sends stop.
            await db.query(`DELETE FROM player_events WHERE player_id = $1 AND event = '${CUTOVER_EMAIL_EVENT}' AND detail = $2;`, [r.id, detail]).catch(() => {});
            stopForToday = true;
            failedAny = true;
            stoppedBecause = String((err as Error)?.message ?? err).slice(0, 200);
            log(`member emails stopped for today: ${stoppedBecause}`);
            continue;
          }
          failedAny = true;
          emails[kind].failed++;
          const tries = await failEmail(db, r.id, detail, now).catch(() => 0);
          if (tries >= MAX_EMAIL_ATTEMPTS) emails[kind].gaveUp++;
          log(`"${kind}" to member #${r.id} failed (try ${tries} of ${MAX_EMAIL_ATTEMPTS}${tries >= MAX_EMAIL_ATTEMPTS ? ", given up" : ""}): ${(err as Error)?.message ?? err}`);
        }
      }
    }

    // Said once: the admins hear about a stop the first run it happens, not every morning it goes on.
    const stoppedBefore = emailsStoppedReason(state.lastRun);
    if (stoppedBecause && stoppedBecause !== stoppedBefore) {
      await audit(db, clubSlug, "cutover.emails_stopped", stoppedBecause, { day: today });
      await deps
        .notifyAdmins("App move: member emails stopped", [
          `The cutover job couldn't send members' emails this morning (${today}): ${stoppedBecause}`,
          "Nobody was charged a failed try; the job tries again each morning. Fix the cause (Setup check shows it); stage 2 waits until everyone has been told.",
        ])
        .catch((e) => log(`admin email failed: ${(e as Error)?.message ?? e}`));
    }
    const emailsStopped = stoppedBecause ?? (decision.send.length && send && !sentOne ? stoppedBefore : null);

    const result = {
      ran: true as const,
      today,
      stage: cutoverStage(deps.env, next.stage),
      mode: decision.mode,
      advancedTo: decision.advanceTo,
      announced: decision.announce?.date ?? null,
      emails,
      share: decision.share,
      waiting: decision.waiting,
      ...(failedAny ? { failed: true as const } : {}),
    };
    await saveCutoverState(db, clubSlug, next, { at: now.toISOString(), day: today, advancedTo: result.advancedTo, emails, emailsStopped, waiting: result.waiting.slice(0, 8) });
    forgetStoredCutoverStage();
    return result;
  } catch (err) {
    await releaseCutoverLease(db, clubSlug).catch(() => {});
    throw err;
  }
}

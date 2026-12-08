import { arenaExport } from "./arena-db";
import { sql } from "./database";
import type { Player } from "./player-db";
import { exportMarket, type MarketExport } from "./marketplace/data-rights";
import { exportSocial, type SocialExport } from "./social/data-rights";

// Everything the club holds about a player, for "Download my data". Tables
// from features that aren't set up yet are skipped rather than failing.
// Every list has a full sort order (a tie-breaker on the row's id), so the
// export is the same every time, whatever order the rows are stored in.

async function rowsOrEmpty(query: string, params: unknown[]): Promise<Record<string, unknown>[]> {
  try {
    const { rows } = await sql.query(query, params);
    return rows;
  } catch (err) {
    if ((err as { code?: string }).code === "42P01") return [];
    throw err;
  }
}

/** Their Social data (lib/social/data-rights.ts), or null where Social's tables aren't set up. */
async function socialOrNull(playerId: number): Promise<SocialExport | null> {
  try {
    return await exportSocial(sql, playerId);
  } catch (err) {
    if ((err as { code?: string }).code === "42P01") return null;
    throw err;
  }
}

/** Their Marketplace data (lib/marketplace/data-rights.ts), or null where the Marketplace's tables aren't set up. */
async function marketOrNull(playerId: number): Promise<MarketExport | null> {
  try {
    return await exportMarket(sql, playerId);
  } catch (err) {
    if ((err as { code?: string }).code === "42P01") return null;
    throw err;
  }
}

export async function collectPlayerData(player: Player): Promise<Record<string, unknown>> {
  const email = player.email;
  const [memberships, bookings, jersey, messages, orders, attendance, roundRobin, photos, appMove] = await Promise.all([
    rowsOrEmpty(
      `SELECT plan, day, status, period_start::text, period_end::text, recurring, cancel_at_period_end, created_at
       FROM memberships WHERE lower(trim(email)) = $1 ORDER BY created_at, id;`,
      [email],
    ),
    rowsOrEmpty(
      `SELECT session_date::text, first_name, last_name, phone, status, created_at
       FROM bookings WHERE lower(trim(email)) = $1 ORDER BY session_date, id;`,
      [email],
    ),
    rowsOrEmpty(
      `SELECT size, print_name, print_number, status, price_cents, created_at
       FROM jersey_registrations WHERE lower(trim(email)) = $1 ORDER BY created_at, id;`,
      [email],
    ),
    rowsOrEmpty(
      `SELECT t.subject, m.sender, m.body, m.created_at
       FROM message_threads t JOIN messages m ON m.thread_id = t.id
       WHERE t.player_id = $1 ORDER BY m.created_at, m.id;`,
      [player.id],
    ),
    rowsOrEmpty(
      `SELECT o.id, o.status, o.payment_method, o.total_cents, o.created_at, o.paid_at, o.collected_at
       FROM shop_orders o WHERE o.player_id = $1 ORDER BY o.created_at, o.id;`,
      [player.id],
    ),
    rowsOrEmpty(
      `SELECT session_date::text, source, verified, recorded_at FROM attendance WHERE email = $1 AND NOT removed ORDER BY session_date;`,
      [email],
    ),
    rowsOrEmpty(
      `SELECT session_date::text, wins, losses, points_for, points_against, rr_points, finish_place AS placing
       FROM rr_results WHERE lower(mg_name) = lower($1) ORDER BY session_date, draw_id;`,
      [player.minigameName ?? ""],
    ),
    // The photos they uploaded. A post's or a listing's photo can be held by someone else than its uploader (a club's
    // listing handed to its owner when the admin who made it left, or an admin's photo added to it): the file's path
    // names the uploader (<folder>/<account id>/…, lib/social/photos.ts), so only those in their own folder are theirs.
    rowsOrEmpty(
      `SELECT caption, status, created_at FROM player_photos
       WHERE player_id = $1 AND deleted_at IS NULL
         AND (purpose = 'gallery' OR strpos(display_url, '/' || CASE purpose WHEN 'social' THEN 'social-photos' WHEN 'market' THEN 'market-photos' END || '/' || $1 || '/') > 0)
       ORDER BY created_at, id;`,
      [player.id],
    ),
    // The club's move to the app: where the account was used each day (kept 90 days), and the move's emails.
    rowsOrEmpty(
      `SELECT CASE event WHEN 'surface_seen' THEN 'used on' WHEN 'cutover_email' THEN 'email sent' ELSE 'email failed' END AS record,
              detail, created_at AS at
       FROM player_events WHERE player_id = $1 AND event IN ('surface_seen', 'cutover_email', 'cutover_email_failed')
       ORDER BY created_at, id;`,
      [player.id],
    ),
  ]);

  return {
    exportedAt: new Date().toISOString(),
    account: {
      email: player.email,
      firstName: player.firstName,
      lastName: player.lastName,
      displayName: player.displayName,
      phone: player.phone,
      phoneConfirmed: player.phoneVerified,
      language: player.lang,
      showOnLeaderboard: player.leaderboardVisible,
      createdAt: player.createdAt,
    },
    memberships,
    casualBookings: bookings,
    jerseyRegistrations: jersey,
    messages,
    shopOrders: orders,
    attendance,
    roundRobin,
    photos,
    appMove,
    // How they said they play, per sport (build sheet item 1.1). Theirs alone: nobody else ever sees it.
    playing: await rowsOrEmpty(
      `SELECT sport, level, side, style, discipline, created_at, updated_at FROM player_sport_profiles WHERE player_id = $1 ORDER BY sport;`,
      [player.id],
    ),
    // Their skill ratings (build sheet item 2.1): where each started, where it stands, and every rated week with
    // its games (the date, the chance they were given, the result and the points; not the other players' ids).
    ratings: await rowsOrEmpty(
      `SELECT sport, discipline, rating, rd, volatility, games, wins, losses, draws, last_played, seed_rating, seed_rd, seed_level, seed_source,
              algo_version, created_at, updated_at
       FROM ratings WHERE player_id = $1 ORDER BY sport, discipline;`,
      [player.id],
    ),
    ratingHistory: await rowsOrEmpty(
      `SELECT sport, discipline, algo_version, period_start, idle_weeks, before_rating, before_rd, after_rating, after_rd,
              (SELECT jsonb_agg(jsonb_build_object('date', g->'date', 'expected', g->'expected', 'score', g->'score', 'points', g->'points'))
                 FROM jsonb_array_elements(games) g) AS games
       FROM rating_history WHERE player_id = $1 ORDER BY sport, discipline, algo_version, period;`,
      [player.id],
    ),
    // Whether they are on the wider skill-rating boards (N1): the handle they are shown by and when they turned it on.
    ratingGlobalBoards: await rowsOrEmpty(`SELECT handle, adult_confirmed_at, created_at FROM rating_global_profiles WHERE player_id = $1;`, [player.id]),
    // Which times they said they can play, and the court or waiting place a club gave them.
    pollAnswers: await rowsOrEmpty(
      `SELECT p.title AS poll, o.starts_at, v.answer, v.updated_at
       FROM poll_votes v JOIN polls p ON p.id = v.poll_id JOIN poll_options o ON o.id = v.option_id
       WHERE v.player_id = $1 ORDER BY o.starts_at, v.option_id;`,
      [player.id],
    ),
    lineupPlaces: await rowsOrEmpty(
      `SELECT p.title AS poll, o.starts_at, e.status, e.court, e.wait_position, e.joined_at
       FROM poll_lineup_entries e JOIN poll_lineups l ON l.id = e.lineup_id JOIN polls p ON p.id = l.poll_id JOIN poll_options o ON o.id = l.option_id
       WHERE e.player_id = $1 ORDER BY o.starts_at, e.lineup_id;`,
      [player.id],
    ),
    // Their requests to join a club, with the note they wrote.
    clubRequests: await rowsOrEmpty(
      `SELECT t.name AS club, r.status, r.message, r.created_at, r.decided_at
       FROM club_join_requests r JOIN tenants t ON t.id = r.tenant_id WHERE r.player_id = $1 ORDER BY r.created_at, r.id;`,
      [player.id],
    ),
    // Their asks to pay a membership in cash, and what the club answered.
    cashMembershipRequests: await rowsOrEmpty(
      `SELECT t.name AS club, r.kind, r.plan, r.day, r.amount_cents, r.status, r.created_at, r.decided_at
       FROM membership_cash_requests r JOIN tenants t ON t.id = r.tenant_id WHERE r.player_id = $1 ORDER BY r.created_at, r.id;`,
      [player.id],
    ),
    // Games they posted, and the ones they joined (times only: the rest is the poster's).
    openGames: {
      posted: await rowsOrEmpty(
        `SELECT starts_at, slots, filled, place, level, discipline, note, created_at, cancelled_at
         FROM open_matches WHERE created_by = $1 ORDER BY starts_at, id;`,
        [player.id],
      ),
      joined: await rowsOrEmpty(
        `SELECT m.starts_at, j.joined_at FROM open_match_players j JOIN open_matches m ON m.id = j.match_id
         WHERE j.player_id = $1 AND m.created_by <> $1 ORDER BY m.starts_at, m.id;`,
        [player.id],
      ),
    },
    // The scores recorded for games they played, and the note they left if they disputed one (the other players' names are theirs to give).
    gameResults: await rowsOrEmpty(
      `SELECT r.played_on, r.sport, r.discipline, r.games, r.status, rp.side, r.entered_by = $1 AS entered_by_me, r.dispute_note, r.entered_at
       FROM match_result_players rp JOIN match_results r ON r.tenant_id = rp.tenant_id AND r.id = rp.result_id
       WHERE rp.player_id = $1 ORDER BY r.played_on, r.id;`,
      [player.id],
    ),
    // The rotating-partner nights they played (build sheet item 2.3): the night, its date and their own side of each score; other players' names are theirs to give.
    rotationNights: await rowsOrEmpty(
      `SELECT t.name AS club, e.title, e.format, e.played_on, e.status, e.points_per_match, r.round_no, m.court_no, mp.side, m.score_a, m.score_b
       FROM rotation_match_players mp
       JOIN rotation_matches m ON m.tenant_id = mp.tenant_id AND m.id = mp.match_id
       JOIN rotation_rounds r ON r.tenant_id = mp.tenant_id AND r.id = mp.round_id
       JOIN rotation_events e ON e.tenant_id = r.tenant_id AND e.id = r.event_id
       JOIN tenants t ON t.id = e.tenant_id
       WHERE mp.player_id = $1 AND r.status <> 'pending' ORDER BY e.played_on, e.id, r.round_no;`,
      [player.id],
    ),
    // The pairs ladder (build sheet item 2.8): the pairs they are or were in (their place, its name) and the challenges those pairs were in, without the other players' names.
    ladderPairs: await rowsOrEmpty(
      `SELECT t.name AS club, lp.name AS pair_name, lp.status, lp.position, lp.created_at, lp.activated_at, lp.retired_at, lp.created_by = $1 AS asked_by_me
       FROM ladder_pairs lp JOIN tenants t ON t.id = lp.tenant_id
       WHERE $1 IN (lp.player_a, lp.player_b) ORDER BY lp.id;`,
      [player.id],
    ),
    ladderChallenges: await rowsOrEmpty(
      `SELECT t.name AS club, c.status, c.issued_at, c.settled_at, c.forfeit, c.swapped, c.bonus,
              ($1 IN (ch.player_a, ch.player_b)) AS my_pair_challenged, (c.winner_pair_id IS NOT NULL) AS decided
       FROM ladder_challenges c
       JOIN ladder_pairs ch ON ch.tenant_id = c.tenant_id AND ch.id = c.challenger_pair_id
       JOIN ladder_pairs d ON d.tenant_id = c.tenant_id AND d.id = c.defender_pair_id
       JOIN tenants t ON t.id = c.tenant_id
       WHERE $1 IN (ch.player_a, ch.player_b, d.player_a, d.player_b) ORDER BY c.id;`,
      [player.id],
    ),
    challenges: await arenaExport(player.id).catch(() => null),
    // Their own profile, posts, comments, follows, blocks and reports; nothing anyone else wrote.
    social: await socialOrNull(player.id),
    // Their own listings, questions, answers, commitments, contact log and notices; nothing anyone else wrote.
    marketplace: await marketOrNull(player.id),
  };
}

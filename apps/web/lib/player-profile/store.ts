// A player's playing profile (build sheet item 1.1; player_sport_profiles,
// migration 0045). The rules and the words are packages/core/src/player-profile.ts.
//
// Rules of this file:
// - Private to the person: every query is `WHERE player_id = $1`, the signed-in
//   account's id, never one a request names. No club, leaderboard or other
//   person's query reads this table.
// - Saving one sport replaces its answers (a missing one is cleared); a save
//   with no answer at all removes the row, so "I changed my mind" leaves nothing.
// - One statement each. The table is platform-wide (no club, no row-level security).
//
// Takes a small `Db`, like lib/club-join/store.ts, so tests and scripts share it.
import { checkPlayingProfile, hasAnyAnswer, type PlayingProfile, type ProfileProblem } from "@luvallplay/core/player-profile";

export type Db = { query: (text: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[]; rowCount?: number | null }> };

export type SaveResult = { ok: true; profiles: PlayingProfile[] } | { ok: false; field: ProfileProblem };

const asProfile = (r: Record<string, unknown>): PlayingProfile => ({
  sport: String(r.sport),
  level: (r.level ?? null) as PlayingProfile["level"],
  side: (r.side ?? null) as PlayingProfile["side"],
  style: (r.style ?? null) as PlayingProfile["style"],
  discipline: (r.discipline ?? null) as PlayingProfile["discipline"],
});

/** The person's own profiles, one per sport, by sport. */
export async function listPlaying(db: Db, playerId: number): Promise<PlayingProfile[]> {
  const { rows } = await db.query(`SELECT sport, level, side, style, discipline FROM player_sport_profiles WHERE player_id = $1 ORDER BY sport`, [playerId]);
  return rows.map(asProfile);
}

/** Saves one sport's answers for the person (checked again here, whatever the edge said), and answers with all their profiles. */
export async function savePlaying(db: Db, playerId: number, input: unknown): Promise<SaveResult> {
  const checked = checkPlayingProfile(input);
  if (!checked.ok) return checked;
  const p = checked.value;
  if (hasAnyAnswer(p)) {
    await db.query(
      `INSERT INTO player_sport_profiles (player_id, sport, level, side, style, discipline)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (player_id, sport) DO UPDATE
         SET level = EXCLUDED.level, side = EXCLUDED.side, style = EXCLUDED.style, discipline = EXCLUDED.discipline, updated_at = now()`,
      [playerId, p.sport, p.level, p.side, p.style, p.discipline],
    );
  } else {
    await db.query(`DELETE FROM player_sport_profiles WHERE player_id = $1 AND sport = $2`, [playerId, p.sport]);
  }
  return { ok: true, profiles: await listPlaying(db, playerId) };
}

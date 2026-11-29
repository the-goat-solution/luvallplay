// Who plays tonight's round robin, in which tier, and for how many rounds.
//
// The players come from the mini game day's sign-up list (Admin → Play days,
// mode "Mini game"): today's, or else the nearest one in the next 2 days.
// With no such day (or nobody signed up) it falls back to the 16 regulars'
// list, as before.
//
// Names: a player whose account is linked to a mini game name (Admin →
// Players → tools) plays under it, so their results count towards their
// points; anyone else plays under their first name (with a last initial, or
// the full name, when that would clash).
//
// Tiers (never shown to players), first match wins:
//   saved    an admin chose it, or the person played a round robin before
//            with that tier (remembered by email);
//   past     their mini game name is on the regulars' tier list;
//   board    the court board's tier for them (Court board → Tiers);
//   results  their round robin record: won half their games or more → tier 1;
//   none     nothing to go on: whichever tier is short.
// An admin sees the guesses on Admin → Play days and can change any of them.
//
// Server only: this holds the tiers.
import { sql } from "./database";
import { clubClock } from "./club";
import { getClubToday } from "./dates";
import { getRosterForDate } from "./db";
import { DEFAULT_ROUNDS, MAX_ROUNDS } from "./mini-game";
import { LEGACY_ROSTER, MIN_PLAYERS, byName, legacyTierOf, roundPlan, type DrawPlayer, type Tier } from "./mini-game-roster";

export type TierSource = "saved" | "past" | "board" | "results" | "none";

export type SetupPlayer = DrawPlayer & {
  /** Null for the regulars' list (no sign-up behind it). */
  email: string | null;
  /** As signed up, for the admin list. */
  fullName: string;
  tierSource: TierSource;
  /** Their account is linked to this mini game name (so results reach their points). */
  linked: boolean;
};

export type MiniGameSetup = {
  /** The mini game day the players come from; null for the regulars' list. */
  date: string | null;
  rounds: number;
  /** True when an admin set the rounds for this day (else the club default). */
  roundsChosen: boolean;
  players: SetupPlayer[];
};

/** How many days ahead a mini game day can be and still be tonight's. */
const LOOK_AHEAD_DAYS = 2;

// Kept in club_settings (per club): the default rounds, each person's tier
// by email, and each mini game day's rounds. Plain SQL rather than the ORM
// (lib/business-config.ts), so it runs on every database driver.
const roundsKey = "mini_game_rounds";
const tiersKey = "mini_game_tiers";
const dayKey = (date: string) => `mini_game_day:${date}`;

async function readSetting<T>(key: string): Promise<T | null> {
  try {
    const { rows } = await sql.query(`SELECT value FROM club_settings WHERE key = $1;`, [key]);
    return (rows[0]?.value as T | undefined) ?? null;
  } catch (err) {
    if ((err as { code?: string }).code === "42P01") return null; // before migration 0002
    throw err;
  }
}

async function writeSetting(key: string, value: unknown, actor: number | null): Promise<void> {
  await sql.query(
    `INSERT INTO club_settings (key, value, updated_by) VALUES ($1, $2::jsonb, $3)
     ON CONFLICT (tenant_id, key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW(), updated_by = EXCLUDED.updated_by;`,
    [key, JSON.stringify(value), actor],
  );
}

export function clampRounds(n: unknown): number | null {
  const v = typeof n === "string" ? Number(n.trim()) : n;
  return typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= MAX_ROUNDS ? v : null;
}

/** The club's default rounds (Admin → Settings), or the built-in 6. */
export async function getDefaultRounds(): Promise<number> {
  return clampRounds(await readSetting<number>(roundsKey)) ?? DEFAULT_ROUNDS;
}

/** The default rounds as saved (null = none saved: the built-in 6). */
export async function getDefaultRoundsSetting(): Promise<number | null> {
  return clampRounds(await readSetting<number>(roundsKey));
}

export async function saveDefaultRounds(rounds: number | null, actor: number | null): Promise<void> {
  await writeSetting(roundsKey, rounds === null ? null : clampRounds(rounds), actor);
}

async function savedTiers(): Promise<Record<string, Tier>> {
  const value = await readSetting<Record<string, number>>(tiersKey);
  const out: Record<string, Tier> = {};
  for (const [email, t] of Object.entries(value ?? {})) if (t === 1 || t === 2) out[email.toLowerCase()] = t;
  return out;
}

/** Remembers tiers by email (merged into what's saved). */
export async function rememberTiers(tiers: Record<string, Tier>, actor: number | null): Promise<void> {
  const current = await savedTiers();
  for (const [email, t] of Object.entries(tiers)) if (email && (t === 1 || t === 2)) current[email.trim().toLowerCase()] = t;
  await writeSetting(tiersKey, current, actor);
}

/** The mini game day the round robin is for: today's, else the nearest in the next 2 days. */
export async function findMiniGameDay(now = new Date()): Promise<string | null> {
  const today = getClubToday(now, await clubClock()).dateKey;
  const { rows } = await sql.query(
    `SELECT date::text AS d FROM sessions
     WHERE mini_game AND date BETWEEN $1::date AND $1::date + $2::int
     ORDER BY date LIMIT 1;`,
    [today, LOOK_AHEAD_DAYS],
  );
  return (rows[0]?.d as string | undefined) ?? null;
}

type Person = { email: string; firstName: string; fullName: string };

/** The day's players: everyone on the sign-up list, with a stand-in taking the place of who they replace. */
async function dayPeople(date: string): Promise<Person[]> {
  const roster = await getRosterForDate(date);
  const seen = new Set<string>();
  const out: Person[] = [];
  for (const r of roster) {
    const who = r.fillIn ?? r;
    const email = who.email.trim().toLowerCase();
    if (!email || seen.has(email)) continue;
    seen.add(email);
    const fullName = who.name.trim() || email;
    out.push({ email, firstName: who.firstName.trim() || fullName.split(/\s+/)[0], fullName });
  }
  return out;
}

/**
 * Unique names for the night. A linked mini game name is kept; anyone else
 * gets their first name, or first name and last initial, or full name, so
 * no two players share one (and nobody takes a name linked to someone else).
 */
function assignNames(people: Person[], linkedName: Map<string, string>, takenByOthers: Set<string>): Map<string, string> {
  const out = new Map<string, string>();
  const used = new Set<string>();
  for (const p of people) {
    const n = linkedName.get(p.email);
    if (n) {
      out.set(p.email, n);
      used.add(n.toLowerCase());
    }
  }
  const rest = people.filter((p) => !out.has(p.email));
  const clashes = (name: string, email: string) =>
    used.has(name.toLowerCase()) || takenByOthers.has(name.toLowerCase()) || rest.some((o) => o.email !== email && o.firstName.toLowerCase() === name.toLowerCase());
  for (const p of rest) {
    const last = p.fullName.slice(p.firstName.length).trim();
    const options = [p.firstName, last ? `${p.firstName} ${last[0].toUpperCase()}.` : null, p.fullName, `${p.fullName} (${p.email.split("@")[0]})`];
    const name = options.find((o): o is string => Boolean(o) && !clashes(o!, p.email) && !used.has(o!.toLowerCase())) ?? `${p.fullName} ${p.email}`;
    out.set(p.email, name);
    used.add(name.toLowerCase());
  }
  return out;
}

/** Win share in round robins so far, by mini game name (lower case); only names with games. */
async function recordByName(names: string[]): Promise<Map<string, number>> {
  if (!names.length) return new Map();
  const { rows } = await sql.query(
    `SELECT lower(mg_name) AS n, sum(wins)::int AS w, sum(losses)::int AS l FROM rr_results
     WHERE lower(mg_name) = ANY($1::text[]) GROUP BY lower(mg_name);`,
    [names.map((n) => n.toLowerCase())],
  );
  const out = new Map<string, number>();
  for (const r of rows) if ((r.w as number) + (r.l as number) > 0) out.set(r.n as string, (r.w as number) / ((r.w as number) + (r.l as number)));
  return out;
}

async function boardTiers(emails: string[]): Promise<Map<string, Tier>> {
  if (!emails.length) return new Map();
  try {
    const { rows } = await sql.query(`SELECT lower(email) AS e, tier FROM casual_play_profiles WHERE lower(email) = ANY($1::text[]) AND tier IN (1, 2);`, [emails]);
    return new Map(rows.map((r) => [r.e as string, r.tier as Tier]));
  } catch (err) {
    if ((err as { code?: string }).code === "42P01") return new Map();
    throw err;
  }
}

/** Tonight's players, tiers and rounds (see the top of this file). */
export async function getMiniGameSetup(now = new Date()): Promise<MiniGameSetup> {
  const date = await findMiniGameDay(now);
  const people = date ? await dayPeople(date) : [];
  if (!date || people.length < MIN_PLAYERS) {
    return {
      date: null,
      rounds: await getDefaultRounds(),
      roundsChosen: false,
      players: LEGACY_ROSTER.map((p) => ({ ...p, email: null, fullName: p.name, tierSource: "past" as const, linked: false })),
    };
  }
  return { date, ...(await setupForPeople(date, people)) };
}

/** The setup for one mini game day (for Admin → Play days, which may look at any day). */
export async function getMiniGameDaySetup(date: string): Promise<MiniGameSetup> {
  const people = await dayPeople(date);
  return { date, ...(await setupForPeople(date, people)) };
}

async function setupForPeople(date: string, people: Person[]): Promise<Omit<MiniGameSetup, "date">> {
  const emails = people.map((p) => p.email);
  const [{ rows: accounts }, { rows: linkedRows }, saved, board, day] = await Promise.all([
    emails.length
      ? sql.query(`SELECT lower(email) AS e, minigame_name FROM players WHERE lower(email) = ANY($1::text[]) AND deleted_at IS NULL;`, [emails])
      : Promise.resolve({ rows: [] as Record<string, unknown>[] }),
    sql.query(`SELECT lower(email) AS e, lower(minigame_name) AS n FROM players WHERE minigame_name IS NOT NULL AND deleted_at IS NULL;`),
    savedTiers(),
    boardTiers(emails),
    readSetting<{ rounds?: number }>(dayKey(date)),
  ]);
  const linkedName = new Map<string, string>();
  for (const a of accounts) if (a.minigame_name) linkedName.set(a.e as string, String(a.minigame_name).trim());
  const tonight = new Set(emails);
  const takenByOthers = new Set(linkedRows.filter((r) => !tonight.has(r.e as string)).map((r) => r.n as string));
  const names = assignNames(people, linkedName, takenByOthers);
  const record = await recordByName([...names.values()].filter((n) => !takenByOthers.has(n.toLowerCase())));

  const players: SetupPlayer[] = people.map((p) => {
    const name = names.get(p.email)!;
    const ownName = !takenByOthers.has(name.toLowerCase());
    let tier: Tier | undefined = saved[p.email];
    let tierSource: TierSource = "saved";
    if (!tier && ownName && legacyTierOf(name)) [tier, tierSource] = [legacyTierOf(name), "past"];
    if (!tier && board.has(p.email)) [tier, tierSource] = [board.get(p.email), "board"];
    if (!tier && record.has(name.toLowerCase())) [tier, tierSource] = [record.get(name.toLowerCase())! >= 0.5 ? 1 : 2, "results"];
    return { name, tier: (tier ?? 0) as Tier, email: p.email, fullName: p.fullName, tierSource: tier ? tierSource : "none", linked: linkedName.has(p.email) };
  });
  // Nothing to go on: fill whichever tier is short.
  for (const p of players.filter((x) => x.tierSource === "none")) {
    const ones = players.filter((x) => x.tier === 1).length;
    const twos = players.filter((x) => x.tier === 2).length;
    p.tier = ones < twos ? 1 : 2;
  }
  players.sort((a, b) => byName(a.name, b.name));

  const chosen = clampRounds(day?.rounds);
  return { rounds: chosen ?? (await getDefaultRounds()), roundsChosen: chosen !== null, players };
}

/** An admin's choices for a mini game day: its rounds (null = the club default) and tiers by email. */
export async function saveMiniGameDaySetup(date: string, rounds: number | null, tiers: Record<string, Tier>, actor: number | null): Promise<void> {
  await writeSetting(dayKey(date), rounds === null ? null : { rounds: clampRounds(rounds) }, actor);
  await rememberTiers(tiers, actor);
}

/** What the page may show before the start: no tiers. */
export function setupSummary(setup: MiniGameSetup) {
  const { gamesPerRound, sittingOut } = roundPlan(setup.players.length);
  return { date: setup.date, rounds: setup.rounds, gamesPerRound, sittingOut };
}

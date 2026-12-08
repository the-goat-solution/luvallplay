// Who may use Social, and in which clubs (Social plan, Task 3).
//
// One question, asked before anything else Social does: socialAccess. A
// person has access when all of these hold:
// - they are a live account (not deleted; a junior profile is not an account
//   at all: it has no sign-in and lives in junior_profiles, so it can never
//   be asked about here or hold a social profile);
// - at least one of their clubs has Social on. A club has Social on when its
//   own switch says so (the tenant_modules row, read through the database's
//   social_clubs_of, which sees every club) AND this deployment lets that
//   club have it (lib/juniors/switch-rule.ts: the club is in
//   SOCIAL_PILOT_TENANTS; outside production SOCIAL_AVAILABILITY also opens
//   it). Nothing else opens it: there is no preview for an admin or for
//   Luvallplay staff;
// - no suspension from Social (or from everything) reaches them, by account
//   id, by their email, or by their verified phone. So someone suspended who
//   deleted their account and signed up again is still suspended.
//
// With no club the answer is `module_off`, whoever asks, and that is checked
// first: a suspended person in a club without Social learns nothing new.
// Their rows stay as they are; they are out of sight until a club has it on
// again (Review Focus 2).
//
// Takes a small `Db`, like lib/juniors/family.ts, so tests and scripts share it.
import { COMMUNITY_RULES_VERSION, type SocialVisibility } from "@luvallplay/core/social";
import { activeSuspension } from "../moderation/suspensions.ts";
import { pilotModuleOn, type Env } from "../juniors/switch-rule.ts";

export type Db = { query: (text: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }> };

/**
 * A person's own social profile, as it is sent to them. No account id, no
 * real name: the public id is how the app names a profile. The picture is
 * the person's profile picture when it may be shown (`pictureSql`), else
 * null and the app draws initials.
 */
/**
 * The profile picture a Community query may send, for the players row `alias`:
 * the one picture every club already shows on its leaderboard and Arena. It
 * went through the image check (SafeSearch) when it was uploaded, and it is
 * sent only for a live account that shows on the leaderboard, the same
 * condition under which anyone can report it (moderation/club-content.ts,
 * "avatar"). Otherwise NULL, and the app draws initials.
 */
export const pictureSql = (alias: string): string =>
  `(CASE WHEN ${alias}.leaderboard_visible AND ${alias}.deleted_at IS NULL THEN ${alias}.avatar_url END)`;

/** A picture address read from `pictureSql`: only an https address is ever sent. */
export const socialPicture = (v: unknown): string | null => (typeof v === "string" && /^https:\/\/[^\s/]/i.test(v) ? v : null);

export type SocialProfile = {
  publicId: string;
  displayName: string;
  bio: string | null;
  visibility: SocialVisibility;
  avatarUrl: string | null;
  joinedAt: string;
};

export type SocialAccess =
  | {
      ok: true;
      /** The clubs where this person has Social, lowest id first. Never empty. */
      clubIds: number[];
      /** Null until they opt in. */
      profile: SocialProfile | null;
      /** Whether the rules they accepted are the current ones. False sends them back through the rules. */
      rulesCurrent: boolean;
    }
  | { ok: false; code: "module_off" | "suspended" };

/** A social_profiles row as the person's own profile. */
export function ownProfile(r: Record<string, unknown>): SocialProfile {
  return {
    publicId: String(r.public_id),
    displayName: String(r.display_name),
    bio: r.bio === null || r.bio === undefined ? null : String(r.bio),
    visibility: r.visibility === "everyone" ? "everyone" : "club",
    avatarUrl: socialPicture(r.picture),
    joinedAt: new Date(r.created_at as string | Date).toISOString(),
  };
}

const allowed = (clubs: unknown, env: Env): number[] =>
  (Array.isArray(clubs) ? clubs : [])
    .map(Number)
    .filter((id) => pilotModuleOn("social", id, env))
    .sort((a, b) => a - b);

/** May this person use Social right now? See the top of the file for the rules. */
export async function socialAccess(db: Db, playerId: number, env: Env = process.env): Promise<SocialAccess> {
  if (!Number.isInteger(playerId)) return { ok: false, code: "module_off" };
  const { rows } = await db.query(
    `SELECT p.email, CASE WHEN p.phone_verified_at IS NOT NULL THEN p.phone_e164 END AS phone,
            ARRAY(SELECT c::int FROM social_clubs_of(p.id) AS c) AS clubs,
            sp.public_id, sp.display_name, sp.bio, sp.visibility, sp.created_at, sp.rules_version,
            ${pictureSql("p")} AS picture
     FROM players p LEFT JOIN social_profiles sp ON sp.player_id = p.id
     WHERE p.id = $1 AND p.deleted_at IS NULL`,
    [playerId],
  );
  const r = rows[0];
  if (!r) return { ok: false, code: "module_off" };
  const clubIds = allowed(r.clubs, env);
  if (clubIds.length === 0) return { ok: false, code: "module_off" };
  const suspension = await activeSuspension(db, { playerId, email: r.email as string | null, phone: r.phone as string | null }, "social", env);
  if (suspension) return { ok: false, code: "suspended" };
  const profile = r.public_id ? ownProfile(r) : null;
  return { ok: true, clubIds, profile, rulesCurrent: profile !== null && r.rules_version === COMMUNITY_RULES_VERSION };
}

/**
 * The clubs where this person would have Social, whether or not they are
 * suspended: for reporting only (lib/social/posts.ts, `report`), which a
 * suspension doesn't close. Empty for no club, or no live account.
 */
export async function socialClubIdsDespiteSuspension(db: Db, playerId: number, env: Env = process.env): Promise<number[]> {
  if (!Number.isInteger(playerId)) return [];
  const { rows } = await db.query(`SELECT ARRAY(SELECT c::int FROM social_clubs_of(p.id) AS c) AS clubs FROM players p WHERE p.id = $1 AND p.deleted_at IS NULL`, [playerId]);
  return rows[0] ? allowed(rows[0].clubs, env) : [];
}

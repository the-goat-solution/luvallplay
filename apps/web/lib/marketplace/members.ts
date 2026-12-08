// Who may use the Marketplace, and joining it (Marketplace plan, Task 2).
//
// One question, asked before anything else the Marketplace does:
// marketAccess. A person has access when all of these hold:
// - they are a live account (not deleted; a junior profile is not an account);
// - at least one of their clubs has the Marketplace on: the club's own
//   switch (its tenant_modules row, read through the database's
//   market_clubs_of, which sees every club) AND this deployment's switch for
//   that club (lib/juniors/switch-rule.ts: MARKET_PILOT_TENANTS; outside
//   production MARKET_AVAILABILITY also opens it). Nothing else opens it;
// - no suspension from the Marketplace (or from everything) reaches them, by
//   account id, email or verified phone (lib/moderation/suspensions.ts, the
//   Social plan's table). A suspension from Social alone doesn't close it.
//
// With no club the answer is `module_off`, checked first, so a suspended
// person in a club without the Marketplace learns nothing new.
//
// Joining (market_members): an 18+ confirmation said as exactly `true`, the
// current rules (MARKET_RULES_VERSION), and a display name: the one given,
// or the person's social display name when they have one. The name is what
// other people see, with a random public id; never the real name, the
// account id or the email, until the contact step. Joining again keeps the
// membership as it is (name, public id, when 18+ was first said) and records
// the rules accepted now: it is how a person accepts new rules.
//
// Takes a small `Db`, like lib/juniors/family.ts, so tests and scripts share it.
import { MARKET_RULES_VERSION, publicNameAllowed } from "@luvallplay/core/marketplace";
import { SOCIAL_LIMITS, cleanText } from "@luvallplay/core/social";
import { err, ok, type Result } from "../moderation/result.ts";
import { activeSuspension } from "../moderation/suspensions.ts";
import { pilotModuleOn, pilotScope, type Env } from "../juniors/switch-rule.ts";
import { newPublicId } from "../social/public-id.ts";

export type Db = { query: (text: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }> };

export type MarketAccess =
  | {
      ok: true;
      /** The clubs where this person has the Marketplace, lowest id first. Never empty. */
      clubIds: number[];
      /** Whether they have joined (market_members). */
      member: boolean;
      /** Whether the rules they accepted are the current ones. False sends them back through joining. */
      rulesCurrent: boolean;
    }
  | { ok: false; code: "module_off" | "suspended" };

/** How a member is shown to other people, and to themselves. */
export type MarketMember = { publicId: string; displayName: string; joinedAt: string };

export type JoinError = "module_off" | "suspended" | "adult_required" | "rules_outdated" | "name_required" | "name_too_long" | "not_allowed";

/** A display name is as long as Social's (1 to 40 characters). */
export const MARKET_NAME_MAX = SOCIAL_LIMITS.displayName;

const allowed = (clubs: unknown, env: Env): number[] =>
  (Array.isArray(clubs) ? clubs : [])
    .map(Number)
    .filter((id) => pilotModuleOn("marketplace", id, env))
    .sort((a, b) => a - b);

/** Whether this deployment lets any club have the Marketplace (its pilot list; outside production also the availability word). No query. */
export function marketplaceAnywhere(env: Env = process.env): boolean {
  const scope = pilotScope("marketplace", env);
  return scope === "all" || scope.length > 0;
}

/** May this person use the Marketplace right now? See the top of the file for the rules. */
export async function marketAccess(db: Db, playerId: number, env: Env = process.env): Promise<MarketAccess> {
  if (!Number.isInteger(playerId)) return { ok: false, code: "module_off" };
  // The deployment's switch first, before any query: where it lets no club have the Marketplace (the pilot list
  // empty), the answer is module_off without reading any market_* table or function. marketGate, marketMeGate and
  // moderationGate (lib/social/app-social.ts) all ask here, so with the Marketplace off they touch none.
  if (!marketplaceAnywhere(env)) return { ok: false, code: "module_off" };
  const { rows } = await db.query(
    `SELECT p.email, CASE WHEN p.phone_verified_at IS NOT NULL THEN p.phone_e164 END AS phone,
            ARRAY(SELECT c::int FROM market_clubs_of(p.id) AS c) AS clubs,
            mm.rules_version
     FROM players p LEFT JOIN market_members mm ON mm.player_id = p.id
     WHERE p.id = $1 AND p.deleted_at IS NULL`,
    [playerId],
  );
  const r = rows[0];
  if (!r) return { ok: false, code: "module_off" };
  const clubIds = allowed(r.clubs, env);
  if (clubIds.length === 0) return { ok: false, code: "module_off" };
  const suspension = await activeSuspension(db, { playerId, email: r.email as string | null, phone: r.phone as string | null }, "market", env);
  if (suspension) return { ok: false, code: "suspended" };
  const member = r.rules_version !== null && r.rules_version !== undefined;
  return { ok: true, clubIds, member, rulesCurrent: member && r.rules_version === MARKET_RULES_VERSION };
}

/**
 * The person's Marketplace clubs even while they are suspended: for filing a
 * report only (a suspension doesn't close reporting). Empty for an account
 * that isn't there or has no club with the Marketplace.
 */
export async function marketClubIdsDespiteSuspension(db: Db, playerId: number, env: Env = process.env): Promise<number[]> {
  if (!Number.isInteger(playerId)) return [];
  const { rows } = await db.query(
    `SELECT ARRAY(SELECT c::int FROM market_clubs_of(p.id) AS c) AS clubs FROM players p WHERE p.id = $1 AND p.deleted_at IS NULL`,
    [playerId],
  );
  return rows[0] ? allowed(rows[0].clubs, env) : [];
}

/** A display name as it is saved: cleaned, and refused unless publicNameAllowed (@luvallplay/core/marketplace). */
function checkName(raw: unknown): Result<string, "name_required" | "name_too_long" | "not_allowed"> {
  const name = cleanText(raw, MARKET_NAME_MAX);
  if (!name.ok) return err(name.code === "too_long" ? "name_too_long" : "name_required");
  // The listings' screens (look-alike letters, contact details, banned items), not the plain word screen: the name is public on every listing and question.
  if (!publicNameAllowed(name.text)) return err("not_allowed");
  return ok(name.text);
}

const member = (r: Record<string, unknown>): MarketMember => ({
  publicId: String(r.public_id),
  displayName: String(r.display_name),
  joinedAt: new Date(r.created_at as string | Date).toISOString(),
});

type Options = { env?: Env; newId?: () => string };

/**
 * Joins the Marketplace: 18+ (exactly `true`), the current rules, and a
 * display name (given, or the person's social one). Joining again keeps the
 * membership and records the rules accepted now; the name isn't asked again.
 */
export async function joinMarket(
  db: Db,
  playerId: number,
  input: { adultConfirmed: unknown; rulesVersion: unknown; displayName?: unknown },
  { env = process.env, newId = newPublicId }: Options = {},
): Promise<Result<MarketMember, JoinError>> {
  const access = await marketAccess(db, playerId, env);
  if (!access.ok) return err(access.code);
  if (input?.adultConfirmed !== true) return err("adult_required");
  if (input.rulesVersion !== MARKET_RULES_VERSION) return err("rules_outdated");
  const { rows: known } = await db.query(
    `SELECT mm.public_id, sp.display_name AS social_name FROM players p
     LEFT JOIN market_members mm ON mm.player_id = p.id
     LEFT JOIN social_profiles sp ON sp.player_id = p.id
     WHERE p.id = $1`,
    [playerId],
  );
  const already = known[0]?.public_id !== null && known[0]?.public_id !== undefined;
  let displayName = "";
  if (!already) {
    const given = input.displayName === undefined || input.displayName === null ? known[0]?.social_name : input.displayName;
    const name = checkName(given);
    if (!name.ok) return name;
    displayName = name.value;
  }
  // A public id is random; if it is somebody's already, draw again.
  for (let attempt = 0; ; attempt++) {
    try {
      const { rows } = await db.query(
        `INSERT INTO market_members (player_id, public_id, display_name, adult_confirmed_at, rules_version)
         VALUES ($1, $2, $3, now(), $4)
         ON CONFLICT (player_id) DO UPDATE SET rules_version = EXCLUDED.rules_version, updated_at = now()
         RETURNING public_id, display_name, created_at`,
        [playerId, newId(), already ? "-" : displayName, MARKET_RULES_VERSION],
      );
      return ok(member(rows[0]));
    } catch (e) {
      const clash = (e as { code?: string; constraint?: string }).code === "23505" && (e as { constraint?: string }).constraint === "market_members_public_id_key";
      if (!clash || attempt >= 4) throw e;
    }
  }
}

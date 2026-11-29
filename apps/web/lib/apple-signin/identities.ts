// Which account an Apple sign-in belongs to (table player_identities).
//
// The rules, in order:
// 1. Apple's `sub` already linked to a live account: that account. A link to
//    a deleted account is stale and goes.
// 2. Otherwise only an email Apple says is VERIFIED is used (verify.ts drops
//    any other): the account with exactly that email, or a new one made the
//    same way as an email-code sign-in (it joins the club of this site). An
//    Apple "Hide My Email" relay address is an address like any other: it
//    matches only an account that already has it, so an Apple ID that hides
//    its email gets its own account rather than someone else's.
// 3. No verified email and no link: refused ("apple_no_email").
// An account holds at most one Apple ID: an account already linked to a
// different one is refused ("apple_other_account").
//
// The name Apple sends only the first time is kept only where the account
// has none yet; the person's own edits always win.
//
// Platform-wide, like player_sessions: a person's Apple ID belongs to their
// account, not to a club. Every query goes through the person's id or
// Apple's id for them.
//
// Until migration player_identities has run, `identitiesReady` is false:
// Sign in with Apple is off and deleting an account doesn't look for links.
import { createHash } from "node:crypto";

export type Db = { query: (text: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[]; rowCount?: number | null }> };

let ready: { at: number; ok: boolean } | null = null;

/** Whether the table exists here (checked once, and again a minute after a "no"). */
export async function identitiesReady(db: Db, now = Date.now()): Promise<boolean> {
  if (ready && (ready.ok || now - ready.at < 60_000)) return ready.ok;
  const { rows } = await db.query(`SELECT to_regclass('public.player_identities') IS NOT NULL AS ok;`);
  ready = { at: now, ok: rows[0]?.ok === true };
  return ready.ok;
}

/** For tests. */
export function resetIdentitiesReady(): void {
  ready = null;
}

/**
 * Each identity token is used once. The token's hash is written to the
 * shared rate_limits store, keyed so nothing else can hit it; a second use
 * finds the row there. A database error throws: it never lets a token through.
 */
export async function claimToken(db: Db, token: string): Promise<boolean> {
  const key = createHash("sha256").update(`apple-identity-token-once:${token}`).digest("hex");
  const { rows } = await db.query(
    `INSERT INTO rate_limits (key_hash, count, reset_at) VALUES ($1, 1, NOW() + INTERVAL '1 day')
     ON CONFLICT (key_hash) DO NOTHING RETURNING 1 AS fresh;`,
    [key],
  );
  return rows.length === 1;
}

export type AppleSignInInput = { sub: string; email: string | null; aud: string };
export type AccountDeps = {
  /** The account for a verified email: the existing one, or a new one made as an email-code sign-in makes it. */
  accountForEmail(email: string): Promise<{ id: number; created: boolean }>;
};
export type Resolved =
  | { ok: true; playerId: number; how: "returning" | "linked" | "new" }
  | { ok: false; code: "apple_no_email" | "apple_other_account" };

async function linkedPlayer(db: Db, sub: string): Promise<number | null> {
  const { rows } = await db.query(
    `SELECT i.player_id FROM player_identities i JOIN players p ON p.id = i.player_id
     WHERE i.provider = 'apple' AND i.subject = $1 AND p.deleted_at IS NULL;`,
    [sub],
  );
  return rows[0] ? Number(rows[0].player_id) : null;
}

export async function resolveAppleAccount(db: Db, identity: AppleSignInInput, deps: AccountDeps): Promise<Resolved> {
  const known = await linkedPlayer(db, identity.sub);
  if (known) {
    await db.query(`UPDATE player_identities SET last_used_at = NOW(), client_id = $2 WHERE provider = 'apple' AND subject = $1;`, [identity.sub, identity.aud]);
    return { ok: true, playerId: known, how: "returning" };
  }
  // A link left behind by an account that no longer exists.
  await db.query(`DELETE FROM player_identities i USING players p WHERE p.id = i.player_id AND p.deleted_at IS NOT NULL AND i.provider = 'apple' AND i.subject = $1;`, [identity.sub]);

  if (!identity.email) return { ok: false, code: "apple_no_email" };
  const account = await deps.accountForEmail(identity.email);
  const inserted = await db.query(
    `INSERT INTO player_identities (player_id, provider, subject, client_id) VALUES ($1, 'apple', $2, $3)
     ON CONFLICT DO NOTHING RETURNING id;`,
    [account.id, identity.sub, identity.aud],
  );
  if (inserted.rows.length) return { ok: true, playerId: account.id, how: account.created ? "new" : "linked" };
  // Either this Apple ID was linked a moment ago (two taps at once), or the account holds another Apple ID.
  const now = await linkedPlayer(db, identity.sub);
  if (now === account.id) return { ok: true, playerId: account.id, how: "returning" };
  return { ok: false, code: "apple_other_account" };
}

const cleanName = (v: string | null | undefined) => (v ?? "").replace(/\s+/g, " ").trim().slice(0, 60);

/** Apple's name (sent the first time only), where the account has none. */
export async function fillNameFromApple(db: Db, playerId: number, givenName: string | null | undefined, familyName: string | null | undefined): Promise<void> {
  const first = cleanName(givenName);
  const last = cleanName(familyName);
  if (!first && !last) return;
  await db.query(
    `UPDATE players SET
       first_name = CASE WHEN first_name = '' AND last_name = '' THEN $2 ELSE first_name END,
       last_name = CASE WHEN first_name = '' AND last_name = '' THEN $3 ELSE last_name END
     WHERE id = $1 AND deleted_at IS NULL;`,
    [playerId, first, last],
  );
}

export async function saveRefreshToken(db: Db, playerId: number, sub: string, sealed: string): Promise<void> {
  await db.query(`UPDATE player_identities SET refresh_token_sealed = $3 WHERE player_id = $1 AND provider = 'apple' AND subject = $2;`, [playerId, sub, sealed]);
}

export type StoredIdentity = { subject: string; clientId: string; sealed: string | null };

/**
 * The account is being deleted: each Apple link is revoked with Apple (when
 * a refresh token is held) and removed. A revoke that fails is logged and the
 * link is removed all the same; nothing here stops the deletion.
 */
export async function forgetAppleIdentities(db: Db, playerId: number, revoke: (identity: StoredIdentity) => Promise<void>): Promise<number> {
  if (!(await identitiesReady(db))) return 0;
  const { rows } = await db.query(`SELECT subject, client_id, refresh_token_sealed FROM player_identities WHERE player_id = $1 AND provider = 'apple';`, [playerId]);
  for (const r of rows) {
    try {
      await revoke({ subject: String(r.subject), clientId: String(r.client_id), sealed: (r.refresh_token_sealed as string | null) ?? null });
    } catch (err) {
      console.error("[apple-signin] revoke failed:", err instanceof Error ? err.message : "unknown error");
    }
  }
  await db.query(`DELETE FROM player_identities WHERE player_id = $1;`, [playerId]);
  return rows.length;
}

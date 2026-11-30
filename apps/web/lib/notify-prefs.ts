// How a person is notified besides push: by email, and by messages in the
// app's Inbox (migration notify_channels). Account-wide, not per club.
//
// - No row means both are ON: email behaves exactly as it did before this
//   table existed, and a person who never opened the settings loses nothing.
// - Every function takes the signed-in person's id and touches only their row.
import type { Db } from "./push/devices";

export type NotifyChannels = { email: boolean; inapp: boolean };
export const NOTIFY_CHANNELS = ["email", "inapp"] as const;

export const DEFAULT_CHANNELS: NotifyChannels = { email: true, inapp: true };

/** The person's choices; anything never chosen is on. */
export async function getNotifyChannels(db: Db, playerId: number): Promise<NotifyChannels> {
  const { rows } = await db.query(`SELECT email, inapp FROM notify_channels WHERE player_id = $1`, [playerId]);
  const row = rows[0];
  return row ? { email: row.email !== false, inapp: row.inapp !== false } : { ...DEFAULT_CHANNELS };
}

/** Changes the channels named; the other stays as it is. Unknown names and non-booleans are refused. */
export async function setNotifyChannels(db: Db, playerId: number, changes: Record<string, unknown>): Promise<{ ok: true; channels: NotifyChannels } | { ok: false; code: "invalid" }> {
  const entries = Object.entries(changes);
  if (!entries.length || entries.some(([k, v]) => !(NOTIFY_CHANNELS as readonly string[]).includes(k) || typeof v !== "boolean")) return { ok: false, code: "invalid" };
  const email = typeof changes.email === "boolean" ? changes.email : null;
  const inapp = typeof changes.inapp === "boolean" ? changes.inapp : null;
  await db.query(
    `INSERT INTO notify_channels (player_id, email, inapp) VALUES ($1, COALESCE($2::boolean, true), COALESCE($3::boolean, true))
     ON CONFLICT (player_id) DO UPDATE
       SET email = COALESCE($2::boolean, notify_channels.email), inapp = COALESCE($3::boolean, notify_channels.inapp), updated_at = NOW()`,
    [playerId, email, inapp],
  );
  return { ok: true, channels: await getNotifyChannels(db, playerId) };
}

// One way to tell a player something: by the channels they chose.
//
//   in-app  a message in their "Notifications" thread (their Inbox)
//   push    the store app's notification, for the kinds they turned on
//   email   NOT sent here: each call site keeps sending its own email, and
//           asks this helper whether the person wants it (`email` in the result)
//
// Best effort and safe to call anywhere: it never throws, and a failure on one
// channel never stops another. Where the person has no account (a guest's
// booking) only email applies, as before. Outside production push is never
// sent (lib/side-effects.ts); the Inbox message is only a database row.
import type { NoticeType } from "@luvallplay/core/notices";
import { getNotifyChannels, DEFAULT_CHANNELS, type NotifyChannels } from "./notify-prefs";
import { addressesFor, type Db, type PushCategory } from "./push/devices";
import { fcmPushSender, type PushNotification, type PushSender } from "./push/fcm";
import { sideEffectAllowed } from "./side-effects";

export type NotifyKind = PushCategory;

export type NotifyInput = {
  kind: NotifyKind;
  clubName: string;
  /** One short line (the lock screen shows it; the Inbox shows it first). */
  title: string;
  body: string;
  /** A path inside the app that a tapped notification opens ("/inbox/12"). */
  path?: string;
  /**
   * What happened (packages/core/src/notices.ts). With it the phone's banner is
   * rich: `title` is its headline (not the club's name), the club's name is the
   * subtitle, `preview` (else `body`) is the text, and the app's own banner
   * gets the icon and colour. Without it the notice is the plain one: the
   * club's name over one line.
   */
  type?: NoticeType;
  /** The person behind it, by the name others see (a display name, never an email). */
  actor?: string;
  /** The words to show under the headline (a comment's start). Short: it is read on a lock screen. */
  preview?: string;
  /** Notices with the same group replace each other on the phone ("post:12"). */
  group?: string;
  /** A picture for the banner: an https address anyone may open. */
  image?: string;
  /** Add it to the Inbox's Notifications conversation too. Default true; false for chatty notices (kudos). */
  inapp?: boolean;
  /** Send the push too. Default true; false keeps a notice in the Inbox only (it needs no answer). */
  push?: boolean;
  /** The caller has already sent the email itself. Informational: nothing here depends on it. */
  emailDone?: boolean;
};

export type NotifyResult = {
  /** Whether the person wants email: the call site sends its email only when true. */
  email: boolean;
  /** A message was added to their Inbox. */
  inapp: boolean;
  /** Devices the push went to (0 when none, not wanted, not configured or not production). */
  push: number;
};

export type NotifyDeps = {
  db: Db;
  /** Adds the notice to the person's Notifications thread; false when there is no such person. */
  appendInApp: (playerId: number, text: string) => Promise<boolean>;
  /** Null when FCM isn't configured. */
  pushSender: () => PushSender | null;
  pushAllowed: () => boolean;
  env: Record<string, string | undefined>;
};

/** What the Inbox shows: the line, then the detail. */
export function inAppText(input: Pick<NotifyInput, "title" | "body"> & { path?: string }): string {
  const title = input.title.trim();
  const body = input.body.trim();
  const text = body && body !== title ? `${title}\n${body}` : title || body;
  // The place the notice is about, as a last line of its own (a path inside the app, no spaces): the app turns it into a tap.
  const path = input.path?.trim();
  return path && /^\/[^\s\\/][^\s\\]*$/.test(path) ? `${text}\n${path}` : text;
}

/** What the phone is given for a notice (see NotifyInput.type). */
export function pushContent(input: NotifyInput): { title: string; body: string } & Partial<Pick<PushNotification, "subtitle" | "kind" | "type" | "actor" | "group" | "image">> {
  if (!input.type) return { title: input.clubName, body: lockScreenLine(input.title) };
  return {
    title: lockScreenLine(input.title),
    body: lockScreenLine(input.preview?.trim() || input.body),
    subtitle: input.clubName,
    kind: input.kind,
    type: input.type,
    ...(input.actor ? { actor: input.actor } : {}),
    ...(input.group ? { group: input.group } : {}),
    ...(input.image ? { image: input.image } : {}),
  };
}

/** A push preview is short: it can be read by anyone holding the phone. */
function lockScreenLine(text: string): string {
  const t = text.replace(/\s+/g, " ").trim();
  return t.length > 120 ? `${t.slice(0, 117)}…` : t;
}

export function createNotifier(deps: NotifyDeps) {
  /** The app icon's count: the person's unread conversations (the Inbox's own count), or null when it can't be told. */
  async function unreadFor(playerId: number): Promise<number | null> {
    try {
      const { rows } = await deps.db.query(`SELECT count(*)::int AS n FROM message_threads WHERE player_id = $1 AND unread_for_player = TRUE`, [playerId]);
      return Number(rows[0]?.n ?? 0);
    } catch {
      return null;
    }
  }

  async function channelsOf(playerId: number): Promise<NotifyChannels> {
    try {
      return await getNotifyChannels(deps.db, playerId);
    } catch (err) {
      console.error("[notify] choices unreadable, using the defaults:", err instanceof Error ? err.message : "unknown error");
      return { ...DEFAULT_CHANNELS };
    }
  }

  /** Does the person want email? True for someone without an account, and whenever it can't be told. */
  async function emailAllowed(playerId: number | null | undefined): Promise<boolean> {
    if (!playerId) return true;
    return (await channelsOf(playerId)).email;
  }

  async function notifyPlayer(playerId: number | null | undefined, input: NotifyInput): Promise<NotifyResult> {
    const result: NotifyResult = { email: true, inapp: false, push: 0 };
    if (!playerId) return result;
    try {
      const channels = await channelsOf(playerId);
      result.email = channels.email;
      // A reply from the club is already a conversation in the Inbox: only push and email add to it.
      if (channels.inapp && input.kind !== "message" && input.inapp !== false) {
        try {
          result.inapp = await deps.appendInApp(playerId, inAppText(input));
        } catch (err) {
          console.error("[notify] inbox message failed:", err instanceof Error ? err.message : "unknown error");
        }
      }
      if (input.push !== false && deps.pushAllowed()) {
        try {
          const send = deps.pushSender();
          const tokens = send ? await addressesFor(deps.db, playerId, input.kind, deps.env) : [];
          if (send && tokens.length) {
            const badge = await unreadFor(playerId);
            const sent = await send({ tokens, ...pushContent(input), path: input.path, ...(badge !== null ? { badge: Math.max(badge, 1) } : {}) });
            if (sent.ok) result.push = tokens.length;
          }
        } catch (err) {
          console.error("[notify] push failed:", err instanceof Error ? err.message : "unknown error");
        }
      }
    } catch (err) {
      console.error("[notify] failed:", err instanceof Error ? err.message : "unknown error");
    }
    return result;
  }

  /** The account behind an email address (account emails are stored trimmed and lower-cased), or null. */
  async function playerIdForEmail(email: string): Promise<number | null> {
    try {
      const { rows } = await deps.db.query(`SELECT id FROM players WHERE email = $1 AND deleted_at IS NULL LIMIT 1`, [email.trim().toLowerCase()]);
      return rows[0] ? Number(rows[0].id) : null;
    } catch {
      return null;
    }
  }

  /** For rows that only hold an email (memberships, bookings): finds the account, then as notifyPlayer. */
  async function notifyByEmail(email: string, input: NotifyInput): Promise<NotifyResult> {
    return notifyPlayer(await playerIdForEmail(email), input);
  }

  return { notifyPlayer, notifyByEmail, emailAllowed, playerIdForEmail };
}

// The real thing, wired on first use (so importing this file touches no database).
let real: ReturnType<typeof createNotifier> | null = null;
async function notifier() {
  if (real) return real;
  const [{ db }, { appendNotification }, { forgetGoneAddresses }] = await Promise.all([import("./admin-access"), import("./messages-db"), import("./app-push")]);
  real = createNotifier({
    db,
    appendInApp: appendNotification,
    pushSender: () => fcmPushSender(process.env, { onGone: forgetGoneAddresses }),
    pushAllowed: () => sideEffectAllowed("push"),
    env: process.env,
  });
  return real;
}

/** Tells the player by the channels they chose (see the top of this file). Never throws. */
export async function notifyPlayer(playerId: number | null | undefined, input: NotifyInput): Promise<NotifyResult> {
  try {
    return await (await notifier()).notifyPlayer(playerId, input);
  } catch (err) {
    console.error("[notify] failed:", err instanceof Error ? err.message : "unknown error");
    return { email: true, inapp: false, push: 0 };
  }
}

/** As notifyPlayer, for a row that only has the person's email address. Never throws. */
export async function notifyPlayerByEmail(email: string, input: NotifyInput): Promise<NotifyResult> {
  try {
    return await (await notifier()).notifyByEmail(email, input);
  } catch (err) {
    console.error("[notify] failed:", err instanceof Error ? err.message : "unknown error");
    return { email: true, inapp: false, push: 0 };
  }
}

/** Does the person want email? True without an account and whenever it can't be told. Never throws. */
export async function emailAllowed(playerId: number | null | undefined): Promise<boolean> {
  try {
    return await (await notifier()).emailAllowed(playerId);
  } catch {
    return true;
  }
}

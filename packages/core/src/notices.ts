// What a notification is about, for the banner that shows it (the phone's
// banner and the app's own, apps/app/src/components/NoticeBanner.tsx).
//
// Two levels, on purpose:
//   kind  what the person switches on or off in Settings → "Tell me about"
//         (push_prefs.category). Few, and each is a promise to the person.
//   type  what actually happened. Many; each picks its icon and tone. Several
//         types can share one kind (a comment, kudos and a new follower are
//         all "social").
//
// ADDING A NOTIFICATION (a new feature that people should hear about, for
// example being tagged or mentioned): read docs/NOTIFICATIONS.md. The short
// version: add the type here, call notifyPlayer from the feature with that
// type, and only add a new kind when the person should be able to switch it
// off separately. tests/notice-registry.test.ts fails when the pieces drift.

/** What a person chooses between in Settings (push_prefs.category). */
export const PUSH_KINDS = ["challenge", "result", "message", "reminder", "roster", "payment", "social"] as const;
export type PushKind = (typeof PUSH_KINDS)[number];

/** How strongly a banner is coloured: the club's own colour, the warm accent, or kudos' coral. */
export type NoticeTone = "primary" | "accent" | "heart";

export const NOTICE_TYPES = {
  // The Arena, person to person (lib/arena-notify.ts): a singles (1v1) challenge sent to you and its answer, a
  // team-up request sent to you from your profile and its answer. Listed before "challenge" so a plain challenge
  // notice keeps the kind's own look (the app's lib/notice.ts: the last of a kind wins).
  challengeSingles: { kind: "challenge", icon: "oneVsOne", tone: "accent" },
  challengeAnswer: { kind: "challenge", icon: "check", tone: "primary" },
  pairRequest: { kind: "challenge", icon: "userPlus", tone: "accent" },
  pairAnswer: { kind: "challenge", icon: "check", tone: "primary" },
  // The pairs ladder (item 2.8, module polls): a pair invitation and its answer or end, a challenge to your pair and its answer or
  // cancellation. Listed before "challenge" so a plain challenge notice keeps the kind's own look.
  ladderPair: { kind: "challenge", icon: "userPlus", tone: "accent" },
  ladderChallenge: { kind: "challenge", icon: "rackets", tone: "accent" },
  challenge: { kind: "challenge", icon: "rackets", tone: "primary" },
  // Recorded game results (item 1.5, module polls): a score to confirm (to the other side), a score saved, it was confirmed
  // (validated), disputed, or withdrawn / voided. Listed before "result" so a plain result notice keeps the kind's own look.
  resultConfirm: { kind: "result", icon: "check", tone: "accent" },
  resultSaved: { kind: "result", icon: "trophy", tone: "primary" },
  resultValidated: { kind: "result", icon: "check", tone: "primary" },
  resultDisputed: { kind: "result", icon: "close", tone: "accent" },
  resultVoided: { kind: "result", icon: "close", tone: "accent" },
  // How a ladder challenge ended (item 2.8): played (who won, who moved, the bonus), lapsed (nobody answered) or expired (never played).
  // Listed before "result" so a plain result notice keeps the kind's own look.
  ladderResult: { kind: "result", icon: "trophy", tone: "primary" },
  result: { kind: "result", icon: "trophy", tone: "primary" },
  message: { kind: "message", icon: "message", tone: "primary" },
  reminder: { kind: "reminder", icon: "calendar", tone: "accent" },
  // Joining a club (item 1.2): a request for its admins, the answer for the person who asked. Listed before
  // "roster" so a plain roster notice keeps roster's own look (the app's lib/notice.ts: the last of a kind wins).
  join_request: { kind: "roster", icon: "userPlus", tone: "accent" },
  join_answer: { kind: "roster", icon: "check", tone: "primary" },
  // Open matches (item 1.6, module polls): a game needs players (to the club), someone joined, it filled, someone left, it was cancelled (to those in it).
  openMatch: { kind: "roster", icon: "people", tone: "accent" },
  openMatchJoined: { kind: "roster", icon: "userPlus", tone: "primary" },
  openMatchFull: { kind: "roster", icon: "check", tone: "primary" },
  openMatchLeft: { kind: "roster", icon: "people", tone: "accent" },
  openMatchCancelled: { kind: "roster", icon: "close", tone: "accent" },
  // A full game has a slot again (to the club members not in it; item 1.7).
  openMatchSlot: { kind: "roster", icon: "userPlus", tone: "accent" },
  // Rotating-partner nights (item 2.3, module round-robin): a round started (your court and partner, or "you sit out"), the night is over.
  rotationRound: { kind: "roster", icon: "rackets", tone: "accent" },
  rotationFinished: { kind: "roster", icon: "trophy", tone: "primary" },
  roster: { kind: "roster", icon: "calendar", tone: "accent" },
  // Memberships paid in cash (the club page's Membership tab): an ask to pay cash (to the club's owners and admins),
  // the club's answer (to the member), and a member changing or cancelling their membership (to the owners and admins,
  // Inbox only). Listed before "payment" so a plain payment notice keeps its own look (the last of a kind wins).
  cashRequest: { kind: "payment", icon: "card", tone: "accent" },
  cashConfirmed: { kind: "payment", icon: "check", tone: "primary" },
  cashRejected: { kind: "payment", icon: "close", tone: "accent" },
  membershipChange: { kind: "payment", icon: "info", tone: "primary" },
  payment: { kind: "payment", icon: "card", tone: "accent" },
  // Availability polls and lineups (module polls); all "roster": a time to play
  poll: { kind: "roster", icon: "calendar", tone: "accent" },
  pollClosed: { kind: "roster", icon: "check", tone: "primary" },
  lineup: { kind: "roster", icon: "rackets", tone: "primary" },
  spotOpened: { kind: "roster", icon: "bolt", tone: "accent" },
  // A moderator took down something of yours (build sheet item C7): your post or comment, a tag you wrote, or, for a
  // club's owners and admins, the club's cover. Inbox only (no push): it needs no answer. Listed before the other
  // Community types so the plain "social" kind keeps follow's look.
  moderated: { kind: "social", icon: "close", tone: "accent" },
  // A sale between two members (Marketplace v2, docs/design/marketplace-v2-backend/ratings-design.md): "did you get
  // it?" to the buyer when the seller marks the item sold, "rate how it went" to both once the trade is complete,
  // "you were rated" to the one rated, and "the buyer says it didn't happen" to the seller (Inbox only). The kind is
  // "social": the Marketplace is still a hidden module, and a switch of its own in Settings would show it to everyone.
  tradeConfirm: { kind: "social", icon: "bag", tone: "accent" },
  tradeRate: { kind: "social", icon: "star", tone: "primary" },
  tradeRated: { kind: "social", icon: "star", tone: "heart" },
  tradeDisputed: { kind: "social", icon: "info", tone: "accent" },
  // Community. A tag (build sheet item C5) is a social moment: the rally-coral tone, like kudos. Listed first so the
  // plain "social" kind keeps follow's look (the app's lib/notice.ts: the last of a kind wins).
  mention: { kind: "social", icon: "user", tone: "heart" },
  // A reply to your comment (build sheet item C6): a conversation with you in it, the comment's own look.
  reply: { kind: "social", icon: "comment", tone: "primary" },
  comment: { kind: "social", icon: "comment", tone: "primary" },
  kudos: { kind: "social", icon: "heart", tone: "heart" },
  follow: { kind: "social", icon: "userPlus", tone: "accent" },
} as const satisfies Record<string, { kind: PushKind; icon: string; tone: NoticeTone }>;

export type NoticeType = keyof typeof NOTICE_TYPES;

export const isNoticeType = (v: unknown): v is NoticeType => typeof v === "string" && Object.prototype.hasOwnProperty.call(NOTICE_TYPES, v);

/** The kinds that are ON for a person who has a phone registered but never chose (everything else starts off). */
export const PUSH_KINDS_DEFAULT_ON: readonly PushKind[] = ["social"];

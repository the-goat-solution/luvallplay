// The account: details, language, photo, privacy, data.
// The same for every club. The phone number has its own request (changing it
// drops its confirmation, which signing in by text relies on).
import { z } from "zod";
import { accountLangSchema, langSchema } from "./common.ts";

export const profileResponse = z.object({
  email: z.string(),
  firstName: z.string(),
  lastName: z.string(),
  /** What others see (leaderboard, photo credits). */
  displayName: z.string(),
  /** The person chose their own display name (else it follows their name). */
  customDisplayName: z.boolean(),
  /** The display name they get when they leave theirs empty. */
  defaultDisplayName: z.string(),
  /** What server-sent text is written in: en or vi (a Chinese account reads en). */
  lang: langSchema,
  /** The language the account chose, Chinese included (a new field: older apps read `lang`). */
  uiLang: accountLangSchema,
  phone: z.string().nullable(),
  phoneVerified: z.boolean(),
  avatarUrl: z.string().nullable(),
  leaderboardVisible: z.boolean(),
  /** On wider skill-rating boards (N1). Left out by an older server. */
  globalBoards: z.boolean().optional(),
});

export const detailsRequest = z.object({
  firstName: z.string().trim().min(1).max(60),
  lastName: z.string().trim().max(60),
  /** Empty or null: follow their name. */
  displayName: z.string().trim().max(40).nullish(),
});

/**
 * A bug or error report from inside the app. Platform staff are told. `kind`: "bug" (something doesn't work) or
 * "error" (a message or crash the person saw). The words are the person's; the build, system and screen are what the
 * app knows (the screen is a path, never a query string).
 */
export const bugReportRequest = z.object({
  kind: z.enum(["bug", "error"]),
  message: z.string().trim().min(5).max(2000),
  screen: z.string().trim().max(200).nullish(),
  build: z.string().trim().max(60).nullish(),
  platform: z.enum(["ios", "android", "web"]),
});

export const languageRequest = z.object({ lang: accountLangSchema });

/**
 * The person's mobile number, as the website's details form saves it: any
 * number that can be a real mobile (NZ numbers may be typed locally, "021 123
 * 4567"); empty or null removes it. A new number isn't confirmed (400
 * invalid_number: not a mobile number).
 */
export const phoneRequest = z.object({ phone: z.string().trim().max(30).nullable() });
export const phoneResponse = z.object({ ok: z.literal(true), phone: z.string().nullable(), phoneVerified: z.boolean() });

/**
 * "Show me on the leaderboard" and, from N1, "show me on wider skill-rating boards" (City, Country, World). Either or
 * both; turning the wider boards ON needs `adultConfirmed: true` (18 or over), turning them off never does.
 */
export const privacyRequest = z
  .object({ leaderboardVisible: z.boolean().optional(), globalBoards: z.boolean().optional(), adultConfirmed: z.boolean().optional() })
  .refine((b) => b.leaderboardVisible !== undefined || b.globalBoards !== undefined, { message: "Nothing to change." });

/** A square picture the app has already cut and shrunk (512 px), as a data URL. At most 2 MB of image. */
export const photoRequest = z.object({
  image: z.string().max(2_900_000).regex(/^data:image\/(jpeg|webp|png);base64,[A-Za-z0-9+/]+=*$/),
});
export const photoResponse = z.object({ ok: z.literal(true), url: z.string().nullable() });

/** Everything the club holds under this account (NZ Privacy Act 2020), as the website's "Download my data". */
export const exportResponse = z.record(z.string(), z.unknown());

/** "Club admin": a single-use link (about a minute) that opens the club's admin already signed in. */
export const adminHandoffResponse = z.object({
  url: z.string().url(),
  expiresInSeconds: z.number().int().positive(),
});

/** Deleting the account: the person types DELETE, as on the website. */
export const deleteAccountRequest = z.object({ confirm: z.literal("DELETE") });

// Push notifications (the store app). It is opt-in: every kind starts off.
/** The kinds a person chooses between: a challenge, a result to confirm, a message from the club, a play-day reminder, the roster, a payment problem, Community activity (comments, kudos, new followers). */
export const pushKindSchema = z.enum(["challenge", "result", "message", "reminder", "roster", "payment", "social"]);
const pushKinds = z.object({
  challenge: z.boolean(),
  result: z.boolean(),
  message: z.boolean(),
  reminder: z.boolean(),
  roster: z.boolean(),
  payment: z.boolean(),
  social: z.boolean(),
});
/** A device's push address as the phone gives it. It is stored sealed and never sent back. */
const pushAddress = z.string().regex(/^[A-Za-z0-9_:.\-]{32,4096}$/);

export const pushResponse = z.object({
  /** False where notifications can't be sent from (no key set): the app hides the switches. */
  available: z.boolean(),
  /** How many of the person's devices receive notifications. */
  devices: z.number().int().nonnegative(),
  kinds: pushKinds,
});
export const pushDeviceRequest = z.object({ token: pushAddress, platform: z.enum(["android", "ios"]) });
export const pushRemoveDeviceRequest = z.object({ token: pushAddress });
/** Only the kinds named change. */
export const pushKindsRequest = pushKinds.partial().strict().refine((v) => Object.keys(v).length > 0);
export const pushKindsResponse = z.object({ ok: z.literal(true), kinds: pushKinds });

// How a person is notified (account-wide). Email and in-app messages start on.
export const notifyChannels = z.object({ email: z.boolean(), inapp: z.boolean() });
export const notifyChannelsRequest = notifyChannels.partial().strict().refine((v) => Object.keys(v).length > 0);

// How the person plays (build sheet item 1.1: profile onboarding), per sport. Every answer may be empty: skipping
// never blocks anyone. The words are packages/core/src/player-profile.ts (a test keeps the two lists equal). Private
// to the person: no one else is ever sent these.
export const profileLevel = z.enum(["beginner", "improver", "intermediate", "advanced", "competitive"]);
export const profileSide = z.enum(["left", "right", "front", "back", "either"]);
/** The three answers apps released before Front and Back know: a response's `side` stays one of them (Front and Back read "either" there), and `sideChoice` carries the real one. */
export const profileSideV1 = z.enum(["left", "right", "either"]);
export const profileStyle = z.enum(["attacking", "defensive", "all_round", "net_player"]);
export const profileDiscipline = z.enum(["singles", "doubles", "mixed"]);
/** The sports with a scoring pack (packages/core/src/scoring/rules.ts). */
export const profileSport = z.enum(["badminton", "pickleball", "table-tennis", "squash", "volleyball", "tennis", "futsal", "football", "basketball"]);
export const playingProfile = z.object({
  sport: profileSport,
  level: profileLevel.nullable(),
  side: profileSideV1.nullable(),
  /** The answer as given, Front and Back included (new apps read this; `side` is for apps that don't know them). */
  sideChoice: profileSide.nullable().optional(),
  style: profileStyle.nullable(),
  discipline: profileDiscipline.nullable(),
});
/** What is saved for the sport: a missing answer is cleared. Anything else in the body is refused. */
export const playingProfileRequest = z
  .object({
    sport: profileSport,
    level: profileLevel.nullish(),
    side: profileSide.nullish(),
    style: profileStyle.nullish(),
    discipline: profileDiscipline.nullish(),
  })
  .strict();
export const playingResponse = z.object({ profiles: z.array(playingProfile) });

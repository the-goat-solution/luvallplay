// Clubs.
import { z } from "zod";

export const clubRoleSchema = z.enum(["owner", "admin", "coach", "member", "guest"]);

/** The semantic tokens of packages/ui, by name. Values are CSS colours or font stacks. */
export const themeTokensSchema = z.object({
  primary: z.string(),
  "on-primary": z.string(),
  accent: z.string(),
  "on-accent": z.string(),
  surface: z.string(),
  "surface-raised": z.string(),
  ink: z.string(),
  "ink-muted": z.string(),
  line: z.string(),
  "control-border": z.string(),
  focus: z.string(),
  danger: z.string(),
  "font-display": z.string(),
  "font-text": z.string(),
  /** Optional: when missing, the app derives them from the tokens above. */
  "primary-strong": z.string().optional(),
  "on-primary-strong": z.string().optional(),
  "surface-sunken": z.string().optional(),
  success: z.string().optional(),
});
export type ThemeTokens = z.infer<typeof themeTokensSchema>;

export const clubThemeSchema = z.object({
  /** A ready-made colour scheme id, or null for an imported brand. */
  scheme: z.string().nullable(),
  /** Rank art and other club artwork: "luvallplay" (the default set) or the club's own set id. */
  artSet: z.string(),
  logoUrl: z.string().nullable(),
  /** The club's cover (header) picture, set by a club admin in the admin portal. Absent when none. */
  coverUrl: z.string().nullable().optional(),
  /** What the cover shows, in the admin's words: the picture's alt text. Present with coverUrl. */
  coverAlt: z.string().nullable().optional(),
  light: themeTokensSchema,
  dark: themeTokensSchema,
  /** Files for the club's own font families, on its website (absolute addresses). */
  fonts: z.array(z.object({ family: z.string(), src: z.string(), weight: z.number().int(), style: z.enum(["normal", "italic"]) })).optional(),
});

/** A club the signed-in person belongs to. */
export const clubSummarySchema = z.object({
  slug: z.string(),
  name: z.string(),
  role: clubRoleSchema,
  /** The club's own switch for this person: a disabled member sees the club but can't use it. */
  status: z.enum(["active", "disabled"]),
  region: z.string(),
  /** Where this club's API lives (its region's base URL, ending in /api/v1/app). */
  apiBase: z.string(),
  /** This person runs the club: its admin tools (who can join, requests, cash payments) and the "Club admin" button. */
  canOpenAdmin: z.boolean(),
  /**
   * Whether the website's admin opens for this club from this server (the "Club admin" button). False for another club
   * a server serves only through the app (several clubs per deployment): its admin tools are in the app. Absent from an
   * older server: as `canOpenAdmin`.
   */
  webAdmin: z.boolean().optional(),
  /** The club's look, so it shows even where its own config can't be read (absent from an older server). */
  theme: clubThemeSchema.optional(),
});
export const clubsResponse = z.object({ clubs: z.array(clubSummarySchema) });

// The club directory (the app's Clubs tab, "find a club"): the clubs that
// chose to be listed publicly. Nothing here names a person or a member list.
export const DIRECTORY_MAX_LIMIT = 30;
export const directoryQuery = z.object({
  /** Words in the club's name or city (any case, accents or not). */
  q: z.string().max(80).optional(),
  limit: z.coerce.number<number>().int().min(1).max(DIRECTORY_MAX_LIMIT).optional(),
  /** The previous answer's `nextCursor`, as it was. */
  cursor: z.string().max(200).optional(),
});
export const directoryClubSchema = z.object({
  slug: z.string(),
  name: z.string(),
  /** An https address, or null when the club has no public logo. */
  logoUrl: z.string().nullable(),
  sports: z.array(z.string()),
  city: z.string().nullable(),
  /** Rounded down to a multiple of 5; null for a club with fewer than 5 members (or when it can't be counted). */
  memberCount: z.number().int().nullable(),
  /** Where the club plays, from its public listing: both or neither (absent from an older server). */
  latitude: z.number().min(-90).max(90).nullable().optional(),
  longitude: z.number().min(-180).max(180).nullable().optional(),
  /** The club's look, for its card, row and pin (absent from an older server). */
  theme: clubThemeSchema.optional(),
  /** The club's country, two capital letters (ISO 3166-1), so "NZ" or "New Zealand" finds it (absent from an older server). */
  country: z.string().regex(/^[A-Z]{2}$/).nullable().optional(),
  /**
   * Where this club's API lives (ending in /api/v1/app) when the server that answered can say: the club is served there
   * (its own club, or any club of its region once it serves several). Null or absent: ask the app's own API host.
   */
  apiBase: z.string().nullable().optional(),
});
export const directoryResponse = z.object({
  clubs: z.array(directoryClubSchema),
  nextCursor: z.string().nullable(),
});

const termsSchema = z.object({
  pointsName: z.string(),
  visionName: z.string(),
  alphaName: z.string(),
  silverName: z.string(),
  /** Optional: what the club calls a player, players and a pair. */
  playerName: z.string().optional(),
  playersName: z.string().optional(),
  pairName: z.string().optional(),
});

/**
 * Everything the app needs to dress itself as a club and to know what the
 * club has switched on. Public: an invite link applies the club's look
 * before anyone signs in, so nothing here is private.
 */
export const clubConfigResponse = z.object({
  club: z.object({
    slug: z.string(),
    name: z.string(),
    country: z.string(),
    region: z.string(),
    timezone: z.string(),
    /** ISO 4217. Amounts are integer minor units. */
    currency: z.string(),
    /** Decimal places of the currency (NZD 2, VND 0). */
    currencyExponent: z.number().int(),
    languages: z.array(z.string()),
    paymentMode: z.enum(["free", "offline", "online"]),
    sports: z.array(z.string()),
    /** The club's website, for what the app doesn't do yet (opened in the browser). Null when it has none. */
    webUrl: z.string().nullable().optional(),
    /** The card provider's public key for this club's payments (Stripe publishable key), when it takes cards. */
    stripeKey: z.string().nullable().optional(),
  }),
  apiBase: z.string(),
  /** Ids of the modules that are on. Screens of a module that isn't listed disappear. */
  modules: z.array(z.string()),
  theme: clubThemeSchema,
  /** The club's own words, with a language's own wording where it differs. */
  terms: termsSchema.extend({ localized: z.record(z.string(), termsSchema.partial()) }),
  settings: z.object({
    playDays: z.object({
      bookingWindowDays: z.number().int(),
      bookingCutoffHour: z.number().int(),
    }),
    memberships: z.object({
      days: z.array(z.string()),
    }),
    donations: z.object({ minAmount: z.number().int(), maxAmount: z.number().int() }),
  }),
});
export type ClubConfigResponse = z.infer<typeof clubConfigResponse>;

export const clubParams = z.object({
  club: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/).max(63),
});

// Joining a club (build sheet item 1.2): a club is public (anyone joins, the
// default), request (an owner or admin approves) or private (invite link
// only). The rules are packages/core/src/club-join.ts; these are only the
// shapes on the wire.
export const clubPrivacySchema = z.enum(["public", "request", "private"]);
/** The code in a club's invite link (/c/<club>?invite=<code>). */
const inviteCode = z.string().max(64);

export const clubJoinStateQuery = z.object({ invite: inviteCode.optional() });

export const clubJoinStateResponse = z.object({
  privacy: clubPrivacySchema,
  /**
   * What the club's invite offers this person: they're in; join (a public
   * club, or any club through its invite link); ask to join (a request
   * club); their request waits; invite only (a private club without its
   * link); or they can't (switched off by the club, or suspended).
   */
  action: z.enum(["member", "join", "request", "pending", "invite_only", "blocked"]),
  /** Their open request (action "pending"), else null. */
  request: z.object({ message: z.string().nullable(), createdAt: z.string() }).nullable(),
  /** An owner or admin of the club: may decide requests and set the level. */
  canManage: z.boolean(),
});

/** Join (a public club, or with the invite link's code), or ask to join a request club (with an optional note). */
export const clubJoinRequest = z.object({
  invite: inviteCode.optional(),
  message: z.string().max(1000).optional(),
});

export const clubJoinRequestParams = clubParams.extend({ id: z.coerce.number<number>().int().positive().max(2147483647) });

export const clubJoinDecideRequest = z.object({ decision: z.enum(["approve", "decline"]) });

export const clubJoinSettingsRequest = z.object({
  privacy: clubPrivacySchema.optional(),
  /** Replace the invite link's code: the old link stops working. */
  newInviteLink: z.boolean().optional(),
});

/** What an owner or admin sees: the level, the invite link, and the open requests (oldest first). */
export const clubJoinAdminResponse = z.object({
  privacy: clubPrivacySchema,
  /** The app's path of the club's invite link, with its code when it has one ("/c/<club>?invite=<code>"). */
  invitePath: z.string(),
  requests: z.array(z.object({
    id: z.number().int(),
    /** The name members see (a display name, never an email). */
    name: z.string(),
    message: z.string().nullable(),
    createdAt: z.string(),
  })),
});

// Where the club plays (its hall): set by an owner or admin in the app, read by its members (the club page's
// "Where"). Stored with the club's public listing (tenants.theme.directory: the same latitude and longitude the
// club search's map already reads), so it is never about a person.
export const clubPlaceSchema = z.object({
  /** The address as the admin confirmed it (the geocoder's words, or their own). */
  address: z.string().trim().min(1).max(200),
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
});
export const clubPlaceResponse = z.object({
  /** Null when the club has no place set. */
  place: clubPlaceSchema.nullable(),
  /** An owner or admin of the club (a platform admin counts): may set or clear the place. */
  canEdit: z.boolean(),
});
/** Set the place, or clear it (null). */
export const clubPlaceRequest = z.object({ place: clubPlaceSchema.nullable() });
/** Words of an address to look up (owners and admins only). */
export const clubPlaceSearchQuery = z.object({ q: z.string().trim().min(3).max(120) });
export const clubPlaceSearchResponse = z.object({
  /** At most 5 matches, best first. Empty when nothing matches. */
  results: z.array(clubPlaceSchema),
});

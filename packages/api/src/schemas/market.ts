// The Marketplace (Marketplace plan, Task 4): sport gear between players.
// Players list items, others ask in public, a buyer commits, the seller
// confirms, and only then do those two get each other's email address. No
// messages and no payments on the platform.
//
// Every `market.*` endpoint answers 404 module_off to someone without the
// Marketplace (no club of theirs has it on), whatever is sent, and 403
// suspended to someone suspended from it (`market.me` tells them instead).
// Anything the person can't see answers exactly as an id nobody has: 404
// not_found. People are shown by a marketplace display name and a public id,
// never by their real name, account id or email (until `market.contact`).
import { z } from "zod";

const MAX_ROW_ID = 9007199254740991;
const MAX_INT = 2147483647;

/** A listing's (or a question's, a commitment's, a notice's) number in the path. */
export const marketIdParams = z.object({ id: z.coerce.number<number>().int().positive().max(MAX_ROW_ID) });
/** The club a listing photo is for travels in the path (the store's handshake has no room for it). */
export const marketPhotoParams = z.object({ clubId: z.coerce.number<number>().int().positive().max(MAX_INT) });

/** How a member is shown, to others and to themselves. */
export const marketMember = z.object({ publicId: z.string(), displayName: z.string(), joinedAt: z.string() });

/** A club where the person has the Marketplace: where they can list, in its currency and sports. */
export const marketClub = z.object({ id: z.number().int(), slug: z.string(), name: z.string(), currency: z.string(), sports: z.array(z.string()) });

export const marketMeResponse = z.object({
  /** "suspended": the person may not use the Marketplace for now; nothing else answers them but 403 suspended. */
  access: z.enum(["on", "suspended"]),
  /** Null until they join (18+, the marketplace rules). */
  member: marketMember.nullable(),
  /** The marketplace rules' current version, sent back when joining. */
  rulesVersion: z.string(),
  /** False: not joined, or joined under older rules (join again to accept the current ones). */
  rulesCurrent: z.boolean(),
  clubs: z.array(marketClub),
  /** Lengths in characters (after spaces are tidied); prices in minor units of the club's currency. */
  limits: z.object({
    title: z.array(z.number().int()),
    description: z.number().int(),
    photos: z.array(z.number().int()),
    priceMax: z.number().int(),
    activePerSeller: z.number().int(),
    question: z.number().int(),
    answer: z.number().int(),
    questionsPerDay: z.number().int(),
    days: z.number().int(),
    renewals: z.number().int(),
    displayName: z.number().int(),
  }),
  categories: z.array(z.string()),
  conditions: z.array(z.string()),
  /**
   * How the app uploads a listing photo to the photo store (market.photoUpload): with a client token
   * or a presigned URL, as the store is set up; null when no store is connected (no new photos).
   * Left out by older servers.
   */
  uploadMode: z.enum(["token", "presigned"]).nullable().optional(),
  /**
   * Luvallplay's published safety contact (the SAFETY_CONTACT_EMAIL setting), shown in Settings, as social.me
   * gives it. Left out when the deployment hasn't set one address, and by older servers.
   */
  safetyContact: z.string().optional(),
});

/**
 * Joining, and accepting a new version of the rules (join again). The
 * display name may be left out when the person has a Social one. Refusals:
 * 400 adult_required, name_required, name_too_long, not_allowed; 409
 * rules_outdated (fetch market.me and show the new rules).
 */
export const marketJoinRequest = z.object({
  /** "I'm 18 or over." Must be true. */
  adultConfirmed: z.boolean(),
  rulesVersion: z.string().max(40),
  displayName: z.string().max(400).optional(),
});
export const marketJoinResponse = z.object({ member: marketMember });

/** A listing in a list: price first, then title, then town. `club` is the "Club" badge of a club's own listing. */
export const marketListingCard = z.object({
  id: z.number().int(),
  title: z.string(),
  /** Minor units of `currency`; 0 is "Free". */
  priceMinor: z.number().int(),
  currency: z.string(),
  city: z.string().nullable(),
  sport: z.string(),
  /** racquets, shoes, clothing, bags, balls_shuttles, strings_grips, training, other. */
  category: z.string(),
  /** new, like_new, good, fair. */
  condition: z.string(),
  photoUrl: z.string().nullable(),
  club: z.object({ name: z.string() }).nullable(),
  createdAt: z.string(),
});

const commitState = z.enum(["requested", "confirmed", "declined", "withdrawn", "released"]);

/** One listing, as this person sees it. */
export const marketListing = marketListingCard.extend({
  description: z.string(),
  /**
   * Only the seller ever sees a photo that isn't "approved" ("Waiting for a photo check"). `id`: the photo's
   * id, given to the seller of a player's own listing only (send it back in market.update's photoIds to keep it).
   */
  photos: z.array(z.object({ id: z.number().int().optional(), position: z.number().int(), url: z.string().nullable(), state: z.enum(["approved", "waiting", "gone"]) })),
  /** What a buyer commits to: send it back with market.commit. */
  termsVersion: z.number().int(),
  expiresAt: z.string(),
  /** A player's listing: who sells it. Null for a club's listing (`club` names the club). */
  seller: z.object({ publicId: z.string(), displayName: z.string() }).nullable(),
  /** A player's listing: show "Luvallplay doesn't check sellers or items…". */
  unverified: z.boolean(),
  mine: z.boolean(),
  /** Only for the seller. */
  own: z
    .object({
      status: z.enum(["active", "committed", "sold", "expired", "removed"]),
      renewals: z.number().int(),
      hidden: z.boolean(),
      photoCheck: z.enum(["approved", "waiting", "refused"]),
      /** The listing's club: an edit's new photos are uploaded for it (market.photoUpload, market.photoAdd). */
      clubId: z.number().int().optional(),
    })
    .nullable(),
  /** A buyer is confirmed (or it sold): nobody else can commit. */
  reserved: z.boolean(),
  /** The person's own commitment to buy it, if they made one. Null for the seller. */
  commitment: z.object({ id: z.number().int(), state: commitState, termsVersion: z.number().int() }).nullable(),
});
export const marketListingResponse = z.object({ listing: marketListing });

/** Browse: active listings in the person's clubs, newest first. Send the previous answer's `next` back as both values. */
export const marketBrowseQuery = z.object({
  sport: z.string().max(40).optional(),
  category: z.string().max(40).optional(),
  /** Words in the title or description (accents or not; words under 3 letters are left out). */
  text: z.string().max(400).optional(),
  city: z.string().max(100).optional(),
  before: z.string().max(40).optional(),
  beforeId: z.coerce.number<number>().int().positive().max(MAX_ROW_ID).optional(),
});
export const marketBrowseResponse = z.object({
  listings: z.array(marketListingCard),
  next: z.object({ before: z.string(), beforeId: z.number().int() }).nullable(),
});

/**
 * A new listing, from one of the person's Marketplace clubs (in its currency
 * and one of its sports). The price is in minor units: the app parses what
 * was typed with the club's country pack. Photos are registered first with
 * market.photoAdd. Refusals: 400 title_required, title_too_long,
 * description_too_long, price_invalid, category_invalid, condition_invalid,
 * sport_invalid, photos_required, too_many_photos, banned_item, not_allowed,
 * city_invalid, invalid; 403 not_member (not joined under the current rules,
 * or not a club of theirs); 404 photo_not_found; 409 too_many_active (20).
 */
export const marketCreateRequest = z.object({
  clubId: z.number().int().positive().max(MAX_INT),
  title: z.string().max(400),
  description: z.string().max(10000).optional(),
  priceMinor: z.number(),
  category: z.string().max(40),
  condition: z.string().max(40),
  sport: z.string().max(40),
  /** A town or city, never an address. */
  city: z.string().max(100).nullable().optional(),
  photoIds: z.array(z.number().int().positive().max(MAX_INT)).max(12),
});

/**
 * A change to the person's own listing: only these fields, each optional
 * (anything else is 400 bad_request). A change to the title, description,
 * price, condition or photos makes new terms and withdraws waiting buyers.
 * Refusals as for a new listing, and 404 not_found; 409 committed (a buyer
 * is confirmed: release them first).
 */
export const marketUpdateRequest = z
  .object({
    title: z.string().max(400),
    description: z.string().max(10000),
    priceMinor: z.number(),
    category: z.string().max(40),
    condition: z.string().max(40),
    sport: z.string().max(40),
    city: z.string().max(100).nullable(),
    photoIds: z.array(z.number().int().positive().max(MAX_INT)).max(12),
  })
  .partial()
  .strict();

/** A commitment on the seller's own listing, the buyer by marketplace name and public id. */
export const marketSellerCommitment = z.object({
  id: z.number().int(),
  listingId: z.number().int(),
  state: commitState,
  termsVersion: z.number().int(),
  createdAt: z.string(),
  buyer: z.object({ publicId: z.string(), displayName: z.string() }),
  /** False: the listing's terms changed after this buyer committed; they can't be confirmed. */
  currentTerms: z.boolean(),
});
/** The person's own listings (all but those they removed), newest first, with open commitments and unanswered questions. */
export const marketMineResponse = z.object({
  listings: z.array(marketListing.extend({ commitments: z.array(marketSellerCommitment), unanswered: z.number().int() })),
});

export const marketQuestion = z.object({
  id: z.number().int(),
  asker: z.object({ publicId: z.string(), displayName: z.string() }),
  body: z.string(),
  answer: z.string().nullable(),
  answeredAt: z.string().nullable(),
  /** "held" and "hidden" only ever on the person's own. */
  state: z.enum(["visible", "held", "hidden"]),
  createdAt: z.string(),
  mine: z.boolean(),
});
export const marketQuestionsResponse = z.object({ questions: z.array(marketQuestion) });
/**
 * A public question on someone else's listing, or the seller's answer.
 * Refusals: 400 required, too_long, not_allowed, own_listing; 403
 * not_member; 404 not_found; 409 already_answered; 429 rate_limited (20 a day).
 */
export const marketTextRequest = z.object({ body: z.string().max(3000) });
export const marketQuestionResponse = z.object({ question: marketQuestion });

/**
 * "I want to buy", on the terms the person saw, agreeing that if the seller
 * accepts, the two get each other's email address. Refusals: 400
 * consent_required, own_listing; 403 not_member; 404 not_found; 409
 * not_active, terms_changed, already (once per listing, ever),
 * too_many_open (10).
 */
export const marketCommitRequest = z.object({
  termsVersion: z.number().int().positive().max(MAX_INT),
  /** Must be true. */
  consentToShareEmail: z.boolean(),
});
export const marketCommitment = z.object({ id: z.number().int(), listingId: z.number().int(), state: commitState, termsVersion: z.number().int(), createdAt: z.string() });
export const marketCommitResponse = z.object({ commitment: marketCommitment });

/**
 * The other person's login email, for the seller and the buyer they
 * confirmed only (404 not_found for anyone else). The app builds the
 * mailto: link itself, each part encoded. Every answer is logged.
 */
export const marketContactResponse = z.object({ email: z.string(), subject: z.string(), name: z.string() });

/** In-app notices: ids and a kind only; the title while the listing can be shown. */
export const marketNotice = z.object({
  id: z.number().int(),
  /** wants_to_buy, confirmed, answered, terms_changed. */
  kind: z.string(),
  listingId: z.number().int(),
  title: z.string().nullable(),
  createdAt: z.string(),
  read: z.boolean(),
});
export const marketNoticesResponse = z.object({ notices: z.array(marketNotice) });

/** The photo store's upload handshake, only into market-photos/<you>/, at most 20 a day. */
export const marketPhotoUploadRequest = z.record(z.string(), z.unknown());
export const marketPhotoUploadResponse = z.record(z.string(), z.unknown());
/** The one uploaded file, checked before it can go in a listing. */
export const marketPhotoAddRequest = z.object({
  url: z.string().url().max(500),
  width: z.number().int().positive().max(20000).nullable(),
  height: z.number().int().positive().max(20000).nullable(),
  bytes: z.number().int().nonnegative().max(100 * 1024 * 1024),
});
/** "needs_review": a listing with it waits out of browse until an admin looks; "rejected": it can't be used. */
export const marketPhotoAddResponse = z.object({ id: z.number().int(), status: z.enum(["approved", "needs_review", "rejected"]) });

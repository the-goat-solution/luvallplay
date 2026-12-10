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
    /** A rating's comment, in characters. Left out by older servers, as the next three are. */
    ratingComment: z.number().int().optional(),
    /** Days the buyer has to confirm or dispute a sale before it counts as received. */
    tradeConfirmDays: z.number().int().optional(),
    /** Days after a trade is complete during which the two may rate each other. */
    tradeRatingDays: z.number().int().optional(),
    /** Hours a rating's writer may still change it (while the other hasn't rated). */
    ratingEditHours: z.number().int().optional(),
    /** The longest search text read (market.browse `text`). */
    search: z.number().int().optional(),
  }),
  categories: z.array(z.string()),
  conditions: z.array(z.string()),
  /** How an item can get to its buyer: delivery, pickup, meetup. Left out by older servers. */
  deliveryOptions: z.array(z.string()).optional(),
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

/** How many ratings and their average (one decimal; null with none), with how many of each star (index 0: one star). */
export const marketRatingSummary = z.object({ count: z.number().int(), average: z.number().nullable(), distribution: z.array(z.number().int()) });
/** A member's public trade reputation: as a seller, as a buyer, and both together. Published, visible ratings only. */
export const marketMemberRatings = z.object({ asSeller: marketRatingSummary, asBuyer: marketRatingSummary, overall: marketRatingSummary });

/**
 * Who sells a player's listing: the marketplace name and public id (open market.member with it), and their
 * reputation AS A SELLER in short. On market.listing also the whole summary (`ratings`) and when they joined.
 */
export const marketSeller = z.object({
  publicId: z.string(),
  displayName: z.string(),
  /** Left out by older servers. */
  rating: z.object({ average: z.number().nullable(), count: z.number().int() }).optional(),
  ratings: marketMemberRatings.optional(),
  joinedAt: z.string().optional(),
});

/** A photo file with its size in pixels (null when unknown). */
const marketCover = z.object({ url: z.string(), width: z.number().int().nullable(), height: z.number().int().nullable() });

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
  /** The cover (the first photo) with its size: the same file as `photoUrl`. Left out by older servers, as the next four are. */
  cover: marketCover.nullable().optional(),
  /** How many photos this person can see on it (1 to 10). */
  photoCount: z.number().int().optional(),
  /** How the item gets to its buyer, in this order: delivery, pickup, meetup. Never empty. */
  deliveryOptions: z.array(z.enum(["delivery", "pickup", "meetup"])).optional(),
  /** A player's listing: who sells it. Null for a club's listing (`club` names the club). */
  seller: marketSeller.nullable().optional(),
  /** Only in a search (market.browse with `text`): what this listing matched on, for highlighting. */
  matched: z.array(z.enum(["title", "description", "city", "price"])).optional(),
  club: z.object({ name: z.string() }).nullable(),
  createdAt: z.string(),
});

const commitState = z.enum(["requested", "confirmed", "declined", "withdrawn", "released"]);

/** The person's own rating of the other person in a trade. */
export const marketMyRating = z.object({
  id: z.number().int(),
  stars: z.number().int(),
  comment: z.string().nullable(),
  createdAt: z.string(),
  editedAt: z.string().nullable(),
  /** Until when market.tradeRateEdit still works; null once it doesn't (published, taken down, or the time is up). */
  editableUntil: z.string().nullable(),
  /** Whether the other person, and everyone, can see it yet (both rated, or the window shut). */
  published: z.boolean(),
  /** "hidden": a moderator took it down. */
  state: z.enum(["visible", "hidden"]),
});

/**
 * A sale between two members, as one of them sees it. It starts when the seller marks a listing sold to the buyer
 * they confirmed, and is `completed` when the buyer says they received it, or by itself at `confirmBy`.
 * Only a completed trade can be rated, until `ratingClosesAt`, by each of the two once.
 */
export const marketTrade = z.object({
  id: z.number().int(),
  /** Null once the listing is gone or a moderator took it down. */
  listing: z.object({ id: z.number().int(), title: z.string(), priceMinor: z.number().int(), currency: z.string(), cover: marketCover.nullable() }).nullable(),
  /** The person's own side. */
  role: z.enum(["seller", "buyer"]),
  /** The other person; null when their account is gone or the two are in a block. */
  other: z.object({ publicId: z.string(), displayName: z.string() }).nullable(),
  status: z.enum(["awaiting_buyer", "completed", "disputed", "cancelled"]),
  soldAt: z.string(),
  confirmBy: z.string(),
  completedAt: z.string().nullable(),
  /** "buyer": they said they received it; "auto": nobody said anything for the confirm days. */
  completedBy: z.enum(["buyer", "auto"]).nullable(),
  disputedAt: z.string().nullable(),
  ratingClosesAt: z.string().nullable(),
  /** What the person can do now: market.tradeConfirm, market.tradeDispute (the buyer), market.tradeRate (either). */
  canConfirm: z.boolean(),
  canDispute: z.boolean(),
  canRate: z.boolean(),
  myRating: marketMyRating.nullable(),
  /** The other person has rated; what they said stays unseen until both have rated or the window shuts. */
  theirRated: z.boolean(),
  theirRating: z.object({ id: z.number().int(), stars: z.number().int(), comment: z.string().nullable(), createdAt: z.string() }).nullable(),
});
export const marketTradeResponse = z.object({ trade: marketTrade });
/** The person's trades, newest sale first (at most 50); cancelled ones are left out. */
export const marketTradesResponse = z.object({ trades: z.array(marketTrade) });
/** market.sold: `trade` is the trade the sale opened (a confirmed buyer on a player's listing), else null. Left out by older servers. */
export const marketSoldResponse = z.object({ ok: z.literal(true), trade: marketTrade.nullable().optional() });

/**
 * A rating of the other person: 1 to 5 whole stars and an optional comment (at most 300 characters; no phone
 * number, email, link or handle). Refusals: 400 stars_invalid, too_long, not_allowed; 403 not_member; 404
 * not_found; 409 not_open (not complete yet, the window shut, or the listing was taken down), already_rated
 * (market.tradeRate), not_editable (market.tradeRateEdit).
 */
export const marketRatingRequest = z.object({ stars: z.number(), comment: z.string().max(3000).nullable().optional() });

/** One listing, as this person sees it. */
export const marketListing = marketListingCard.extend({
  description: z.string(),
  /**
   * Only the seller ever sees a photo that isn't "approved" ("Waiting for a photo check"). `id`: the photo's
   * id, given to the seller of a player's own listing only (send it back in market.update's photoIds to keep it).
   */
  photos: z.array(
    z.object({
      id: z.number().int().optional(),
      position: z.number().int(),
      /** The full-size file (at most 1600 px on its long side). */
      url: z.string().nullable(),
      /** Its size in pixels, for laying out and zooming before it loads. Left out by older servers; null when unknown. */
      width: z.number().int().nullable().optional(),
      height: z.number().int().nullable().optional(),
      state: z.enum(["approved", "waiting", "gone"]),
    }),
  ),
  /** What a buyer commits to: send it back with market.commit. */
  termsVersion: z.number().int(),
  expiresAt: z.string(),
  /** A player's listing: who sells it, here with the whole reputation. Null for a club's listing (`club` names the club). */
  seller: marketSeller.nullable(),
  /** The person's own trade on this listing (they sold it, or it was sold to them); null otherwise. Left out by older servers. */
  trade: marketTrade.nullable().optional(),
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
  /**
   * The one search field: words (in the title, the description or the town; accents or not; words under 3
   * letters are left out) and a price in the listing's own currency: "50" or "$50" (50.00 to 50.99), "50-100",
   * "under 100", "<100", "over 20", ">20". Only the first 100 characters are read.
   */
  text: z.string().max(400).optional(),
  city: z.string().max(100).optional(),
  /** Only this member's listings (their marketplace public id). Someone the person can't see gives an empty page. */
  seller: z.string().max(40).optional(),
  before: z.string().max(40).optional(),
  beforeId: z.coerce.number<number>().int().positive().max(MAX_ROW_ID).optional(),
});
const marketCursor = z.object({ before: z.string(), beforeId: z.number().int() });
export const marketBrowseResponse = z.object({
  listings: z.array(marketListingCard),
  next: marketCursor.nullable(),
  /**
   * How `text` was read: the words searched, and the price asked in major units of each listing's own currency
   * (min and max, either may be null). Null when no text was sent or nothing in it could be searched. Left out by
   * older servers.
   */
  search: z.object({ words: z.array(z.string()), price: z.object({ min: z.number().nullable(), max: z.number().nullable() }).nullable() }).nullable().optional(),
});

/**
 * A new listing, from one of the person's Marketplace clubs (in its currency
 * and one of its sports). The price is in minor units: the app parses what
 * was typed with the club's country pack. Photos are registered first with
 * market.photoAdd. Refusals: 400 title_required, title_too_long,
 * description_too_long, price_invalid, category_invalid, condition_invalid,
 * sport_invalid, photos_required, too_many_photos (10), delivery_required,
 * delivery_invalid, banned_item, not_allowed, city_invalid, invalid; 403 not_member (not joined under the current rules,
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
  /** 1 to 10, in the order shown: the first is the cover. */
  photoIds: z.array(z.number().int().positive().max(MAX_INT)).max(12),
  /**
   * How the item gets to its buyer: any of "delivery", "pickup", "meetup", at least one. Left out (an older
   * app): pickup and meetup.
   */
  deliveryOptions: z.array(z.string().max(20)).max(6).optional(),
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
    /** Taking an option away makes new terms (waiting buyers are withdrawn); adding one doesn't. */
    deliveryOptions: z.array(z.string().max(20)).max(6),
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

/** A member's marketplace public id in the path: 12 letters and digits. */
export const marketMemberParams = z.object({ publicId: z.string().regex(/^[0-9A-Za-z]{12}$/) });

/**
 * A member's public Marketplace profile: someone in one of the person's Marketplace clubs (or themselves). 404
 * not_found for anyone else: no such member, suspended, deleted, or in a block with the person either way.
 */
export const marketMemberResponse = z.object({
  member: marketMember,
  /** The person's own profile. */
  mine: z.boolean(),
  ratings: marketMemberRatings,
  /** Trades that are complete, as a seller and as a buyer. */
  completedTrades: z.object({ asSeller: z.number().int(), asBuyer: z.number().int() }),
  /** Their listings in browse, newest first: the first page. More: market.browse with `seller` and `next`. */
  listings: z.array(marketListingCard),
  next: marketCursor.nullable(),
});

/** One published rating of a member. Never the listing, the price or the writer's public id. */
export const marketPublicRating = z.object({
  id: z.number().int(),
  stars: z.number().int(),
  comment: z.string().nullable(),
  /** The side the member was on: rated as a seller (by their buyer) or as a buyer (by their seller). */
  as: z.enum(["seller", "buyer"]),
  /** The writer's first name and initial ("Linh T."); null for a former member or one this person isn't shown. */
  by: z.string().nullable(),
  /** When it was published. */
  at: z.string(),
});
/** `as`: only ratings they got as a seller, or as a buyer. Paged as browse is. */
export const marketMemberRatingsQuery = z.object({
  as: z.enum(["seller", "buyer"]).optional(),
  before: z.string().max(40).optional(),
  beforeId: z.coerce.number<number>().int().positive().max(MAX_ROW_ID).optional(),
});
export const marketMemberRatingsResponse = z.object({ ratings: z.array(marketPublicRating), next: marketCursor.nullable() });

const marketMyListing = marketListing.extend({ commitments: z.array(marketSellerCommitment), unanswered: z.number().int() });
/**
 * "My profile": the person's own listings by where they stand (each newest first; a sold one carries its
 * `trade`), with their own reputation. `member` is null until they join.
 */
export const marketProfileResponse = z.object({
  member: marketMember.nullable(),
  ratings: marketMemberRatings,
  completedTrades: z.object({ asSeller: z.number().int(), asBuyer: z.number().int() }),
  listings: z.object({ active: z.array(marketMyListing), committed: z.array(marketMyListing), sold: z.array(marketMyListing), expired: z.array(marketMyListing) }),
  counts: z.object({ active: z.number().int(), committed: z.number().int(), sold: z.number().int(), expired: z.number().int() }),
});

// Social (Social plan, Task 5): an adults-only profile, follows, a feed of
// posts, comments and kudos. People are named by a display name and a random
// public id, never by their real name or account id.
//
// Every `social.*` endpoint answers 404 module_off to someone without Social
// (no club of theirs has it on), whatever is sent, and 403 suspended to
// someone suspended from it (`social.me` tells them instead). Anything the
// person can't see answers exactly as an id nobody has: 404 not_found.
import { z } from "zod";

const MAX_ROW_ID = 9007199254740991;

/** A person's public id: 12 letters and digits. */
export const socialPublicId = z.string().regex(/^[0-9A-Za-z]{12}$/);
/** Who sees a person's posts: people in their clubs, or their followers too. */
export const socialVisibility = z.enum(["club", "everyone"]);

/** The person's own profile. `avatarUrl` is the profile picture the leaderboard shows (checked at upload), only while the person shows on the leaderboard; otherwise null and the app draws initials. */
export const socialProfile = z.object({
  publicId: z.string(),
  displayName: z.string(),
  bio: z.string().nullable(),
  visibility: socialVisibility,
  avatarUrl: z.string().nullable(),
  joinedAt: z.string(),
});

/** A club where the person has Social: where they can post. */
export const socialClub = z.object({ id: z.number().int(), slug: z.string(), name: z.string() });

export const socialMeResponse = z.object({
  /** "suspended": the person may not use Social for now; nothing else answers them but 403 suspended. */
  access: z.enum(["on", "suspended"]),
  /** Null until they join. */
  profile: socialProfile.nullable(),
  /** The community rules' current version, sent back when joining. */
  rulesVersion: z.string(),
  /** False: they joined under older rules and must accept the current ones (join again). */
  rulesCurrent: z.boolean(),
  clubs: z.array(socialClub),
  /** Lengths, in characters, after spaces are tidied. */
  /** `photos`: the most photos one post may carry (the carousel, C8). Older servers leave it out: one. */
  limits: z.object({ displayName: z.number().int(), bio: z.number().int(), post: z.number().int(), comment: z.number().int(), reportDetails: z.number().int(), photos: z.number().int().optional() }),
  /** How a post's photo is uploaded ("token" or "presigned", as photos.list's uploadMode), or null when no photo store is connected: no photos in posts then. Older servers leave it out. */
  photoUpload: z.enum(["token", "presigned"]).nullable().optional(),
  /**
   * Luvallplay's published safety contact (the SAFETY_CONTACT_EMAIL setting),
   * shown in Settings. Left out when the deployment hasn't set one address.
   */
  safetyContact: z.string().optional(),
  /**
   * Whose posts and comments this person may take down from the app as a moderator (C7): `everywhere` for a
   * Luvallplay moderator, else the clubs (by slug) they are an owner or admin of with its review queue open. Left out
   * for everyone else. The server checks again on every take-down.
   */
  moderates: z.object({ everywhere: z.boolean(), clubs: z.array(z.string()) }).optional(),
});

/**
 * Joining (and accepting a new version of the rules: join again). Refusals:
 * 400 adult_required, name_required, name_too_long, bio_too_long,
 * not_allowed; 409 rules_outdated (fetch social.me and show the new rules).
 */
export const socialJoinRequest = z.object({
  displayName: z.string().max(400),
  bio: z.string().max(4000).nullable().optional(),
  visibility: socialVisibility,
  /** "I'm 18 or over." Must be true. */
  adultConfirmed: z.boolean(),
  rulesVersion: z.string().max(40),
});
/** Only the fields sent change; `bio: null` removes it. Refusals as for joining, and 409 not_joined. */
export const socialUpdateRequest = z.object({
  displayName: z.string().max(400).optional(),
  bio: z.string().max(4000).nullable().optional(),
  visibility: socialVisibility.optional(),
});
export const socialProfileResponse = z.object({ profile: socialProfile });

export const socialPersonParams = z.object({ id: socialPublicId });
/** Someone's profile as the person asking sees it. `visibility` is only told to its owner. */
export const socialPerson = z.object({
  publicId: z.string(),
  displayName: z.string(),
  initials: z.string(),
  bio: z.string().nullable(),
  avatarUrl: z.string().nullable(),
  joinedAt: z.string(),
  followers: z.number().int(),
  following: z.number().int(),
  mine: z.boolean(),
  followedByMe: z.boolean(),
  visibility: socialVisibility.nullable(),
  /**
   * Their Marketplace public id (market.member, market.browse `seller`), when the person asking has the
   * Marketplace and may see them there; null otherwise (not a member, no Marketplace, suspended, blocked).
   * Left out by older servers.
   */
  marketPublicId: z.string().nullable().optional(),
});
export const socialPersonResponse = z.object({ profile: socialPerson });

/** A page of the feed: send the previous answer's `next` back as both values. Both or neither. */
export const socialPageQuery = z.object({
  before: z.string().max(40).optional(),
  beforeId: z.coerce.number<number>().int().positive().max(MAX_ROW_ID).optional(),
});
/**
 * Who can see a post (Community): "club", the members of the post's club (as
 * every post before), or "everyone" on Luvallplay with Community. Only words
 * and photos can be shared with everyone; automatic posts stay in their club.
 */
export const socialPostVisibility = z.enum(["club", "everyone"]);
/**
 * The feed's page. `scope`: "all" (left out) is the person's clubs, the
 * people they follow, their own, and posts shared with everyone from every
 * club; "club" is only the posts in their own clubs' spaces ("My club").
 * `club` narrows it to posts in some clubs' spaces: a club slug, or several
 * separated by commas (Home's Community card, filtered to the club). It only
 * narrows: a club where the person has no Social gives an empty page, the
 * same as a club with no posts.
 */
export const socialFeedQuery = socialPageQuery.extend({
  club: z.string().max(400).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*(?:,[a-z0-9]+(?:-[a-z0-9]+)*)*$/).optional(),
  scope: z.enum(["all", "club"]).optional(),
});
/**
 * A post's or a comment's author. `profile: false` (posts only): their
 * profile isn't open to this person (shared with everyone by someone whose
 * profile is for their own clubs), so show the name without a link. Left
 * out: it is open. Older servers never send it.
 */
const socialAuthor = z.object({ publicId: z.string(), displayName: z.string(), avatarUrl: z.string().nullable(), profile: z.literal(false).optional() });
/**
 * A person tagged in a post's or comment's words (Community tags). The words carry the tag as the token
 * "@{<publicId>}"; the app draws it as this person's display name (read by the server now, never from the words),
 * linked to their profile. A token with no entry here is not a person this reader can see: draw it as plain "@someone".
 * Only a person the reader may see is listed (an unlisted one tells the reader nothing). `mine`: the reader's own
 * tag, which they may take off (social.removePostTag, social.removeCommentTag).
 */
export const socialTag = z.object({ publicId: z.string(), displayName: z.string(), mine: z.literal(true).optional() });
/**
 * A link preview (build sheet C8c): the card for the first https link in a post's words. Plain text only (draw it
 * as text, never as markup). `url` is the link to open (https; tracking parameters and the fragment taken off),
 * `host` its host as the card shows it (no "www."; an international name only in its own letters when they can't
 * pass for another's, else its xn-- form), `siteName` the site's own name or null, `title` the page's title. No
 * image: the app shows its own link mark. Open it outside the app, with no referrer.
 */
export const socialLinkPreview = z.object({ url: z.string(), host: z.string(), siteName: z.string().nullable(), title: z.string() });
/** One photo of a post as it is shown: the checked file and its size (null when unknown). */
export const socialShownPhoto = z.object({ url: z.string(), width: z.number().int().nullable(), height: z.number().int().nullable() });
export const socialPost = z.object({
  id: z.number().int(),
  kind: z.enum(["match", "rank_up", "photo", "text"]),
  /** "held" and "hidden" only ever on the person's own posts. */
  state: z.enum(["visible", "held", "hidden"]),
  author: socialAuthor,
  club: z.object({ slug: z.string(), name: z.string() }),
  /** Who can see it. Older servers leave it out: read that as "club". */
  visibility: socialPostVisibility.optional(),
  body: z.string().nullable(),
  /** A match post. Each person by display name, or null: someone this person can't see ("a pair from …"). */
  match: z.object({ partner: z.string().nullable(), opponents: z.array(z.string().nullable()), score: z.string().nullable(), won: z.boolean() }).optional(),
  /** A rank-up post: the rank's place on the ladder. */
  rankIndex: z.number().int().optional(),
  /** The first photo this person may see; an app that shows one photo shows this one. */
  photoUrl: z.string().optional(),
  photoWidth: z.number().int().nullable().optional(),
  photoHeight: z.number().int().nullable().optional(),
  /**
   * Every photo this person may see, in the author's order, when there are two or more (the carousel, C8); `photoUrl`
   * is its first. Only approved photos: one still waiting for a check, refused or taken down is never listed. Left out:
   * one photo or none (or an older server).
   */
  photos: z.array(socialShownPhoto).max(6).optional(),
  /** On the person's own post: how many of its photos are still waiting for the image check or an admin. Left out: none. */
  photosWaiting: z.number().int().optional(),
  kudos: z.number().int(),
  kudosByMe: z.boolean(),
  /** Up to two other people (display names, the newest first) who gave kudos that count for this reader, for the line under the post. Left out: none (or an older server). */
  kudosBy: z.array(z.string()).max(2).optional(),
  /** The reader's own reaction (C8a), when they gave one: a socialReaction word. Plain text so a newer type never breaks an older app; unknown words read as kudos. `kudos` is the total of every type. */
  myReaction: z.string().optional(),
  /** How many of each type count for this reader (only types given). Left out: none, or an older server (all kudos). */
  reactions: z.record(z.string(), z.number().int()).optional(),
  comments: z.number().int(),
  createdAt: z.string(),
  mine: z.boolean(),
  /** Its author changed the words after posting (C6). Left out: never (or an older server). */
  edited: z.literal(true).optional(),
  /** The people tagged in its words that this person may see. Left out: none (or an older server). */
  tags: z.array(socialTag).optional(),
  /** The preview of the link in its words (C8c). Only on a visible post. Left out: none (or an older server). */
  link: socialLinkPreview.optional(),
});
/** One post (social.getPost), as the feed shows it. */
export const socialOnePostResponse = z.object({ post: socialPost });
export const socialFeedResponse = z.object({
  posts: z.array(socialPost),
  next: z.object({ before: z.string(), beforeId: z.number().int() }).nullable(),
});

/**
 * A post in one of the person's Social clubs: words, a photo registered with
 * social.photoAdd, or both. `visibility` is who can see it: "club" (left
 * out) or "everyone". The words may tag people as "@{<publicId>}" (at most 10, only people the person may tag; see
 * social.tagSearch). Refusals: 400 required, too_long, not_allowed, tag_invalid, too_many_tags;
 * 403 not_member (not a club of theirs with Social, or the club banned
 * them); 404 photo_not_found; 409 not_joined; 429 rate_limited (10 a day).
 * A "held" post is seen only by its author until a moderator looks, whoever
 * it is for.
 */
export const socialPostRequest = z.object({
  clubId: z.number().int().positive().max(2147483647),
  body: z.string().max(5000).nullable().optional(),
  photoId: z.number().int().positive().max(2147483647).nullable().optional(),
  /**
   * Several photos (the carousel, C8): 1 to 6 ids from social.photoAdd, in the order they are shown, each once. With
   * `photoId` too, it must be this list's first (send both so an older server still gets the first photo). A post is
   * held only while none of its photos is approved; otherwise it is shown with the approved ones. 400 invalid for a
   * list that breaks these rules; 404 photo_not_found when any photo can't be used.
   */
  photoIds: z.array(z.number().int().positive().max(2147483647)).max(6).nullable().optional(),
  visibility: socialPostVisibility.optional(),
  /** false: the author removed the preview of the link in the words before posting (C8c). Left out: a preview, when the link has one. */
  linkPreview: z.boolean().optional(),
});
export const socialCreatedPost = z.object({
  id: z.number().int(),
  kind: z.enum(["text", "photo"]),
  state: z.enum(["visible", "held"]),
  /** Older servers leave it out: read that as "club". */
  visibility: socialPostVisibility.optional(),
  createdAt: z.string(),
});
export const socialCreatedPostResponse = z.object({ post: socialCreatedPost });
export const socialPostParams = z.object({ id: z.coerce.number<number>().int().positive().max(MAX_ROW_ID) });

export const socialComment = z.object({
  id: z.number().int(),
  author: socialAuthor,
  body: z.string(),
  state: z.enum(["visible", "held", "hidden"]),
  createdAt: z.string(),
  mine: z.boolean(),
  /**
   * Replies, one level deep (C6). `parentId`: the top-level comment this hangs under; `replyToId`: the comment it
   * answers (the top-level one, or another reply). Both left out for a comment on the post itself. A reply whose
   * parent is not in the list (it was deleted, held, hidden, or is by someone this person has blocked) is drawn under
   * "this comment was removed", so the thread keeps its shape.
   */
  parentId: z.number().int().optional(),
  replyToId: z.number().int().optional(),
  /** Its author changed the words after writing them. Left out: never (or an older server). */
  edited: z.literal(true).optional(),
  /** The people tagged in its words that this person may see. Left out: none (or an older server). */
  tags: z.array(socialTag).optional(),
});
export const socialCommentsResponse = z.object({ comments: z.array(socialComment) });
/** Refusals: 400 required, too_long, not_allowed, tag_invalid (a tag names someone the person may not tag, or no one), too_many_tags (more than 10); 404 not_found; 409 not_joined; 429 rate_limited. */
export const socialCommentRequest = z
  .object({
    body: z.string().max(3000),
    /** A reply: the comment on the SAME post that this answers (a reply to a reply hangs under the same top-level one). Left out: a comment on the post. 404 not_found for one the person can't read. */
    parentId: z.number().int().positive().max(MAX_ROW_ID).optional(),
  })
  .strict();
export const socialCommentResponse = z.object({ comment: socialComment });
/**
 * Change the words of the person's OWN post or comment (build sheet C6): only the words, nothing else can be sent. The
 * same checks as a new one (400 required, too_long, not_allowed, tag_invalid, too_many_tags); 404 not_found for anyone
 * else's, one taken down, and an id nobody has; 409 not_joined, rules_outdated. A photo post's words may be emptied.
 * Answers the post / comment as it is now (with "edited" on it).
 */
/**
 * `linkPreview` (C8c): false removes the preview of the link in the words; true brings back one removed before. Left
 * out: the same link keeps what it has, a new link gets a new preview.
 */
export const socialEditPostRequest = z.object({ body: z.string().max(5000), linkPreview: z.boolean().optional() }).strict();
/**
 * The composer's preview of the link the person is writing (C8c): the first https link in their words, as typed.
 * The server fetches it (public hosts only, 3 s, 512 KB, the page's <head> only) or answers from its cache.
 * `preview: null`: this link has none (not one that gets previews, no title, not reachable, or too many fetches);
 * the same answer whatever the reason.
 */
export const socialLinkPreviewRequest = z.object({ url: z.string().min(1).max(2048) }).strict();
export const socialLinkPreviewResponse = z.object({ preview: socialLinkPreview.nullable() });
export const socialEditCommentRequest = z.object({ body: z.string().max(3000) }).strict();
/**
 * The "@" box (social.tagSearch): people the person may tag, by the letters they typed. Say where the words are
 * going: `postId`, a comment on that post; or `clubId` (and `visibility`, "club" when left out), a new post in that club.
 * Neither (or both), or letters that aren't a name: 400 bad_request. Everything the person may not see, tag or find is
 * simply not in the list: there is no way to tell it from someone who does not exist. At most 8, each by public id and
 * display name.
 */
export const socialTagSearchQuery = z.object({
  q: z.string().min(1).max(80),
  clubId: z.coerce.number<number>().int().positive().max(2147483647).optional(),
  postId: z.coerce.number<number>().int().positive().max(MAX_ROW_ID).optional(),
  visibility: socialPostVisibility.optional(),
});
export const socialTagSearchResponse = z.object({ people: z.array(socialTag.omit({ mine: true })) });
/**
 * Reaction types (build sheet C8a), in the picker's order; kudos first and the default. The words are
 * REACTIONS in packages/core/src/social/reactions.ts (a test keeps the two lists equal). Add at the end, never rename.
 */
export const socialReaction = z.enum(["kudos", "well_played", "fire", "brilliant", "funny"]);
/** Giving a reaction (PUT): `reaction` left out (an older app, a plain tap) gives kudos, or keeps the type already given. */
export const socialKudosRequest = z.object({ reaction: socialReaction.optional() });
export const socialKudosResponse = z.object({
  kudos: z.number().int(),
  kudosByMe: z.boolean(),
  /** As on a post (socialPost): the reader's own type, and the count of each type given. */
  myReaction: z.string().optional(),
  reactions: z.record(z.string(), z.number().int()).optional(),
});
/**
 * Who gave kudos to a post (the list behind "Anna, Ben and 3 others"): the person's own first (`mine`), then the
 * newest, at most 100 of `total`. Only kudos that count for this reader are listed, so `total` is the number under
 * the post. `profile: false`: that person's profile isn't open to this reader, so show the name without a link.
 */
export const socialKudosPerson = z.object({
  publicId: z.string(), displayName: z.string(), avatarUrl: z.string().nullable(), mine: z.literal(true).optional(), profile: z.literal(false).optional(),
  /** Which reaction they gave (C8a): a socialReaction word, plain text so a newer type never breaks an older app. Left out: kudos (an older server). */
  reaction: z.string().optional(),
});
export const socialKudosListResponse = z.object({ people: z.array(socialKudosPerson), total: z.number().int() });

/** A post's photo: the club it is for travels in the path (the store's handshake has no room for it). */
export const socialPhotoParams = z.object({ clubId: z.coerce.number<number>().int().positive().max(2147483647) });
export const socialPhotoUploadRequest = z.record(z.string(), z.unknown());
export const socialPhotoUploadResponse = z.record(z.string(), z.unknown());
/** The one uploaded file (social-photos/<you>/…), checked before it can go in a post. */
export const socialPhotoAddRequest = z.object({
  url: z.string().url().max(500),
  width: z.number().int().positive().max(20000).nullable(),
  height: z.number().int().positive().max(20000).nullable(),
  bytes: z.number().int().nonnegative().max(100 * 1024 * 1024),
});
/** "needs_review": a post with it is held until an admin looks; "rejected": it can't be used. */
export const socialPhotoAddResponse = z.object({ id: z.number().int(), status: z.enum(["approved", "needs_review", "rejected"]) });

/**
 * A club's weekly recap post (build sheet item 2.5): a system post by the club,
 * one per club and ISO week, read for the club page. People are named for the
 * person asking only (the profile gate: a block, a suspension or a deleted
 * account takes the name, and the game or line it is in, out of what they see);
 * ids never travel. `recap` is null when the club has none, or when the person
 * has no Community in the club.
 */
export const socialRecapParams = z.object({ clubId: z.coerce.number<number>().int().positive().max(2147483647) });
export const socialRecapPerson = z.object({ name: z.string(), you: z.boolean() });
export const socialRecapResponse = z.object({
  recap: z
    .object({
      /** The Monday and the Sunday of the week, YYYY-MM-DD, the club's own calendar. */
      weekStart: z.string(),
      weekEnd: z.string(),
      postedAt: z.string(),
      /** Validated games that counted this week. */
      matches: z.number().int(),
      /** The biggest upsets (at most 3): the winners' chance beforehand, whole percent. */
      notable: z.array(z.object({ winners: z.array(socialRecapPerson), losers: z.array(socialRecapPerson), chance: z.number().int() })),
      /** The largest rating gains (at most 3), on whole points. */
      movers: z.array(socialRecapPerson.extend({ before: z.number().int(), after: z.number().int(), change: z.number().int() })),
      /** The largest rise in place on the club's board. */
      climb: socialRecapPerson.extend({ from: z.number().int(), to: z.number().int(), places: z.number().int() }).nullable(),
      /** The club's open availability poll when the recap was made. */
      poll: z.object({ id: z.number().int(), title: z.string() }).nullable(),
    })
    .nullable(),
});

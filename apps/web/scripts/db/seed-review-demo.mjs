// The store review demo (Social plan, Task 9): a made-up club with Social on,
// the account App Review and Play's reviewers sign in with, and a feed that
// already holds posts, comments, kudos and match results, so a reviewer can
// reach every part of Social with no other person around. Repeatable:
// running it again changes nothing (except to remake a demo account a
// reviewer deleted, see below).
//
//   node --import ./tests/register.mjs scripts/db/seed-review-demo.mjs [options]
//
//   (no option)                 dry run: prints what it would make, writes nothing
//   --apply                     writes it, in one transaction
//   --demo-email <email>        the demo account's address (default
//                               app.reviewer@review.example). It must not belong to
//                               an account already: the seed never takes one over
//   --with-marketplace          also seeds the Marketplace (below) and prints its
//                               switch. OFF by default: the Marketplace is hidden
//                               in the store build, and a review demo must not
//                               put it live. Only for a deployment where the
//                               owner has decided to show it
//   --remove                    dry run of taking away everything the seed made
//   --remove --apply            takes it away, with whatever the reviewers left in
//                               it (their posts, comments, kudos, blocks, reports)
//   --production-ok-step-11-live  as in seed-five-foxes.mjs (production only once
//                               Phase 3 step 11 is live, and the owner approves)
//
// docs/plans/store/social-review-notes.md says which deployment this is for and
// what the owner sets there.
//
// SAFETY. The same rules as scripts/db/seed-five-foxes.mjs (it shares that
// script's checks, runOnCopy): dry run by default; exit 2, nothing written,
// when the target looks like production (VERCEL_ENV=production, the known
// production endpoint, PRODUCTION_DATABASE_HOSTS unset or naming this host),
// or when the database has no copy marker (player_settings 'database_copy');
// production only with TENANT_SCOPE=enforce, APP_DATABASE_URL and
// --production-ok-step-11-live, after the owner approves. Nothing that sends
// is called and nothing is written to a table that queues messages.
//
// WHAT IT MAKES (found again through the marker, club_settings 'seed.review-demo'):
//   - the club "Luvallplay Demo Club" (slug review-demo), Wellington, NZ;
//     scheme "ocean-drive"; contact hello@review.example; the free plan; one
//     module row per module, with Social and Moderation ON for this club only
//     (no other club's rows are touched); Tuesday and Thursday play days, the
//     last 3 weeks and the next 6;
//   - 8 made-up members on @review.example (.example is reserved: nothing can
//     be delivered there), never signed in, no phone; an owner and an admin;
//     7 of them in Social (18+ confirmed, the current rules), the 8th not (so
//     a match post names "and partner", as it does for a real player without
//     a profile);
//   - the Arena: 4 doubles pairs and 3 completed games with real scores;
//   - Social: a match post for each side of each game (as
//     lib/social/auto-posts.ts writes them), a rank-up, three text posts,
//     comments and kudos;
//   - ONLY WITH --with-marketplace: the Marketplace (its module row on for
//     this club; marker "market", added to a club seeded without it on the
//     next --apply --with-marketplace): five made-up members
//     joined, a listing each ("Yonex Astrox 88D, 4U, restrung in October",
//     "Court shoes, size 42, worn twice", a bag, shuttles, overgrips), the
//     club's own listing with the Club badge, and a public question with the
//     seller's answer. Dated from the day the Marketplace part was made; a
//     listing lasts 30 days, so reseed (--remove --apply, then --apply) within
//     about three weeks of a review. Photos are rows only: approved listing
//     photos holding a flat drawing as a data: URL (no file anywhere; the app
//     shows only https photos, so it shows its picture placeholder);
//   - the demo account (--demo-email): a member of this club with an active
//     quarterly membership, never signed in, and NOT in Social, so the
//     reviewer goes through Join (18+ and the community rules) as anyone does,
//     and the same for the Marketplace when it is seeded (18+ and its rules).
//     If a reviewer deleted it (Settings → Delete account), the next --apply
//     makes a new one with the same address; --remove takes away both.
//
// HOW THE REVIEWER SIGNS IN. The app signs in by a code sent by email
// (lib/player-auth.ts). There is no fixed code or review bypass in the code:
// build plan §4.3 ("2.1 Completeness") asks for one, but it is a production
// sign-in setting and the owner's decision. Until it exists, the demo address
// must be one the owner can read, and the owner gives App Review the code
// another way (see the review notes). This script sends nothing either way.
//
// The deployment also needs SOCIAL_PILOT_TENANTS (lib/juniors/switch-rule.ts):
// the script prints the value, the demo club's id added to the list it is
// given. MARKET_PILOT_TENANTS is printed only with --with-marketplace:
// setting it opens the Marketplace on that deployment.
import { MODULES } from "@luvallplay/modules";
import { isValidGameScore } from "@luvallplay/core/ranks";
import { COMMUNITY_RULES_VERSION } from "@luvallplay/core/social";
import { newPublicId } from "../../lib/social/public-id.ts";
import { pilotClubs } from "../../lib/juniors/switch-rule.ts";
import {
  Exit, addDays, at, canon, clubTables, insert, marketCounts, marketListing, marketQuestion, marketplaceOn, moduleRow, nzToday, onOrBefore, plusMinutes, printCounts,
  removeMarket, runOnCopy, writeMarketListing, writeMarketMember, writeMarketQuestion,
} from "./seed-five-foxes.mjs";

export const SLUG = "review-demo";
export const DOMAIN = "review.example";
export const MARKER_KEY = "seed.review-demo";
export const DEFAULT_DEMO_EMAIL = `app.reviewer@${DOMAIN}`;
const CLUB_NAME = "Luvallplay Demo Club";
const VENUE = "Kilbirnie Recreation Centre, Wellington";

// first, last, role, has a social profile, bio, who sees the profile
const PEOPLE = [
  ["Grace", "Ngata", "owner", true, "Club captain. Front court, every Tuesday.", "everyone"],
  ["Tom", "Walsh", "admin", true, null, "club"],
  ["Mei", "Chen", "member", true, "Drop shots and long rallies.", "club"],
  ["Sione", "Tupou", "member", true, "Big smash, bigger laugh.", "everyone"],
  ["Priya", "Shah", "member", true, null, "club"],
  ["Liam", "Brown", "member", true, "Back on court after ten years off.", "club"],
  ["Aroha", "King", "member", true, null, "club"],
  ["Ben", "Park", "member", false, null, "club"],
];
const PAIRS = [[0, 2, "Net Gains"], [3, 4, null], [5, 6, "Drop Shots"], [1, 7, null]];
// posting pair, accepting pair, scores: one game on each of the last three play days.
const GAMES = [[0, 1, 21, 17], [2, 3, 19, 21], [0, 2, 21, 15]];
const TEXT_POSTS = [
  [0, -12, "Welcome to everyone who joined this month! Tuesday and Thursday nights from 7 pm. Shuttles provided, bring indoor shoes."],
  [4, -3, "Anyone keen for doubles drills before club night on Thursday?"],
  [6, -1, "Left a blue water bottle at the hall on Tuesday. Has anyone seen it?"],
];
const RANK_UP = { who: 2, index: 2 };
// post key, commenter, words
const COMMENTS = [["text:0", 3, "See you Tuesday!"], ["text:4", 2, "Count me in."], ["match:2:posting", 4, "Great game, that last rally!"], ["match:2:posting", 5, "Rematch next week?"]];

// The Marketplace. key, seller (a person above), title, description, price (cents), category, condition, town, photos (drawings), days before the market date.
const LISTINGS = [
  ["racquet", 2, "Yonex Astrox 88D, 4U, restrung in October", "Restrung at 24 lbs in October. A small chip on the top of the frame that doesn't affect play. Comes with a full-length cover.", 12000, "racquets", "good", "Wellington", ["racquet", "racquet2"], 5],
  ["shoes", 5, "Court shoes, size 42, worn twice", "Bought the wrong size and only wore them twice, indoors. Non-marking soles, box included.", 6000, "shoes", "like_new", "Lower Hutt", ["shoes"], 3],
  ["bag", 4, "Racquet bag, holds 6, black and red", "Two zip sections and a shoe pocket. Some wear on the strap.", 3500, "bags", "good", "Porirua", ["bag"], 8],
  ["shuttles", 3, "Feather shuttles, 2 tubes, speed 77", "Two unopened tubes of 12. Bought too many for the season.", 4000, "balls_shuttles", "new", "Wellington", ["tube"], 2],
  ["grips", 6, "Overgrips, pack of 10, mixed colours", "Ten overgrips, still in their wrappers. My racquet only needs one a month.", 1500, "strings_grips", "new", "Upper Hutt", ["grips"], 1],
];
/** The club's own listing (the Club badge), listed by the owner (person 0) for the club. */
const CLUB_LISTING = ["club", 0, "Club tee, size M, never worn", "Our navy club tee, a spare from this year's order. Pay the club at the hall and collect it on a club night.", 2500, "clothing", "new", "Wellington", ["shirt"], 4];
// listing, asker, question, answer, days before the market date (asked; answered a day later).
const QUESTION = ["racquet", 3, "Is the grip original, or has it been replaced?", "The original grip, with an overgrip on top. Happy to put a fresh overgrip on for you.", 4];
const spec = ([key, seller, title, description, priceMinor, category, condition, city, photos, daysAgo]) => ({ key, seller, title, description, priceMinor, category, condition, city, photos, daysAgo });

/** The Marketplace part, from the day it is first made (marker.market.anchor). Everything passes the app's own checks, or this throws. */
export function buildMarketPlan(anchor) {
  const listings = LISTINGS.map((l) => marketListing(spec(l), "NZD", ["badminton"]));
  const club = marketListing(spec(CLUB_LISTING), "NZD", ["badminton"]);
  const [listing, asker, body, answer, daysAgo] = QUESTION;
  const question = { listing, asker, ...marketQuestion(body, answer), askedAt: at(addDays(anchor, -daysAgo), "20:40"), answeredAt: at(addDays(anchor, -daysAgo + 1), "07:55") };
  const members = [...new Set([...listings.map((l) => l.seller), asker])].sort((a, b) => a - b);
  return { anchor, listings, club, question, members };
}

function marketPlanCounts(m) {
  const photos = [...m.listings, m.club].reduce((n, l) => n + l.photos.length, 0);
  return { market_members: m.members.length, market_listings: m.listings.length + 1, market_listing_photos: photos, player_photos: photos, market_questions: 1, market_notices: 1 };
}

const emailOf = (i) => `${PEOPLE[i][0]}.${PEOPLE[i][1]}`.toLowerCase() + `@${DOMAIN}`;

export function buildPlan(anchor, demoEmail) {
  const plan = { anchor, demoEmail };
  const created = (i) => at(addDays(anchor, -(90 - i * 2)), "10:00");
  plan.people = PEOPLE.map(([first, last, role, social, bio, visibility], i) => ({ i, first, last, role, social, bio, visibility, email: emailOf(i), createdAt: created(i) }));
  plan.sessions = [];
  for (let d = addDays(anchor, -21); d <= addDays(anchor, 42); d = addDays(d, 1)) {
    const day = new Date(`${d}T12:00:00Z`).getUTCDay();
    if (day === 2 || day === 4) plan.sessions.push({ date: d, start: "19:00", end: "21:30", summary: day === 2 ? "Tuesday club night" : "Thursday club night" });
  }
  const past = plan.sessions.filter((s) => s.date < anchor);
  plan.pairs = PAIRS.map(([a, b, name], k) => ({ k, a, b, name, formedAt: at(addDays(anchor, -40 + k), "21:40") }));
  plan.games = GAMES.map(([posting, accepting, sp, sa], k) => {
    if (!isValidGameScore(sp, sa)) throw new Error(`bad score ${sp}-${sa}`);
    const s = past[past.length - GAMES.length + k];
    return { k, posting, accepting, sp, sa, date: s.date, postedAt: at(addDays(s.date, -2), "12:10"), until: at(s.date, "23:59"), acceptedAt: at(addDays(s.date, -1), "18:45"), checkedIn: at(s.date, "19:20"), enteredAt: at(s.date, "19:47"), completedAt: at(s.date, "19:50") };
  });
  plan.profiles = plan.people.filter((p) => p.social).map((p) => ({ i: p.i, name: `${p.first} ${p.last[0]}`, bio: p.bio, visibility: p.visibility, createdAt: at(addDays(anchor, -30), "20:30") }));
  const hasProfile = (i) => plan.profiles.some((p) => p.i === i);
  plan.posts = [];
  for (const g of plan.games) {
    for (const [side, k] of [["posting", g.posting], ["accepting", g.accepting]]) {
      const author = [plan.pairs[k].a, plan.pairs[k].b].find(hasProfile);
      if (author === undefined) continue;
      plan.posts.push({ key: `match:${g.k}:${side}`, kind: "match", author, game: g.k, side, body: null, createdAt: at(g.date, plusMinutes("19:50", 1)) });
    }
  }
  plan.posts.push({ key: "rank", kind: "rank_up", author: RANK_UP.who, refKey: `rank:${RANK_UP.index}`, body: null, createdAt: at(plan.games[2].date, "19:52") });
  for (const [i, day, body] of TEXT_POSTS) plan.posts.push({ key: `text:${i}`, kind: "text", author: i, body, createdAt: at(addDays(anchor, day), "21:45") });
  plan.posts.sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.key.localeCompare(b.key));
  const later = (ts, minutes) => ts.replace(/ (\d\d):(\d\d):00/, (_, h, m) => ` ${h}:${String(Math.min(59, Number(m) + minutes)).padStart(2, "0")}:00`);
  plan.comments = COMMENTS.map(([post, i, body], n) => ({ post, i, body, createdAt: later(plan.posts.find((p) => p.key === post).createdAt, 5 + n) }));
  plan.kudos = [];
  plan.posts.forEach((post, n) => {
    for (const p of plan.profiles) if (p.i !== post.author && (p.i * 3 + n) % 4 < 2) plan.kudos.push({ post: post.key, i: p.i, createdAt: later(post.createdAt, 3) });
  });
  const start = onOrBefore(addDays(anchor, -7), "tuesday");
  plan.demo = { first: "App", last: "Reviewer", membership: { start, end: addDays(start, 83) } };
  return plan;
}

function planCounts(plan) {
  return {
    tenants: 1, tenant_modules: MODULES.length, club_plans: 1, club_settings: 1, players: plan.people.length + 1, club_members: plan.people.length + 1,
    club_roles: plan.people.filter((p) => p.role !== "member").length, memberships: 1, sessions: plan.sessions.length, arena_pairs: plan.pairs.length,
    arena_pair_members: plan.pairs.length * 2, arena_challenges: plan.games.length, social_profiles: plan.profiles.length, social_posts: plan.posts.length,
    social_comments: plan.comments.length, social_kudos: plan.kudos.length,
  };
}

// ---------------------------------------------------------------------------
// Writing
// ---------------------------------------------------------------------------

async function writeDemoAccount(c, T, plan) {
  const d = plan.demo;
  const ts = at(plan.anchor, "08:00");
  const player = await insert(c, "players", { email: plan.demoEmail, first_name: d.first, last_name: d.last, leaderboard_visible: true, created_via: "admin", lang: "en", created_at: ts }, "id");
  await insert(c, "club_members", { tenant_id: T, user_id: player.id, role: "member", status: "active", joined_at: ts, leaderboard_visible: true, updated_at: ts });
  await insert(c, "memberships", { tenant_id: T, email: plan.demoEmail, plan: "quarterly", first_name: d.first, last_name: d.last, period_start: d.membership.start, period_end: d.membership.end, status: "active", day: "tuesday", recurring: false, created_at: ts });
  return player.id;
}

async function writeClub(c, plan) {
  const A = plan.anchor;
  const anchorTs = at(addDays(A, -100), "20:00");
  const tenant = await insert(
    c,
    "tenants",
    {
      slug: SLUG, name: CLUB_NAME, status: "active", country: "NZ", region: "syd", timezone: "Pacific/Auckland", currency: "NZD",
      languages: ["en", "vi"], sports: ["badminton"], payment_mode: "offline", incorporated: "no", stripe_status: "none",
      bank_details: JSON.stringify({ cash_at_hall: true }),
      theme: JSON.stringify({ scheme: "ocean-drive" }),
      terms: JSON.stringify({ short_name: "Demo Club", contact_email: `hello@${DOMAIN}`, place: "Wellington, NZ", points_name: "Club Points", vision_name: "Club Vision", alpha_name: "Top Player", silver_name: "Silver Player" }),
      created_at: anchorTs, updated_at: anchorTs,
    },
    "id",
  );
  const T = tenant.id;
  for (const m of MODULES) {
    const row = moduleRow(T, m, anchorTs);
    if (m.id === "social" || m.id === "moderation") Object.assign(row, { enabled: true, enabled_at: anchorTs });
    // The Marketplace's row starts off (the shared moduleRow would switch it on): it is hidden in the store build,
    // and only --with-marketplace turns it on for this club (writeDemoMarket).
    if (m.id === "marketplace") Object.assign(row, { enabled: false, enabled_at: null });
    await insert(c, "tenant_modules", row);
  }
  await insert(c, "club_plans", { tenant_id: T, plan_id: "nz-badminton-free", status: "active", starts_at: anchorTs, note: "Store review demo club (scripts/db/seed-review-demo.mjs)", created_at: anchorTs });

  const id = new Map();
  for (const p of plan.people) id.set(p.i, (await insert(c, "players", { email: p.email, first_name: p.first, last_name: p.last, leaderboard_visible: true, created_via: "admin", lang: "en", created_at: p.createdAt }, "id")).id);
  for (const p of plan.people) {
    await insert(c, "club_members", { tenant_id: T, user_id: id.get(p.i), role: p.role, status: "active", joined_at: p.createdAt, leaderboard_visible: true, updated_at: p.createdAt });
    if (p.role !== "member") await insert(c, "club_roles", { tenant_id: T, player_id: id.get(p.i), role: p.role, granted_at: p.createdAt, updated_at: p.createdAt });
  }
  for (const s of plan.sessions) {
    await insert(c, "sessions", { tenant_id: T, date: s.date, max_spots: 18, courts: 3, booked_spots: 0, calendar_summary: s.summary, event_start_time: at(s.date, s.start), event_end_time: at(s.date, s.end), event_location: VENUE, registration_locked: s.date < A });
  }

  // The Arena (lib/arena-db.ts's columns), completed games only.
  const pairId = new Map();
  for (const pr of plan.pairs) {
    const [lo, hi] = [id.get(pr.a), id.get(pr.b)].sort((x, y) => x - y);
    pairId.set(pr.k, (await insert(c, "arena_pairs", { tenant_id: T, player_low: lo, player_high: hi, name: pr.name, formed_at: pr.formedAt }, "id")).id);
    for (const who of [lo, hi]) await insert(c, "arena_pair_members", { tenant_id: T, pair_id: pairId.get(pr.k), player_id: who, active: true });
  }
  const sides = (k) => [id.get(plan.pairs[k].a), id.get(plan.pairs[k].b)].sort((x, y) => x - y);
  const gameId = new Map();
  for (const g of plan.games) {
    const [p1, p2] = sides(g.posting);
    const [a1, a2] = sides(g.accepting);
    const postingWon = g.sp > g.sa;
    gameId.set(g.k, (await insert(c, "arena_challenges", {
      tenant_id: T, posting_pair: pairId.get(g.posting), p1, p2, accepting_pair: pairId.get(g.accepting), a1, a2, status: "completed",
      available_until: g.until, posted_by: p1, posted_at: g.postedAt, accepted_by: a1, accepted_at: g.acceptedAt, checked_in_at: g.checkedIn,
      played_on: g.date, score_posting: g.sp, score_accepting: g.sa, entered_by: postingWon ? p1 : a1, entered_at: g.enteredAt,
      confirmed_by: postingWon ? a1 : p1, completed_at: g.completedAt,
    }, "id")).id);
  }

  // Social (lib/social's columns).
  for (const p of plan.profiles) {
    for (let attempt = 0; ; attempt++) {
      await c.query("SAVEPOINT profile");
      try {
        await insert(c, "social_profiles", { player_id: id.get(p.i), public_id: newPublicId(), display_name: p.name, bio: p.bio, visibility: p.visibility, adult_confirmed_at: p.createdAt, rules_version: COMMUNITY_RULES_VERSION, created_at: p.createdAt, updated_at: p.createdAt });
        await c.query("RELEASE SAVEPOINT profile");
        break;
      } catch (e) {
        await c.query("ROLLBACK TO SAVEPOINT profile");
        if (e.constraint !== "social_profiles_public_id_key" || attempt >= 4) throw e;
      }
    }
  }
  const postId = new Map();
  for (const p of plan.posts) {
    const refKey = p.kind === "match" ? `challenge:${gameId.get(p.game)}:${p.side}` : (p.refKey ?? null);
    postId.set(p.key, (await insert(c, "social_posts", { author_id: id.get(p.author), club_id: T, kind: p.kind, body: p.body, ref_key: refKey, state: "visible", created_at: p.createdAt }, "id")).id);
  }
  for (const m of plan.comments) await insert(c, "social_comments", { post_id: postId.get(m.post), author_id: id.get(m.i), body: m.body, state: "visible", created_at: m.createdAt });
  for (const k of plan.kudos) await insert(c, "social_kudos", { post_id: postId.get(k.post), player_id: id.get(k.i), created_at: k.createdAt });
  return T;
}

/** The demo club's Marketplace: its made-up members join, list, ask and answer; the owner lists for the club. */
async function writeDemoMarket(c, T, m) {
  const { rows } = await c.query(`SELECT id, email FROM players WHERE email = ANY($1)`, [PEOPLE.map((_, i) => emailOf(i))]);
  const ids = new Map(rows.map((r) => [r.email, r.id]));
  const idOf = (i) => {
    if (!ids.has(emailOf(i))) throw new Exit(1, `${emailOf(i)} is missing from the demo club: run --remove --apply, then --apply.`);
    return ids.get(emailOf(i));
  };
  await marketplaceOn(c, T);
  const name = (i) => `${PEOPLE[i][0]} ${PEOPLE[i][1][0]}`;
  for (const i of m.members) await writeMarketMember(c, idOf(i), name(i), at(addDays(m.anchor, -20 + i), "20:05"));
  const listingId = new Map();
  for (const l of m.listings) listingId.set(l.key, await writeMarketListing(c, { sellerId: idOf(l.seller), clubId: T, listing: l, anchor: m.anchor, photoKey: SLUG }));
  await writeMarketListing(c, { sellerId: idOf(m.club.seller), clubId: T, clubListing: true, listing: m.club, anchor: m.anchor, photoKey: SLUG });
  await writeMarketQuestion(c, { listingId: listingId.get(m.question.listing), askerId: idOf(m.question.asker), q: m.question });
}

// ---------------------------------------------------------------------------
// Counting and removing (everything found through the marker)
// ---------------------------------------------------------------------------

/** The made-up members and every demo account this seed made (a reviewer may have deleted one; its row stays, renamed). */
const seededPlayers = (demoIds) => `SELECT id FROM players WHERE email LIKE '%@${DOMAIN}' OR id = ANY('{${demoIds.map(Number).join(",")}}'::int[])`;
/** The demo club's listings, and any the seeded people (the demo account included) made anywhere. `$1` is the club. */
const seededListings = (P) => `SELECT id FROM market_listings WHERE club_id = $1 OR seller_player_id IN (${P})`;

async function counts(c, T, demoIds) {
  const out = { tenants: 1 };
  for (const t of await clubTables(c)) {
    const n = Number((await c.query(`SELECT count(*) FROM ${t} WHERE tenant_id = $1`, [T])).rows[0].count);
    if (n) out[t] = n;
  }
  const P = seededPlayers(demoIds);
  const one = async (sql) => Number((await c.query(sql, [T])).rows[0].count);
  out.players = await one(`SELECT count(*) FROM (${P}) x WHERE $1::int IS NOT NULL`);
  out.social_profiles = await one(`SELECT count(*) FROM social_profiles WHERE player_id IN (${P}) AND $1::int IS NOT NULL`);
  out.social_posts = await one(`SELECT count(*) FROM social_posts WHERE club_id = $1 OR author_id IN (${P})`);
  out.social_comments = await one(`SELECT count(*) FROM social_comments WHERE author_id IN (${P}) OR post_id IN (SELECT id FROM social_posts WHERE club_id = $1)`);
  out.social_kudos = await one(`SELECT count(*) FROM social_kudos WHERE player_id IN (${P}) OR post_id IN (SELECT id FROM social_posts WHERE club_id = $1)`);
  out.user_blocks = await one(`SELECT count(*) FROM user_blocks WHERE (blocker_id IN (${P}) OR blocked_id IN (${P})) AND $1::int IS NOT NULL`);
  out.content_reports = await one(`SELECT count(*) FROM content_reports WHERE club_id = $1 OR reporter_id IN (${P})`);
  Object.assign(out, await marketCounts(c, seededListings(P), P, [T]));
  return out;
}

async function readMarker(c) {
  const { rows } = await c.query(`SELECT t.id, s.value FROM tenants t LEFT JOIN club_settings s ON s.tenant_id = t.id AND s.key = $2 WHERE t.slug = $1`, [SLUG, MARKER_KEY]);
  return rows[0] ? { tenantId: rows[0].id, marker: rows[0].value } : null;
}

// Account-level rows a reviewer's use of the demo account leaves behind (sign-ins, devices, events).
const ACCOUNT_TABLES = ["player_sessions", "push_devices", "push_prefs", "player_events", "api_tokens", "admin_handoffs"];

async function remove(c, apply) {
  const found = await readMarker(c);
  if (!found) {
    console.log("The review demo club isn't here: nothing to remove.");
    return;
  }
  if (!found.marker) throw new Exit(1, `A club with the slug ${SLUG} exists but this script didn't make it (no ${MARKER_KEY} marker). Not touching it.`);
  const T = found.tenantId;
  const demoIds = found.marker.demoIds ?? [];
  const P = seededPlayers(demoIds);
  // The moderation record is kept by design (append-only): a report a moderator acted on can't go, so neither can the club.
  const kept = Number((await c.query(
    `SELECT count(*) FROM content_reports r WHERE (r.club_id = $1 OR r.reporter_id IN (${P}))
       AND (EXISTS (SELECT 1 FROM moderation_actions a WHERE a.report_id = r.id) OR EXISTS (SELECT 1 FROM moderation_evidence e WHERE e.report_id = r.id))`,
    [T],
  )).rows[0].count);
  if (kept) throw new Exit(1, `${kept} report(s) in the demo club have a moderator's action or evidence, which are kept by design (the moderation log is append-only). Not removing the club; ask lane S.`);
  printCounts(`${apply ? "Removing" : "DRY RUN: would remove"} (club ${T}, ${CLUB_NAME}):`, await counts(c, T, demoIds));
  if (!apply) return;
  await c.query(`DELETE FROM content_reports WHERE club_id = $1 OR reporter_id IN (${P})`, [T]);
  // The Marketplace before the club's own tables: listings hold their photos (RESTRICT).
  await removeMarket(c, seededListings(P), P, [T]);
  for (const t of await clubTables(c)) await c.query(`DELETE FROM ${t} WHERE tenant_id = $1`, [T]);
  await c.query(`DELETE FROM social_club_bans WHERE club_id = $1 OR player_id IN (${P}) OR created_by IN (${P})`, [T]);
  await c.query(`DELETE FROM social_posts WHERE club_id = $1`, [T]);
  await c.query(`DELETE FROM social_kudos WHERE player_id IN (${P})`);
  await c.query(`DELETE FROM social_comments WHERE author_id IN (${P})`);
  await c.query(`DELETE FROM social_follows WHERE follower_id IN (${P}) OR followee_id IN (${P})`);
  await c.query(`DELETE FROM user_blocks WHERE blocker_id IN (${P}) OR blocked_id IN (${P})`);
  await c.query(`DELETE FROM social_posts WHERE author_id IN (${P})`);
  await c.query(`DELETE FROM social_profiles WHERE player_id IN (${P})`);
  // The demo accounts' places in other clubs (an account on a deployment is listed in its club) and their sign-ins.
  await c.query(`DELETE FROM club_roles WHERE player_id IN (${P})`);
  await c.query(`DELETE FROM club_members WHERE user_id IN (${P})`);
  for (const t of ACCOUNT_TABLES) await c.query(`DELETE FROM ${t} WHERE player_id IN (${P})`);
  await c.query(`DELETE FROM auth_codes WHERE lower(email) = $1`, [String(found.marker.demoEmail).toLowerCase()]);
  await c.query(`DELETE FROM players WHERE id IN (${P})`).catch((e) => {
    if (e.code === "23503") throw new Exit(1, `A demo account is still referenced by ${e.table ?? "another table"} (${e.constraint}): something was done with it outside the demo club. Nothing was removed.`);
    throw e;
  });
  await c.query(`DELETE FROM tenants WHERE id = $1`, [T]);
  console.log(`Removed. Take ${T} out of SOCIAL_PILOT_TENANTS and MARKET_PILOT_TENANTS on the deployment.`);
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function parseArgs(argv) {
  const o = { apply: false, remove: false, productionOk: false, demoEmail: null, withMarketplace: false };
  for (let n = 0; n < argv.length; n++) {
    const a = argv[n];
    if (a === "--apply") o.apply = true;
    else if (a === "--remove") o.remove = true;
    else if (a === "--with-marketplace") o.withMarketplace = true;
    else if (a === "--production-ok-step-11-live") o.productionOk = true;
    else if (a === "--demo-email") {
      const v = argv[++n]?.trim().toLowerCase();
      if (!v || !EMAIL.test(v)) throw new Exit(2, "--demo-email needs one email address.");
      o.demoEmail = v;
    } else if (a === "--help" || a === "-h") o.help = true;
    else throw new Exit(2, `Unknown option ${a}. See the header of scripts/db/seed-review-demo.mjs.`);
  }
  return o;
}

async function seed(c, o) {
  const found = await readMarker(c);
  if (found && !found.marker) throw new Exit(1, `A club with the slug ${SLUG} exists but this script didn't make it (no ${MARKER_KEY} marker). Not touching it.`);
  const marker = found?.marker ? structuredClone(found.marker) : { script: "seed-review-demo", version: 1, anchor: nzToday(), demoEmail: o.demoEmail ?? DEFAULT_DEMO_EMAIL, demoIds: [] };
  if (o.demoEmail && o.demoEmail !== marker.demoEmail) throw new Exit(1, `The demo club is already seeded with the demo account ${marker.demoEmail}. Run --remove --apply first to change it.`);
  const plan = buildPlan(marker.anchor, marker.demoEmail);
  const market = buildMarketPlan(marker.market?.anchor ?? nzToday());
  let T = found?.tenantId ?? null;

  if (!T) {
    const taken = Number((await c.query(`SELECT count(*) FROM players WHERE email = ANY($1)`, [plan.people.map((p) => p.email)])).rows[0].count);
    if (taken) throw new Exit(1, `${taken} @${DOMAIN} accounts exist without the demo club: run --remove --apply first.`);
  }
  // The demo account: made by this script, or not at all.
  const demoNow = (await c.query(`SELECT id, deleted_at FROM players WHERE lower(email) = $1`, [marker.demoEmail])).rows[0];
  if (demoNow && !marker.demoIds.includes(demoNow.id)) throw new Exit(1, `${marker.demoEmail} already has an account (${demoNow.id}) that this script didn't make. Choose another --demo-email; the seed never takes over an account.`);
  const liveDemo = demoNow && !demoNow.deleted_at ? demoNow.id : null;

  if (T) console.log(`The review demo club is already seeded (club ${T}, counted from ${marker.anchor}): its content is left as it is.`);
  else if (!o.apply) printCounts(`DRY RUN: would make ${CLUB_NAME} (counted from ${marker.anchor}):`, { ...planCounts(plan), ...(o.withMarketplace ? marketPlanCounts(market) : {}) });
  else {
    T = await writeClub(c, plan);
    console.log(`Made ${CLUB_NAME}: club ${T}.`);
  }
  // The Marketplace part, once, and only when asked for (--with-marketplace): the Marketplace is hidden in the store
  // build, so the default seed must not switch it on or list anything. A club seeded without it gets it on the first
  // run with the flag.
  if (o.withMarketplace && T && !marker.market) {
    if (!o.apply) printCounts(`DRY RUN: would add the demo club's Marketplace (dated from ${market.anchor}):`, marketPlanCounts(market));
    else {
      await writeDemoMarket(c, T, market);
      marker.market = { anchor: market.anchor };
      console.log(`The demo club's Marketplace: ${market.listings.length + 1} listings, dated from ${market.anchor} (they last 30 days).`);
    }
  }
  if (liveDemo) console.log(`Demo account: ${marker.demoEmail} (account ${liveDemo}).`);
  else if (!o.apply) console.log(`Demo account: would make ${marker.demoEmail}${marker.demoIds.length ? " again (a reviewer deleted the last one)" : ""}.`);
  else {
    const demoId = await writeDemoAccount(c, T, plan);
    marker.demoIds.push(demoId);
    console.log(`Demo account: made ${marker.demoEmail} (account ${demoId}), a member of the demo club, not yet in Social.`);
  }

  if (o.apply && canon(marker) !== canon(found?.marker ?? null)) {
    await c.query(
      `INSERT INTO club_settings (tenant_id, key, value, updated_at) VALUES ($1, $2, $3, now()) ON CONFLICT (tenant_id, key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
      [T, MARKER_KEY, JSON.stringify(marker)],
    );
  }
  if (T && (o.apply || found)) printCounts(`Rows now (club ${T}, ${CLUB_NAME}):`, await counts(c, T, marker.demoIds));
  const pilot = pilotClubs(process.env.SOCIAL_PILOT_TENANTS);
  if (T) pilot.add(T);
  const ids = [...pilot].sort((a, b) => a - b).join(",");
  console.log(`\nThe deployment the review build talks to also needs (then redeploy):\n  SOCIAL_PILOT_TENANTS=${T ? ids : `${ids ? `${ids},` : ""}<the demo club's id>`}`);
  // Never printed by default: setting it would open the hidden Marketplace on the deployment the store reviews.
  if (o.withMarketplace) {
    const marketPilot = pilotClubs(process.env.MARKET_PILOT_TENANTS);
    if (T) marketPilot.add(T);
    const marketIds = [...marketPilot].sort((a, b) => a - b).join(",");
    console.log(`  MARKET_PILOT_TENANTS=${T ? marketIds : `${marketIds ? `${marketIds},` : ""}<the demo club's id>`}`);
  }
  console.log(`The reviewer signs in with ${marker.demoEmail} and the emailed code (docs/plans/store/social-review-notes.md${o.withMarketplace ? ", marketplace-review-notes.md" : ""}).`);
  console.log("Nothing was sent: no email, text or notification, and nothing queued.");
}

export async function main(argv = process.argv.slice(2), env = process.env) {
  const o = parseArgs(argv);
  if (o.help) {
    console.log("See the header of scripts/db/seed-review-demo.mjs.");
    return;
  }
  await runOnCopy(env, o, "seed-review-demo", (c) => (o.remove ? remove(c, o.apply) : seed(c, o)));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((e) => {
    console.error(e instanceof Exit ? e.message : e);
    process.exit(e instanceof Exit ? e.code : 1);
  });
}

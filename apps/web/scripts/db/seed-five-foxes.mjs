// 5 Foxes: a second, made-up club that looks real in the app, for testing
// several clubs and Social on a COPY of production (a Neon branch or a
// preview database). Repeatable: running it again changes nothing.
//
//   node --import ./tests/register.mjs scripts/db/seed-five-foxes.mjs [options]
//
//   (no option)                 dry run: prints what it would make, writes nothing
//   --apply                     writes it, in one transaction
//   --member-email <email>      an existing account to add to 5 Foxes as a member
//                               (repeatable; e.g. the Three Wolves owners). Given at
//                               run time, never written in the repository
//   --social-for <slug>         also switch Social and Moderation on for that club
//                               (repeatable; e.g. three-wolves). Its rows as they
//                               were are kept, and --remove puts them back
//   --market-for <slug>         also switch the Marketplace and Moderation on for
//                               that club (repeatable), rows kept as --social-for's.
//                               For three-wolves it also makes 3 made-up members of
//                               Three Wolves (on @foxes.example, kept off its boards)
//                               and one listing each; never a listing by a real
//                               account. Other clubs get the switch only
//   --remove                    dry run of taking away everything the seed made
//   --remove --apply            takes it away
//   --production-ok-step-11-live  see "Production" below
//
// docs/plans/five-foxes-test-club.md says how to run it on a branch.
//
// WHY A COPY ONLY. The audit (docs/plans/luvallplay-audit-2026-11-25.md, C1,
// C6, C7) found places where one club can see or change another's rows, and
// the rule is: no second club's rows in the shared production database until
// Phase 3 step 11 is live and quiet (TENANT_SCOPE=enforce, with
// APP_DATABASE_URL set; docs/plans/phase-3-runbook.md §11). Production runs
// TENANT_SCOPE=shadow today. So this script refuses (exit 2, nothing written,
// dry runs included) when the target looks like production:
//   - VERCEL_ENV=production;
//   - the database host (POSTGRES_URL, or APP_DATABASE_URL) is the known
//     production endpoint (KNOWN_PRODUCTION_ENDPOINTS, from the runbook), pooled or direct;
//   - the preview rule of lib/db-switch.ts (guardPreviewDatabase): the copy must
//     PROVE it isn't production, so PRODUCTION_DATABASE_HOSTS must be set and
//     neither host may be one of them;
//   - the database has no copy marker: a player_settings row with key
//     'database_copy', which a person adds on the copy by hand (production
//     never has one):
//       INSERT INTO player_settings (key, value) VALUES ('database_copy', '<branch name, date, who>');
// Production: only with TENANT_SCOPE=enforce AND APP_DATABASE_URL set AND
// --production-ok-step-11-live, and even then the owner must approve the run
// first (the script prints a warning). TENANT_SCOPE must be exactly "enforce".
// --market-for is refused on production whatever the flags: it makes made-up
// members in a club this script didn't create, a real club there.
//
// WHAT IT MAKES (all marked; everything is found again through the marker):
//   - the club: tenants row "5 Foxes Badminton Club" (slug five-foxes) in
//     Whanganui, NZ; scheme "sunset-smash" (one of the 12 in packages/ui
//     color-schemes.json), no logo (the app shows the scheme and initials);
//     contact hello@foxes.example; offline payments (cash at the hall); the
//     free plan; one module row per module in the registry (Social and
//     Moderation on); its settings in tenant_modules and club_settings.
//     The marker is the club_settings row 'seed.five-foxes' (what was made,
//     the date the seed counts from, owners added, other clubs' rows before
//     --social-for).
//     Name check (30 Nov 2026, web search): "Five Foxes" / "5 Foxes" badminton
//     club New Zealand, "Five Foxes" Whanganui club, "5 Foxes" Whanganui: no
//     club, team or business of that name (only Thames Valley's rugby "Swamp
//     Foxes", a stage show and a cafe called The Foxhole, all other names).
//   - play days: Tuesday 7:00-9:30 pm and Thursday 6:30-9:00 pm at Aramoho
//     Sports Hall, the last 10 weeks and the next 7;
//   - 25 made-up members (Māori, Pākehā, Pasifika and Asian NZ names), each
//     first.last@foxes.example (.example is reserved: nothing can be delivered
//     there), no phone, no children; created_via 'admin', never signed in (no
//     password, session or sign-in rows). An owner, an admin and a coach.
//     Memberships: most active, two ending this week, two lapsed, three casual
//     players with bookings only. Attendance on past play days;
//   - the Arena: 8 doubles pairs, 16 completed games with real scores, one
//     open and one accepted challenge, and ranks computed from those games and
//     the attendance exactly as the app computes them (packages/core ranks);
//   - the shop: club tee, hoodie, a tube of shuttles; four cash orders;
//   - the inbox: four threads with replies;
//   - Social: 20 profiles (18+ confirmed, current rules), follows, match posts
//     for the games (one per side, as lib/social/auto-posts.ts writes them),
//     rank-ups, a few text posts, comments and kudos.
//   - the Marketplace (marker "market"; added to a club seeded before it on the
//     next --apply): 10 made-up members joined, 7 of their listings (racquets,
//     shoes, a bag, shuttles, string and grips, each with a town near
//     Whanganui), one club listing with the Club badge (the club's contact
//     hello@foxes.example), two answered questions and one open request to buy.
//     Listings are dated from the day the Marketplace part was made and last
//     30 days, as the app's do. Their photos are rows only: approved listing
//     photos holding a flat drawing as a data: URL (no file anywhere; the app
//     shows only https photos, so it shows its picture placeholder).
//   The rows are written with the same columns and values the app's own code
//   writes (lib/arena-db.ts, lib/shop-db.ts, lib/messages-db.ts,
//   lib/social/*.ts), but directly: nothing that sends is called, and nothing
//   is written to a table that queues outgoing messages.
//   - for each --member-email: a club_members row (member) and an active
//     membership in 5 Foxes. Their account is never created or changed. A
//     profile isn't made for them: Social is opt-in (one who already has one
//     sees 5 Foxes' posts at once). An email with no account is skipped.
//
// The deployment also needs SOCIAL_PILOT_TENANTS and MARKET_PILOT_TENANTS (club
// ids, comma-separated, read by lib/juniors/switch-rule.ts): the script prints
// the values to set.
//
// POSTGRES_URL chooses the database (the owner's connection). DB_DRIVER=neon-ws
// works as in the other operator scripts.
import { dbClient } from "../db-client.mjs";
import { MODULES } from "@luvallplay/modules";
import { indexForWp, isValidGameScore, replayChallenges, WP } from "@luvallplay/core/ranks";
import { COMMUNITY_RULES_VERSION } from "@luvallplay/core/social";
import { MARKET_LIMITS, MARKET_RULES_VERSION, checkListing, checkMarketText, cleanCity } from "@luvallplay/core/marketplace";
import { newPublicId } from "../../lib/social/public-id.ts";
import { pilotClubs } from "../../lib/juniors/switch-rule.ts";
import { databaseEndpoint, previewDatabaseVerdict } from "../../lib/db-switch.ts";

export const SLUG = "five-foxes";
export const DOMAIN = "foxes.example";
export const MARKER_KEY = "seed.five-foxes";
export const COPY_MARKER_KEY = "database_copy";
/** Production's Neon endpoint (docs/plans/phase-3-runbook.md §10), refused whatever PRODUCTION_DATABASE_HOSTS says. */
export const KNOWN_PRODUCTION_ENDPOINTS = ["ep-shiny-rain-a76n3kg6"];
const VENUE = "Aramoho Sports Hall, Whanganui";

// ---------------------------------------------------------------------------
// Production check
// ---------------------------------------------------------------------------

const hostOf = (url) => {
  try {
    return url ? new URL(url).hostname || null : null;
  } catch {
    return null;
  }
};

// Connection-string parameters that change where the driver really connects,
// past the host the URL shows: pg-connection-string takes `host` (and
// `hostaddr`) from the query over the URL's own host, and Neon reads the
// endpoint from `options=endpoint%3D…`. A URL carrying any of them can't be
// judged by its host, so it is refused.
const OVERRIDE_PARAMS = ["host", "hostaddr", "options"];

/**
 * Why this connection URL can't be judged by the host it shows (empty: it
 * can). A query parameter that moves the connection; a password that names
 * a Neon endpoint (`endpoint=<id>;…` or `endpoint=<id>$…`); a URL that names
 * no host (the driver would use PGHOST) or can't be read.
 */
export function connectionUrlProblems(name, url) {
  if (!url) return [];
  let u;
  try {
    u = new URL(url);
  } catch {
    return [`${name} can't be read as a URL`];
  }
  const problems = [];
  const keys = [...new Set([...u.searchParams.keys()].map((k) => k.toLowerCase()))];
  for (const k of keys.filter((k) => OVERRIDE_PARAMS.includes(k))) problems.push(`${name} carries a "${k}" parameter, which can send the connection somewhere other than its host`);
  let password = u.password;
  try {
    password = decodeURIComponent(u.password);
  } catch {
    // Keep it as written.
  }
  if (/^endpoint=/i.test(password)) problems.push(`${name} names a Neon endpoint in its password`);
  if (!u.hostname) problems.push(`${name} names no host (the driver would use PGHOST)`);
  return problems;
}

/** Why this target looks like production (empty: it doesn't). Before any connection. */
export function productionReasons(env) {
  const reasons = [];
  if (env.VERCEL_ENV === "production") reasons.push("VERCEL_ENV=production");
  for (const name of ["POSTGRES_URL", "APP_DATABASE_URL"]) reasons.push(...connectionUrlProblems(name, env[name]));
  for (const name of ["POSTGRES_URL", "APP_DATABASE_URL"]) {
    const host = hostOf(env[name]);
    if (host && KNOWN_PRODUCTION_ENDPOINTS.includes(databaseEndpoint(host))) reasons.push(`${name} is the production database (${databaseEndpoint(host)})`);
  }
  // The preview rule: this run must prove its database isn't production.
  const preview = previewDatabaseVerdict({ ...env, VERCEL_ENV: "preview" });
  if (preview.blocked) reasons.push(preview.reason.replace("this preview", "this target").replace("this preview's", "this target's"));
  return reasons;
}

/** Production is allowed only once step 11 is live, and only when asked for. */
export function stepElevenLive(env, flag) {
  return flag && env.TENANT_SCOPE === "enforce" && Boolean(env.APP_DATABASE_URL);
}

// ---------------------------------------------------------------------------
// The plan: everything the club holds, built from one date (pure, no ids)
// ---------------------------------------------------------------------------

const DAY_MS = 86_400_000;
export const addDays = (key, n) => new Date(Date.parse(`${key}T12:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
const dow = (key) => new Date(`${key}T12:00:00Z`).getUTCDay();
export const at = (key, hhmm) => `${key} ${hhmm}:00 Pacific/Auckland`;
const DAY_NUM = { tuesday: 2, thursday: 4 };
export const onOrBefore = (key, day) => {
  let d = key;
  while (dow(d) !== DAY_NUM[day]) d = addDays(d, -1);
  return d;
};
export const plusMinutes = (hhmm, m) => {
  const t = Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3)) + m;
  return `${String(Math.floor(t / 60)).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}`;
};
/** Deterministic randomness: the same club every time. */
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// first, last, membership (active | ending | lapsed | casual), day, plan
const PEOPLE = [
  ["Hannah", "Bridgeman", "active", "thursday", "quarterly"],
  ["Wiremu", "Tipene", "active", "tuesday", "quarterly"],
  ["Mei Lin", "Chen", "active", "thursday", "monthly"],
  ["Aroha", "Ngata", "active", "tuesday", "monthly"],
  ["Sione", "Fifita", "active", "thursday", "monthly"],
  ["Priya", "Naidu", "active", "tuesday", "monthly"],
  ["James", "McKenzie", "active", "thursday", "quarterly"],
  ["Mele", "Tupou", "active", "tuesday", "monthly"],
  ["Kevin", "Zhang", "active", "thursday", "monthly"],
  ["Mere", "Rangihuna", "active", "thursday", "monthly"],
  ["Grace", "Fitzgerald", "active", "tuesday", "monthly"],
  ["Losa", "Fa'amausili", "active", "thursday", "monthly"],
  ["Arjun", "Patel", "ending", "tuesday", "monthly"],
  ["Tama", "Kereama", "active", "tuesday", "monthly"],
  ["Sophie", "Clarke", "ending", "thursday", "monthly"],
  ["Hyun-woo", "Park", "active", "thursday", "monthly"],
  ["Rawiri", "Pohatu", "active", "tuesday", "quarterly"],
  ["Jasmine", "Tan", "active", "thursday", "monthly"],
  ["Olivia", "Dunn", "active", "tuesday", "monthly"],
  ["Ben", "Harrington", "lapsed", "thursday", "monthly"],
  ["Ana", "Vaipulu", "lapsed", "tuesday", "monthly"],
  ["Liam", "O'Connor", "casual", null, null],
  ["Tavita", "Leota", "casual", null, null],
  ["Daniel", "Nguyen", "casual", null, null],
  ["Kiri", "Walker", "active", "thursday", "monthly"],
];
const ROLES = { 0: "owner", 1: "admin", 2: "coach" };
const HIDDEN_FROM_BOARD = new Set([18]);
const NO_PROFILE = new Set([18, 19, 20, 21, 23]);
const EVERYONE = new Set([0, 4, 5, 13, 17]);
const BIOS = {
  0: "Club president. Thursday regular, happiest at the net.",
  2: "Coach. Footwork first, smashes later.",
  4: "Big smash, bigger laugh.",
  5: "Back after ten years off. Loving it.",
  9: "Whanganui born and raised.",
  13: "Doubles only. Rear court please.",
  15: "Drop shots and dad jokes.",
  17: "Here for the rallies.",
};
const PAIRS = [
  [0, 2, "Den Mothers"],
  [3, 4, null],
  [5, 6, "Night Shift"],
  [7, 8, null],
  [9, 10, "River Rats"],
  [11, 13, null],
  [15, 16, "Kōwhai Smash"],
  [17, 24, null],
];
const MATCHUPS = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 3], [1, 2], [4, 7], [5, 6], [0, 4], [1, 5], [2, 6], [3, 7]];
const SCORES = [[21, 17], [19, 21], [21, 15], [22, 20], [18, 21], [21, 12], [21, 19], [16, 21], [21, 14], [23, 21], [21, 18], [17, 21], [21, 16], [20, 22], [21, 13], [21, 11]];
const TEXT_POSTS = [
  [0, 9, "Welcome to everyone who joined this month! Tuesday and Thursday nights at Aramoho, bring a mate."],
  [4, 6, "Who's keen for some doubles drills before club night on Thursday?"],
  [5, 4, "Got my racket restrung at 26 lbs and it feels amazing. Thanks Mei Lin for the tip!"],
  [13, 3, "Great night at the hall. Those long rallies had me puffed."],
  [17, 1, "Left a blue water bottle at the hall on Tuesday. If anyone's seen it, let me know."],
];
const COMMENTS = ["Ka pai!", "Count me in.", "Great game!", "Rematch next week?", "Nice one!", "So close at the end.", "Sweet as.", "See you Thursday.", "That last rally though!", "Well played, you two."];
const THREADS = [
  { who: 3, subject: "Welcome to 5 Foxes", by: "admin", day: -30, messages: [["admin", "Kia ora Aroha, welcome to the club! Your membership covers Tuesday nights. Shuttles are provided, just bring your racket and indoor shoes."], ["player", "Thanks so much, see you Tuesday!"], ["admin", "Ka pai. Ask for Mei Lin if you'd like a hand with anything."]] },
  { who: 14, subject: "Your membership ends this week", by: "admin", day: -2, messages: [["admin", "Hi Sophie, your Thursday membership ends this week. You can renew at the hall on Thursday (cash) or let us know if you'd like a change of plan."], ["player", "Thanks! I'll renew at the hall on Thursday."]] },
  { who: 6, subject: "Thursday start time", by: "admin", day: -1, messages: [["admin", "Hi James, from next week Thursday nights start at 6:30 pm instead of 7. Same hall, same courts."]] },
  { who: 7, subject: "Spare racket?", by: "player", day: -9, messages: [["player", "Hi, my racket string snapped on Tuesday. Does the club have a spare I could borrow this week?"], ["admin", "No worries Mele, there are two club rackets in the cupboard by the door. Grab one from Wiremu."]] },
];
const PRODUCTS = [
  { slug: "club-tee-ff", name: "5 Foxes Club Tee", desc: "Burnt orange performance tee with the fox on the chest.", price: 3500, fit: true, sizes: true, stock: 4, sort: 1 },
  { slug: "club-hoodie-ff", name: "5 Foxes Hoodie", desc: "Heavyweight hoodie for the walk to the hall in winter.", price: 6500, fit: false, sizes: true, stock: 3, sort: 2 },
  { slug: "feather-shuttles-ff", name: "Feather Shuttles (tube of 12)", desc: "Tournament-grade feather shuttles, speed 77.", price: 3800, fit: false, sizes: false, stock: 20, sort: 3 },
];
const ORDERS = [
  { who: 3, product: 0, fit: "women", size: "M", status: "collected", day: -20 },
  { who: 8, product: 1, fit: "unisex", size: "L", status: "collected", day: -16 },
  { who: 10, product: 0, fit: "women", size: "S", status: "collected", day: -12 },
  { who: 4, product: 2, fit: "unisex", size: "One size", status: "paid", day: -3 },
];

// The Marketplace. key, seller (a person above), title, description, price (cents), category, condition, town, photos (drawings), days before the market date.
const LISTINGS = [
  ["racquet", 2, "Victor Thruster K 9900, 3U, strung at 26 lbs", "Head-heavy and powerful. Strung with BG80 last month. A few scuffs on the top of the frame, no cracks. Comes with a full cover.", 14000, "racquets", "good", "Whanganui", ["racquet", "racquet2"], 6],
  ["shoes", 5, "Li-Ning court shoes, women's size 39", "Worn for one season of club nights. Plenty of grip left on the soles. Too small for me now.", 4500, "shoes", "good", "Marton", ["shoes"], 4],
  ["bag", 6, "Yonex Pro racket bag, holds 9 racquets", "Thermal lining and a separate shoe pocket. Used a handful of times.", 7000, "bags", "like_new", "Whanganui", ["bag"], 9],
  ["shuttles", 8, "Aerosensa 30 feather shuttles, 3 tubes", "Three sealed tubes, speed 77. Bought for a tournament that got cancelled.", 9000, "balls_shuttles", "new", "Whanganui", ["tube"], 2],
  ["string", 13, "BG80 string reel, about half left", "White, roughly half of a 200 m reel left. Enough for about ten restrings.", 5000, "strings_grips", "good", "Bulls", ["strings"], 11],
  ["grips", 15, "Towel grips, pack of 4, never opened", "Bought the wrong kind for my racquet. Still sealed.", 1200, "strings_grips", "new", "Hāwera", ["grips"], 3],
  ["beginner", 9, "Beginner racquet, light, with cover", "My first racquet. Original strings, still tight. Good for someone starting out.", 2000, "racquets", "fair", "Whanganui", ["racquet2"], 7],
];
/** The club's own listing (the Club badge), made by the owner (person 0) for the club. */
const CLUB_LISTING = ["club", 0, "Spare club racquets, set of 4", "Four older club racquets, freshly restrung. Pay the club at the hall and pick them up on a club night.", 8000, "racquets", "fair", "Whanganui", ["racquet"], 5];
// listing key, asker, question, answer, days before the market date (asked; answered a day later).
const QUESTIONS = [
  ["racquet", 17, "Any cracks or chips on the frame?", "None at all. It has lived in a full cover since I bought it.", 5],
  ["shoes", 10, "Do they run true to size?", "A little small. I'm usually a 40 in other brands.", 3],
];
// listing key, buyer, days before the market date: a request the seller hasn't answered yet.
const REQUEST = ["shuttles", 4, 1];
// Three Wolves (--market-for three-wolves): made-up members and one listing each, in and around Christchurch.
const WOLVES = [
  ["Linh", "Pham", "racquet", "Yonex Nanoflare 700, 4U, light and fast", "Great for doubles at the front. Strung at 25 lbs. Selling because I've moved to a heavier racquet.", 15000, "racquets", "like_new", "Christchurch", ["racquet2", "racquet"], 3],
  ["Nikau", "Rewiti", "shoes", "Victor court shoes, size 44, one season old", "Good grip left, clean inside. Swapped to a wider fit.", 5500, "shoes", "good", "Rolleston", ["shoes"], 6],
  ["Charlotte", "Hughes", "grips", "Overgrips, bundle of 12, mixed colours", "Twelve overgrips in four colours, still in their wrappers.", 1800, "strings_grips", "new", "Rangiora", ["grips"], 2],
];
const wolfEmail = ([first, last]) => `wolves.${first}.${last}`.toLowerCase() + `@${DOMAIN}`;

const emailOf = (i) => `${PEOPLE[i][0]}.${PEOPLE[i][1]}`.toLowerCase().replace(/[^a-z.]/g, "") + `@${DOMAIN}`;
const displayNameOf = (i) => `${PEOPLE[i][0]} ${PEOPLE[i][1][0]}`;

export function buildPlan(anchor) {
  const r = rng(5);
  const plan = { anchor };
  const created = (i) => at(addDays(anchor, -(150 - i * 3)), "10:00");
  plan.people = PEOPLE.map((p, i) => ({ i, first: p[0], last: p[1], email: emailOf(i), kind: p[2], day: p[3], plan: p[4], createdAt: created(i), visible: !HIDDEN_FROM_BOARD.has(i), role: ROLES[i] ?? "member" }));

  // Play days: the last 10 weeks and the next 7, Tuesdays and Thursdays.
  plan.sessions = [];
  for (let d = addDays(anchor, -70); d <= addDays(anchor, 49); d = addDays(d, 1)) {
    if (dow(d) !== 2 && dow(d) !== 4) continue;
    const tue = dow(d) === 2;
    const start = tue ? "19:00" : "18:30";
    plan.sessions.push({ date: d, start, end: plusMinutes(start, 150), summary: tue ? "Tuesday club night" : "Thursday club night" });
  }
  const past = plan.sessions.filter((s) => s.date < anchor);

  // Memberships: the current one, and for a monthly member the month before it (renewed).
  plan.memberships = [];
  for (const p of plan.people) {
    if (p.kind === "casual") continue;
    const cycle = p.plan === "quarterly" ? 84 : 28;
    let start;
    let status = "active";
    if (p.kind === "ending") start = onOrBefore(addDays(anchor, -24), p.day);
    else if (p.kind === "lapsed") {
      start = onOrBefore(addDays(anchor, -62), p.day);
      status = "expired";
    } else start = onOrBefore(addDays(anchor, p.plan === "quarterly" ? -60 : -((p.i * 5) % 20) - 1), p.day);
    const current = { key: `m${p.i}`, i: p.i, plan: p.plan, day: p.day, start, end: addDays(start, cycle - 1), status, renewalOf: null };
    if (p.kind !== "lapsed" && p.plan === "monthly") {
      const prevStart = addDays(start, -cycle);
      plan.memberships.push({ key: `m${p.i}-prev`, i: p.i, plan: p.plan, day: p.day, start: prevStart, end: addDays(start, -1), status: "expired", renewalOf: null, createdAt: at(addDays(prevStart, -1), "20:15") });
      current.renewalOf = `m${p.i}-prev`;
    }
    plan.memberships.push({ ...current, createdAt: at(addDays(start, -1), "20:15") });
  }
  const memberOn = (p, date) => plan.memberships.some((m) => m.i === p.i && m.start <= date && date <= m.end);

  // Arena games: the last 8 past play days, two games each.
  const gameDays = past.slice(-8);
  plan.pairs = PAIRS.map(([a, b, name], k) => ({ k, a, b, name, formedAt: at(addDays(gameDays[0].date, -5 + (k % 3)), "21:40") }));
  plan.games = MATCHUPS.map(([pp, ap], k) => {
    const s = gameDays[Math.floor(k / 2)];
    const check = plusMinutes(s.start, 20 + (k % 2) * 35);
    const [sp, sa] = SCORES[k];
    if (!isValidGameScore(sp, sa)) throw new Error(`bad score ${sp}-${sa}`);
    return {
      k, posting: pp, accepting: ap, date: s.date, sp, sa,
      postedAt: at(addDays(s.date, -2), "12:10"), until: at(s.date, "23:59"), acceptedAt: at(addDays(s.date, -1), "18:45"),
      checkedIn: at(s.date, check), enteredAt: at(s.date, plusMinutes(check, 27)), completedAt: at(s.date, plusMinutes(check, 30)), order: `${s.date}T${plusMinutes(check, 30)}`,
    };
  });
  const nextDay = plan.sessions.find((s) => s.date >= anchor);
  plan.openChallenge = { pair: 3, postedAt: at(addDays(anchor, -1), "09:05"), until: at(addDays(anchor, 3), "23:59"), note: "Anyone keen Thursday?" };
  plan.acceptedChallenge = { posting: 5, accepting: 0, postedAt: at(addDays(anchor, -2), "08:30"), acceptedAt: at(addDays(anchor, -1), "20:10"), until: at(nextDay.date, "23:59") };

  // Attendance: members mostly on their own night; everyone in a game was there.
  plan.attendance = [];
  plan.bookings = [];
  for (const s of past) {
    const playing = new Set();
    for (const g of plan.games.filter((x) => x.date === s.date)) for (const k of [g.posting, g.accepting]) for (const p of [plan.pairs[k].a, plan.pairs[k].b]) playing.add(p);
    for (const p of plan.people) {
      const roll = r();
      let came;
      if (p.kind === "casual") came = roll < 0.3;
      else if (!memberOn(p, s.date)) came = false;
      else came = (p.day === (dow(s.date) === 2 ? "tuesday" : "thursday") ? roll < 0.85 : roll < 0.3);
      if (!came && !playing.has(p.i)) continue;
      plan.attendance.push({ date: s.date, i: p.i, source: roll < 0.5 ? "admin" : "board" });
      if (p.kind === "casual") plan.bookings.push({ date: s.date, i: p.i, createdAt: at(addDays(s.date, -1), "17:20") });
    }
  }

  // Ranks, as the app computes them (lib/arena-db.ts loadWorld): play days plus the replayed games.
  const wpBase = (i, date) => plan.attendance.filter((a) => a.i === i && a.date <= date).length * WP.playDay;
  const replayIn = plan.games.map((g) => ({
    id: g.k + 1, at: g.order, date: g.date,
    posting: { pairId: g.posting + 1, players: [plan.pairs[g.posting].a + 1, plan.pairs[g.posting].b + 1] },
    accepting: { pairId: g.accepting + 1, players: [plan.pairs[g.accepting].a + 1, plan.pairs[g.accepting].b + 1] },
    postingScore: g.sp, acceptingScore: g.sa, retiredBy: null,
  }));
  const replay = replayChallenges(replayIn, (id, date) => wpBase(id - 1, date));
  const challengeWp = new Map();
  for (const res of replay.results) challengeWp.set(res.playerId - 1, (challengeWp.get(res.playerId - 1) ?? 0) + res.total);
  const totalWp = (i) => wpBase(i, anchor) + (challengeWp.get(i) ?? 0);
  // Only people the Arena knows (played or attended) get a ranks row, as they would by opening it.
  plan.ranks = plan.people.filter((p) => plan.attendance.some((a) => a.i === p.i)).map((p) => ({ i: p.i, index: indexForWp(totalWp(p.i)), wp: totalWp(p.i) }));

  // When each player first reached their current rank (for the rank-up post): the game that took them there.
  const reachedAt = new Map();
  const running = new Map();
  for (const g of [...plan.games].sort((a, b) => a.order.localeCompare(b.order))) {
    for (const res of replay.results.filter((x) => x.challengeId === g.k + 1)) {
      const i = res.playerId - 1;
      const before = wpBase(i, g.date) + (running.get(i) ?? 0);
      running.set(i, (running.get(i) ?? 0) + res.total);
      if (indexForWp(before + res.total) > indexForWp(before)) reachedAt.set(i, { index: indexForWp(before + res.total), at: plusMinutes(g.completedAt.slice(11, 16), 2), date: g.date });
    }
  }

  // Social.
  plan.profiles = plan.people
    .filter((p) => !NO_PROFILE.has(p.i))
    .map((p, n) => ({ i: p.i, name: displayNameOf(p.i), bio: BIOS[p.i] ?? null, visibility: EVERYONE.has(p.i) ? "everyone" : "club", createdAt: at(addDays(anchor, -(24 - (n % 8))), "20:30") }));
  const profileOf = new Map(plan.profiles.map((p) => [p.i, p]));
  plan.follows = [];
  for (const a of plan.profiles) {
    for (const b of plan.profiles) {
      if (a.i === b.i || (a.i * 7 + b.i * 3) % 5 >= 2) continue;
      const later = a.createdAt > b.createdAt ? a.createdAt : b.createdAt;
      plan.follows.push({ from: a.i, to: b.i, createdAt: later.replace("20:30", "21:05") });
    }
  }
  plan.posts = [];
  for (const g of plan.games) {
    for (const [side, k] of [["posting", g.posting], ["accepting", g.accepting]]) {
      const author = [plan.pairs[k].a, plan.pairs[k].b].find((i) => profileOf.has(i) && profileOf.get(i).createdAt < g.completedAt);
      if (author === undefined) continue;
      plan.posts.push({ key: `match:${g.k}:${side}`, kind: "match", author, game: g.k, side, body: null, createdAt: at(g.date, plusMinutes(g.completedAt.slice(11, 16), 1)) });
    }
  }
  for (const [i, reach] of reachedAt) {
    const prof = profileOf.get(i);
    const created = at(reach.date, reach.at);
    if (!prof || reach.index < 2 || prof.createdAt >= created || plan.ranks.find((x) => x.i === i)?.index !== reach.index) continue;
    plan.posts.push({ key: `rank:${i}`, kind: "rank_up", author: i, refKey: `rank:${reach.index}`, body: null, createdAt: created });
  }
  for (const [i, daysAgo, body] of TEXT_POSTS) plan.posts.push({ key: `text:${i}`, kind: "text", author: i, body, createdAt: at(addDays(anchor, -daysAgo), "21:45") });
  plan.posts.sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.key.localeCompare(b.key));
  plan.comments = [];
  plan.kudos = [];
  const fans = plan.profiles.map((p) => p.i);
  plan.posts.forEach((post, n) => {
    for (const fan of fans) {
      if (fan !== post.author && (fan * 5 + n * 11) % 7 < 2) plan.kudos.push({ post: post.key, i: fan, createdAt: post.createdAt.replace(/ (\d\d):(\d\d):00/, (_, h, m) => ` ${h}:${String(Math.min(59, Number(m) + 7)).padStart(2, "0")}:00`) });
    }
    if (n % 3 === 0) {
      const by = fans[(n * 7 + 3) % fans.length];
      if (by !== post.author) plan.comments.push({ post: post.key, i: by, body: COMMENTS[plan.comments.length % COMMENTS.length], createdAt: post.createdAt.replace(/ (\d\d):(\d\d):00/, (_, h, m) => ` ${h}:${String(Math.min(59, Number(m) + 12)).padStart(2, "0")}:00`) });
    }
  });

  // Shop and inbox.
  plan.products = PRODUCTS.map((p) => {
    const fits = p.fit ? ["men", "women"] : ["unisex"];
    const sizes = p.sizes ? ["S", "M", "L", "XL", "2XL", "3XL"] : ["One size"];
    return { ...p, createdAt: at(addDays(anchor, -40), "19:30"), variants: fits.flatMap((fit) => sizes.map((size) => ({ fit, size, sold: ORDERS.filter((o) => PRODUCTS[o.product] === p && o.fit === fit && o.size === size).length }))) };
  });
  plan.orders = ORDERS.map((o) => ({ ...o, createdAt: at(addDays(anchor, o.day), "19:40"), paidAt: at(addDays(anchor, o.day), "19:42"), collectedAt: o.status === "collected" ? at(addDays(anchor, o.day + 2), "19:05") : null }));
  plan.threads = THREADS.map((t) => ({ ...t, messages: t.messages.map(([sender, body], n) => ({ sender, body, createdAt: at(addDays(anchor, t.day + (n > 0 ? 1 : 0)), `${String(9 + n * 3).padStart(2, "0")}:1${n}`) })) }));
  return plan;
}

const spec = ([key, seller, title, description, priceMinor, category, condition, city, photos, daysAgo]) => ({ key, seller, title, description, priceMinor, category, condition, city, photos, daysAgo });

/** The Marketplace part, built from the day it is first made (marker.market.anchor). Every listing and question passes the app's own checks, or this throws. */
export function buildMarketPlan(anchor) {
  const listings = LISTINGS.map((l) => marketListing(spec(l), "NZD", ["badminton"]));
  const club = marketListing(spec(CLUB_LISTING), "NZD", ["badminton"]);
  const questions = QUESTIONS.map(([listing, asker, body, answer, daysAgo]) => ({ listing, asker, ...marketQuestion(body, answer), askedAt: at(addDays(anchor, -daysAgo), "20:40"), answeredAt: at(addDays(anchor, -daysAgo + 1), "07:55") }));
  const [listing, buyer, daysAgo] = REQUEST;
  const request = { listing, buyer, at: at(addDays(anchor, -daysAgo), "21:10") };
  const members = [...new Set([...listings.map((l) => l.seller), ...questions.map((q) => q.asker), buyer])].sort((a, b) => a - b);
  return { anchor, listings, club, questions, request, members };
}

/** The Three Wolves part of --market-for three-wolves. The club's currency and sports are its own. */
export function buildWolvesPlan(anchor, currency, sports) {
  return WOLVES.map((w, n) => ({
    first: w[0], last: w[1], email: wolfEmail(w), createdAt: at(addDays(anchor, -40 + n * 3), "19:30"),
    listing: marketListing(spec([w[2], n, ...w.slice(3)]), currency, sports),
  }));
}

function marketPlanCounts(m) {
  const all = [...m.listings, m.club];
  const photos = all.reduce((n, l) => n + l.photos.length, 0);
  return {
    market_members: m.members.length, market_listings: all.length, market_listing_photos: photos, player_photos: photos,
    market_questions: m.questions.length, market_commitments: 1, market_notices: m.questions.length + 1,
  };
}

/** Rows the plan makes, per table. */
function planCounts(plan) {
  const variants = plan.products.reduce((n, p) => n + p.variants.length, 0);
  return {
    tenants: 1, tenant_modules: MODULES.length, club_settings: 2, club_plans: 1, players: plan.people.length, club_members: plan.people.length,
    club_roles: Object.keys(ROLES).length, sessions: plan.sessions.length, memberships: plan.memberships.length, attendance: plan.attendance.length,
    bookings: plan.bookings.length, arena_pairs: plan.pairs.length, arena_pair_members: plan.pairs.length * 2, arena_challenges: plan.games.length + 2,
    arena_player_ranks: plan.ranks.length, shop_products: plan.products.length, shop_variants: variants, shop_stock_log: variants,
    shop_orders: plan.orders.length, shop_order_items: plan.orders.length, message_threads: plan.threads.length,
    messages: plan.threads.reduce((n, t) => n + t.messages.length, 0), social_profiles: plan.profiles.length, social_follows: plan.follows.length,
    social_posts: plan.posts.length, social_comments: plan.comments.length, social_kudos: plan.kudos.length,
  };
}

// ---------------------------------------------------------------------------
// The Marketplace, shared with seed-review-demo.mjs: rows as lib/marketplace
// writes them (members.ts, listings.ts, questions.ts, commitments.ts,
// notices.ts), written directly. Nothing sends: market_notices is the in-app
// list only (lib/marketplace/notices.ts).
// ---------------------------------------------------------------------------

// Flat drawings on a light ground, for listing photos with no file anywhere.
const svg = (bg, body) => `<rect width="400" height="400" fill="${bg}"/>${body}`;
const DRAWINGS = {
  racquet: svg("#e9eef2", `<ellipse cx="200" cy="130" rx="78" ry="100" fill="none" stroke="#1d3b57" stroke-width="14"/><path d="M200 230 L200 360" stroke="#1d3b57" stroke-width="16" stroke-linecap="round"/><rect x="186" y="300" width="28" height="70" rx="8" fill="#c9572c"/>`),
  racquet2: svg("#eef0ea", `<ellipse cx="200" cy="130" rx="78" ry="100" fill="none" stroke="#3d5a2a" stroke-width="14"/><path d="M200 230 L200 360" stroke="#3d5a2a" stroke-width="16" stroke-linecap="round"/><rect x="186" y="300" width="28" height="70" rx="8" fill="#e8e2d0"/>`),
  shoes: svg("#f2efe9", `<path d="M60 250 Q70 180 140 190 L210 200 Q260 210 300 250 L340 262 Q356 270 350 290 L70 290 Q54 280 60 250 Z" fill="#ffffff" stroke="#2c3e50" stroke-width="8"/><path d="M70 290 L350 290" stroke="#c9572c" stroke-width="14"/>`),
  bag: svg("#edf1ef", `<rect x="70" y="150" width="260" height="170" rx="40" fill="#1f3550"/><path d="M130 150 Q130 90 200 90 Q270 90 270 150" fill="none" stroke="#1f3550" stroke-width="16"/><rect x="90" y="200" width="220" height="16" fill="#c9572c"/>`),
  tube: svg("#eef2ee", `<rect x="160" y="60" width="80" height="290" rx="20" fill="#2d6a3e"/><rect x="160" y="150" width="80" height="70" fill="#ffffff" opacity=".85"/><circle cx="200" cy="60" r="32" fill="#ffffff" stroke="#2d6a3e" stroke-width="8"/>`),
  strings: svg("#f1f0ec", `<circle cx="200" cy="200" r="120" fill="none" stroke="#9aa3ab" stroke-width="40"/><circle cx="200" cy="200" r="50" fill="#1d3b57"/>`),
  grips: svg("#f3eef0", `<g transform="rotate(-20 200 200)"><rect x="90" y="120" width="220" height="44" rx="22" fill="#7a1f3d"/><rect x="90" y="180" width="220" height="44" rx="22" fill="#e9b949"/><rect x="90" y="240" width="220" height="44" rx="22" fill="#1d3b57"/></g>`),
  shirt: svg("#eef1f4", `<path d="M140 80 L80 120 L104 172 L128 160 L128 320 L272 320 L272 160 L296 172 L320 120 L260 80 Q200 116 140 80 Z" fill="#184467"/>`),
};

/** A drawing as a data: URL. `id` makes each one its own (one file, one photo: player_photos_file_key). */
export function drawingUrl(id, name) {
  if (!DRAWINGS[name]) throw new Error(`no drawing ${name}`);
  return `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 400"><desc>${id}</desc>${DRAWINGS[name]}</svg>`)}`;
}

/** A listing spec checked as the app checks one (checkListing, cleanCity); throws when the app would refuse it. */
export function marketListing(s, currency, sports) {
  const r = checkListing({ title: s.title, description: s.description, priceMinor: s.priceMinor, category: s.category, condition: s.condition, sport: "badminton", photoIds: s.photos.map((_, n) => n + 1) }, { currency, sports });
  if (!r.ok) throw new Error(`listing "${s.title}": ${r.errors.join(", ")}`);
  if (s.city !== null && cleanCity(s.city) !== s.city) throw new Error(`listing "${s.title}": town ${s.city}`);
  if (s.photos.length > MARKET_LIMITS.photos[1]) throw new Error(`listing "${s.title}": too many photos`);
  return { ...s, value: r.value };
}

/** A question and its answer, checked as ask and answer check them: neither may be held or refused. */
export function marketQuestion(body, answer) {
  const q = checkMarketText(body, "question");
  const a = answer === null ? null : checkMarketText(answer, "answer");
  if (!q.ok || q.held || (a && (!a.ok || a.held))) throw new Error(`question "${body}" wouldn't pass the app's check`);
  return { body: q.text, answer: a ? a.text : null };
}

/** Joined the Marketplace: 18+ confirmed and the current rules, under this name. A clash of the random public id draws again. */
export async function writeMarketMember(c, playerId, displayName, ts) {
  for (let attempt = 0; ; attempt++) {
    await c.query("SAVEPOINT market_member");
    try {
      await insert(c, "market_members", { player_id: playerId, public_id: newPublicId(), display_name: displayName, adult_confirmed_at: ts, rules_version: MARKET_RULES_VERSION, created_at: ts, updated_at: ts });
      await c.query("RELEASE SAVEPOINT market_member");
      return;
    } catch (e) {
      await c.query("ROLLBACK TO SAVEPOINT market_member");
      if (e.constraint !== "market_members_public_id_key" || attempt >= 4) throw e;
    }
  }
}

/**
 * A listing, active, made `daysAgo` before `anchor` and lasting the app's 30 days, with its photos: each an approved
 * listing photo of the seller's, filed under the listing's club (what the photo check and an admin's approval leave).
 * `clubListing`: the club's own (the Club badge); `sellerId` is then the owner or admin who listed it.
 */
export async function writeMarketListing(c, { sellerId, clubId, clubListing = false, listing, anchor, photoKey }) {
  const v = listing.value;
  const createdAt = at(addDays(anchor, -listing.daysAgo), "19:15");
  const row = await insert(c, "market_listings", {
    seller_player_id: sellerId, club_id: clubId, seller_club_id: clubListing ? clubId : null, sport: v.sport, category: v.category, condition: v.condition,
    title: v.title, description: v.description, search_text: v.searchText, price_minor: v.priceMinor, currency: v.currency, city: listing.city,
    expires_at: at(addDays(anchor, -listing.daysAgo + MARKET_LIMITS.days), "19:15"), created_at: createdAt, updated_at: createdAt,
  }, "id");
  for (const [n, name] of listing.photos.entries()) {
    const url = drawingUrl(`${photoKey}/${listing.key}/${n + 1}`, name);
    const photo = await insert(c, "player_photos", { tenant_id: clubId, player_id: sellerId, purpose: "market", status: "approved", original_url: url, display_url: url, thumb_url: url, width: 400, height: 400, bytes: url.length, created_at: createdAt }, "id");
    await insert(c, "market_listing_photos", { listing_id: row.id, position: n + 1, photo_id: photo.id });
  }
  return Number(row.id);
}

/** A public question, answered by the seller; the asker's "answered" notice, already read. */
export async function writeMarketQuestion(c, { listingId, askerId, q }) {
  await insert(c, "market_questions", { listing_id: listingId, asker_id: askerId, body: q.body, answer: q.answer, answered_at: q.answer ? q.answeredAt : null, state: "visible", created_at: q.askedAt });
  if (q.answer) await insert(c, "market_notices", { player_id: askerId, kind: "answered", listing_id: listingId, created_at: q.answeredAt, read_at: q.answeredAt });
}

/** A request to buy the seller hasn't answered (the email sentence agreed), and the seller's unread notice. */
export async function writeMarketRequest(c, { listingId, buyerId, sellerId, ts }) {
  await insert(c, "market_commitments", { listing_id: listingId, buyer_id: buyerId, state: "requested", terms_version: 1, email_share_consented_at: ts, created_at: ts, updated_at: ts });
  await insert(c, "market_notices", { player_id: sellerId, kind: "wants_to_buy", listing_id: listingId, created_at: ts });
}

/** The club's Marketplace row on (made if the club was seeded before the module existed). */
export async function marketplaceOn(c, clubId) {
  await c.query(
    `INSERT INTO tenant_modules (tenant_id, module_id, enabled, enabled_at, updated_at) VALUES ($1, 'marketplace', TRUE, now(), now())
     ON CONFLICT (tenant_id, module_id) DO UPDATE SET enabled = TRUE, enabled_at = now(), updated_at = now() WHERE NOT tenant_modules.enabled`,
    [clubId],
  );
}

/** The parameters a statement takes: none when it names none (pg refuses extra ones). */
const withParams = (sql, params) => (/\$\d/.test(sql) ? params : []);

/** Marketplace rows that belong with these listings (`listings`: SQL for their ids) or these people (`people`: SQL for their ids). */
export async function marketCounts(c, listings, people, params) {
  const one = async (sql) => Number((await c.query(sql, withParams(sql, params))).rows[0].count);
  return {
    market_members: await one(`SELECT count(*) FROM market_members WHERE player_id IN (${people})`),
    market_listings: await one(`SELECT count(*) FROM market_listings WHERE id IN (${listings})`),
    market_listing_photos: await one(`SELECT count(*) FROM market_listing_photos WHERE listing_id IN (${listings})`),
    market_questions: await one(`SELECT count(*) FROM market_questions WHERE listing_id IN (${listings}) OR asker_id IN (${people})`),
    market_commitments: await one(`SELECT count(*) FROM market_commitments WHERE listing_id IN (${listings}) OR buyer_id IN (${people})`),
    market_notices: await one(`SELECT count(*) FROM market_notices WHERE listing_id IN (${listings}) OR player_id IN (${people})`),
    market_contact_reveals: await one(`SELECT count(*) FROM market_contact_reveals WHERE listing_id IN (${listings}) OR viewer_id IN (${people}) OR other_id IN (${people})`),
  };
}

/**
 * Takes away the Marketplace rows of these listings and people: reports on them (refused, nothing
 * taken, if a moderator acted on one: the moderation log is append-only), contact reveals, the
 * listings (their photo links, questions, requests and notices go with them), what the people did on
 * other listings, their memberships of the Marketplace and their listing photos.
 */
export async function removeMarket(c, listings, people, params, { reportsToo = "FALSE" } = {}) {
  const q = (sql) => c.query(sql, withParams(sql, params));
  const questions = `SELECT id FROM market_questions WHERE listing_id IN (${listings}) OR asker_id IN (${people})`;
  const reports = `FROM content_reports r WHERE ((${reportsToo}) OR r.reporter_id IN (${people}) OR (r.target_type = 'listing' AND r.target_id IN (${listings})) OR (r.target_type IN ('question', 'answer') AND r.target_id IN (${questions})))`;
  const kept = Number((await q(`SELECT count(*) ${reports} AND (EXISTS (SELECT 1 FROM moderation_actions a WHERE a.report_id = r.id) OR EXISTS (SELECT 1 FROM moderation_evidence e WHERE e.report_id = r.id))`)).rows[0].count);
  if (kept) throw new Exit(1, `${kept} report(s) here have a moderator's action or evidence, which are kept by design (the moderation log is append-only). Nothing was removed; ask lane S.`);
  await q(`DELETE FROM content_reports WHERE id IN (SELECT r.id ${reports})`);
  await q(`DELETE FROM market_contact_reveals WHERE listing_id IN (${listings}) OR viewer_id IN (${people}) OR other_id IN (${people})`);
  await q(`DELETE FROM market_listings WHERE id IN (${listings})`);
  for (const [table, col] of [["market_questions", "asker_id"], ["market_commitments", "buyer_id"], ["market_notices", "player_id"], ["market_members", "player_id"]]) {
    await q(`DELETE FROM ${table} WHERE ${col} IN (${people})`);
  }
  await q(`DELETE FROM player_photos WHERE purpose = 'market' AND player_id IN (${people})`);
}

// ---------------------------------------------------------------------------
// Writing
// ---------------------------------------------------------------------------

export async function insert(c, table, row, returning) {
  const cols = Object.keys(row);
  const { rows } = await c.query(
    `INSERT INTO ${table} (${cols.join(", ")}) VALUES (${cols.map((_, n) => `$${n + 1}`).join(", ")})${returning ? ` RETURNING ${returning}` : ""}`,
    cols.map((k) => row[k]),
  );
  return rows[0];
}

export function moduleRow(tenantId, m, anchorTs) {
  const off = new Set(["calendar-sync", "day-requests", "bank-matching", "card-payments", "finance", "donations", "vision", "integrations", "forms-waivers", "juniors"]);
  const settings = {
    "play-days": { sessionCapacity: 18, bookingCutoffHour: 17, bookingWindowDays: 30, courtsToMaxPlayers: { 1: 6, 2: 12, 3: 18, 4: 22 }, casualOnlyDefaultCourts: 2 },
    memberships: { days: ["tuesday", "thursday"], cycleDays: { monthly: 28, quarterly: 84 }, defaultCourts: { tuesday: 3, thursday: 3 }, startSearchDays: 90, pendingHoldMinutes: 30 },
    "round-robin": { miniGameMaxPlayers: 16 },
  }[m.id] ?? {};
  const enabled = !off.has(m.id);
  return { tenant_id: tenantId, module_id: m.id, enabled, settings: JSON.stringify(settings), enabled_at: enabled ? anchorTs : null, updated_at: anchorTs };
}

async function writeClub(c, plan) {
  const A = plan.anchor;
  const anchorTs = at(addDays(A, -160), "20:00");
  const tenant = await insert(
    c,
    "tenants",
    {
      slug: SLUG, name: "5 Foxes Badminton Club", status: "active", country: "NZ", region: "syd", timezone: "Pacific/Auckland", currency: "NZD",
      languages: ["en"], sports: ["badminton"], payment_mode: "offline", incorporated: "no", stripe_status: "none",
      bank_details: JSON.stringify({ cash_at_hall: true }),
      theme: JSON.stringify({ scheme: "sunset-smash" }),
      terms: JSON.stringify({ short_name: "5 Foxes", contact_email: `hello@${DOMAIN}`, place: "Whanganui, NZ", points_name: "Fox Points", vision_name: "Fox Vision", alpha_name: "Top Fox", silver_name: "Silver Fox", player_name: "Fox", players_name: "Foxes", pair_name: "Den" }),
      created_at: anchorTs, updated_at: anchorTs,
    },
    "id",
  );
  const T = tenant.id;
  for (const m of MODULES) await insert(c, "tenant_modules", moduleRow(T, m, anchorTs));
  await insert(c, "club_settings", { tenant_id: T, key: "booking_lock_days", value: "14", updated_at: anchorTs });
  await insert(c, "club_plans", { tenant_id: T, plan_id: "nz-badminton-free", status: "active", starts_at: anchorTs, note: "5 Foxes test club (scripts/db/seed-five-foxes.mjs)", created_at: anchorTs });

  // People. An address already there (an earlier partial run can't leave one: it's one transaction) is reused.
  const id = new Map();
  for (const p of plan.people) {
    const row = await insert(c, "players", { email: p.email, first_name: p.first, last_name: p.last, leaderboard_visible: p.visible, created_via: "admin", lang: "en", created_at: p.createdAt }, "id");
    id.set(p.i, row.id);
  }
  for (const p of plan.people) {
    await insert(c, "club_members", { tenant_id: T, user_id: id.get(p.i), role: p.role, status: "active", joined_at: p.createdAt, leaderboard_visible: p.visible, updated_at: p.createdAt });
    if (ROLES[p.i]) await insert(c, "club_roles", { tenant_id: T, player_id: id.get(p.i), role: ROLES[p.i], granted_at: p.createdAt, updated_at: p.createdAt });
  }
  const pastDays = new Set(plan.sessions.filter((s) => s.date < A).map((s) => s.date));
  for (const s of plan.sessions) {
    await insert(c, "sessions", {
      tenant_id: T, date: s.date, max_spots: 18, courts: 3, booked_spots: plan.bookings.filter((b) => b.date === s.date).length,
      calendar_summary: s.summary, event_start_time: at(s.date, s.start), event_end_time: at(s.date, s.end), event_location: VENUE,
      registration_locked: pastDays.has(s.date),
    });
  }
  const membershipId = new Map();
  for (const m of plan.memberships) {
    const p = plan.people[m.i];
    const row = await insert(c, "memberships", { tenant_id: T, email: p.email, plan: m.plan, first_name: p.first, last_name: p.last, period_start: m.start, period_end: m.end, status: m.status, day: m.day, recurring: false, renewal_of: m.renewalOf ? membershipId.get(m.renewalOf) : null, created_at: m.createdAt }, "id");
    membershipId.set(m.key, row.id);
  }
  for (const a of plan.attendance) await insert(c, "attendance", { tenant_id: T, session_date: a.date, email: plan.people[a.i].email, source: a.source, verified: true, removed: false, recorded_at: at(a.date, "21:35") });
  for (const b of plan.bookings) {
    const p = plan.people[b.i];
    await insert(c, "bookings", { tenant_id: T, session_date: b.date, first_name: p.first, last_name: p.last, email: p.email, status: "confirmed", created_at: b.createdAt });
  }

  // The Arena.
  const pairId = new Map();
  for (const pr of plan.pairs) {
    const [lo, hi] = [id.get(pr.a), id.get(pr.b)].sort((x, y) => x - y);
    pairId.set(pr.k, (await insert(c, "arena_pairs", { tenant_id: T, player_low: lo, player_high: hi, name: pr.name, formed_at: pr.formedAt }, "id")).id);
    await insert(c, "arena_pair_members", { tenant_id: T, pair_id: pairId.get(pr.k), player_id: lo, active: true });
    await insert(c, "arena_pair_members", { tenant_id: T, pair_id: pairId.get(pr.k), player_id: hi, active: true });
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
  {
    const o = plan.openChallenge;
    const [p1, p2] = sides(o.pair);
    await insert(c, "arena_challenges", { tenant_id: T, posting_pair: pairId.get(o.pair), p1, p2, note: o.note, status: "open", available_until: o.until, posted_by: p2, posted_at: o.postedAt });
    const a = plan.acceptedChallenge;
    const [q1, q2] = sides(a.posting);
    const [b1, b2] = sides(a.accepting);
    await insert(c, "arena_challenges", { tenant_id: T, posting_pair: pairId.get(a.posting), p1: q1, p2: q2, accepting_pair: pairId.get(a.accepting), a1: b1, a2: b2, status: "accepted", available_until: a.until, posted_by: q1, posted_at: a.postedAt, accepted_by: b1, accepted_at: a.acceptedAt });
  }
  for (const r of plan.ranks) await insert(c, "arena_player_ranks", { tenant_id: T, player_id: id.get(r.i), seen_index: r.index, peak_index: r.index, was_tarnished: false, updated_at: at(A, "08:00") });

  // The shop (lib/shop-db.ts: products, one variant per fit and size, the stock set by an admin; cash orders).
  const variantId = new Map();
  for (const p of plan.products) {
    const prod = await insert(c, "shop_products", { tenant_id: T, slug: p.slug, kind: "merch", name_en: p.name, desc_en: p.desc, price_cents: p.price, has_fit: p.fit, has_sizes: p.sizes, active: true, sort: p.sort, images: "[]", created_at: p.createdAt }, "id");
    p.id = prod.id;
    for (const v of p.variants) {
      const row = await insert(c, "shop_variants", { tenant_id: T, product_id: prod.id, fit: v.fit, size: v.size, stock: p.stock - v.sold, reserved: 0, sold: v.sold }, "id");
      variantId.set(`${p.slug}/${v.fit}/${v.size}`, row.id);
      await insert(c, "shop_stock_log", { tenant_id: T, variant_id: row.id, change: `set ${p.stock}`, stock_after: p.stock, by_whom: "admin", created_at: p.createdAt });
    }
  }
  for (const o of plan.orders) {
    const p = plan.people[o.who];
    const prod = plan.products[o.product];
    const order = await insert(c, "shop_orders", { tenant_id: T, player_id: id.get(o.who), email: p.email, name: `${p.first} ${p.last}`, status: o.status, payment_method: "cash", total_cents: prod.price, paid_at: o.paidAt, collected_at: o.collectedAt, created_at: o.createdAt }, "id");
    const fitLabel = prod.fit ? (o.fit === "women" ? "Women's" : "Men's") : "";
    const label = [prod.name, [fitLabel, prod.sizes ? o.size : ""].filter(Boolean).join(" ")].filter(Boolean).join(" — ");
    await insert(c, "shop_order_items", { tenant_id: T, order_id: order.id, product_id: prod.id, variant_id: variantId.get(`${prod.slug}/${o.fit}/${o.size}`), qty: 1, unit_price_cents: prod.price, label });
  }

  // The inbox (lib/messages-db.ts).
  for (const t of plan.threads) {
    const last = t.messages.at(-1);
    const th = await insert(c, "message_threads", {
      tenant_id: T, player_id: id.get(t.who), subject: t.subject, status: "open", started_by: t.by, last_message_at: last.createdAt,
      unread_for_admin: last.sender === "player", unread_for_player: last.sender === "admin", created_at: t.messages[0].createdAt,
    }, "id");
    for (const m of t.messages) await insert(c, "messages", { tenant_id: T, thread_id: th.id, sender: m.sender, body: m.body, created_at: m.createdAt });
  }

  // Social (lib/social: profiles, follows, posts, comments, kudos).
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
  for (const f of plan.follows) await insert(c, "social_follows", { follower_id: id.get(f.from), followee_id: id.get(f.to), created_at: f.createdAt });
  const postId = new Map();
  for (const p of plan.posts) {
    const refKey = p.kind === "match" ? `challenge:${gameId.get(p.game)}:${p.side}` : (p.refKey ?? null);
    postId.set(p.key, (await insert(c, "social_posts", { author_id: id.get(p.author), club_id: T, kind: p.kind, body: p.body, ref_key: refKey, state: "visible", created_at: p.createdAt }, "id")).id);
  }
  for (const m of plan.comments) await insert(c, "social_comments", { post_id: postId.get(m.post), author_id: id.get(m.i), body: m.body, state: "visible", created_at: m.createdAt });
  for (const k of plan.kudos) await insert(c, "social_kudos", { post_id: postId.get(k.post), player_id: id.get(k.i), created_at: k.createdAt });
  return T;
}

/** 5 Foxes' Marketplace: its made-up members join, list, ask and ask to buy. */
async function writeFoxesMarket(c, T, m) {
  const { rows } = await c.query(`SELECT id, email FROM players WHERE email = ANY($1)`, [PEOPLE.map((_, i) => emailOf(i))]);
  const ids = new Map(rows.map((r) => [r.email, r.id]));
  const idOf = (i) => {
    if (!ids.has(emailOf(i))) throw new Exit(1, `${emailOf(i)} is missing from 5 Foxes: run --remove --apply, then --apply.`);
    return ids.get(emailOf(i));
  };
  await marketplaceOn(c, T);
  for (const i of m.members) await writeMarketMember(c, idOf(i), displayNameOf(i), at(addDays(m.anchor, -20 + (i % 7)), "20:05"));
  const listingId = new Map();
  for (const l of m.listings) listingId.set(l.key, await writeMarketListing(c, { sellerId: idOf(l.seller), clubId: T, listing: l, anchor: m.anchor, photoKey: SLUG }));
  await writeMarketListing(c, { sellerId: idOf(m.club.seller), clubId: T, clubListing: true, listing: m.club, anchor: m.anchor, photoKey: SLUG });
  for (const q of m.questions) await writeMarketQuestion(c, { listingId: listingId.get(q.listing), askerId: idOf(q.asker), q });
  const seller = m.listings.find((l) => l.key === m.request.listing).seller;
  await writeMarketRequest(c, { listingId: listingId.get(m.request.listing), buyerId: idOf(m.request.buyer), sellerId: idOf(seller), ts: m.request.at });
}

/** Made-up members of another club (--market-for three-wolves), each joined and with one listing. Returns their ids. */
async function writeWolves(c, club, slug, wolves, anchor) {
  const ids = [];
  for (const w of wolves) {
    const p = await insert(c, "players", { email: w.email, first_name: w.first, last_name: w.last, leaderboard_visible: false, created_via: "admin", lang: "en", created_at: w.createdAt }, "id");
    await insert(c, "club_members", { tenant_id: club.id, user_id: p.id, role: "member", status: "active", joined_at: w.createdAt, leaderboard_visible: false, updated_at: w.createdAt });
    await writeMarketMember(c, p.id, `${w.first} ${w.last[0]}`, at(addDays(anchor, -14), "20:00"));
    await writeMarketListing(c, { sellerId: p.id, clubId: club.id, listing: w.listing, anchor, photoKey: `${SLUG}/${slug}` });
    ids.push(p.id);
  }
  return ids;
}

// ---------------------------------------------------------------------------
// Counting and removing (everything found through the marker)
// ---------------------------------------------------------------------------

const SEEDED_PLAYERS = `SELECT id FROM players WHERE email LIKE '%@${DOMAIN}'`;
/** 5 Foxes' listings (anyone's, the owners' included: they go with the club) and every made-up member's, in any club. `$1` is the club. */
const SEEDED_LISTINGS = `SELECT id FROM market_listings WHERE club_id = $1 OR seller_player_id IN (${SEEDED_PLAYERS})`;

export async function clubTables(c) {
  const { rows } = await c.query(`SELECT table_name AS t FROM information_schema.columns WHERE table_schema = 'public' AND column_name = 'tenant_id' AND table_name NOT LIKE 'pv\\_%' ORDER BY 1`);
  const tables = rows.map((r) => r.t);
  // Children before parents, so the deletes never trip a foreign key.
  const { rows: fks } = await c.query(`SELECT conrelid::regclass::text AS child, confrelid::regclass::text AS parent FROM pg_constraint WHERE contype = 'f' AND conrelid <> confrelid`);
  const order = [];
  const left = new Set(tables);
  while (left.size) {
    const next = [...left].find((t) => !fks.some((f) => f.parent === t && f.child !== t && left.has(f.child)));
    const pick = next ?? [...left][0];
    order.push(pick);
    left.delete(pick);
  }
  return order;
}

async function counts(c, T) {
  const out = {};
  out.tenants = T ? 1 : 0;
  if (T) for (const t of await clubTables(c)) {
    const n = Number((await c.query(`SELECT count(*) FROM ${t} WHERE tenant_id = $1`, [T])).rows[0].count);
    if (n) out[t] = n;
  }
  const one = async (sql, params = []) => Number((await c.query(sql, params)).rows[0].count);
  out.players = await one(`SELECT count(*) FROM players WHERE email LIKE '%@${DOMAIN}'`);
  out.social_profiles = await one(`SELECT count(*) FROM social_profiles WHERE player_id IN (${SEEDED_PLAYERS})`);
  out.social_follows = await one(`SELECT count(*) FROM social_follows WHERE follower_id IN (${SEEDED_PLAYERS}) OR followee_id IN (${SEEDED_PLAYERS})`);
  out.social_posts = await one(`SELECT count(*) FROM social_posts WHERE club_id = $1 OR author_id IN (${SEEDED_PLAYERS})`, [T ?? 0]);
  out.social_comments = await one(`SELECT count(*) FROM social_comments WHERE author_id IN (${SEEDED_PLAYERS}) OR post_id IN (SELECT id FROM social_posts WHERE club_id = $1)`, [T ?? 0]);
  out.social_kudos = await one(`SELECT count(*) FROM social_kudos WHERE player_id IN (${SEEDED_PLAYERS}) OR post_id IN (SELECT id FROM social_posts WHERE club_id = $1)`, [T ?? 0]);
  Object.assign(out, await marketCounts(c, SEEDED_LISTINGS, SEEDED_PLAYERS, [T ?? 0]));
  return out;
}

export const printCounts = (title, n) => {
  console.log(title);
  for (const [k, v] of Object.entries(n)) if (v) console.log(`  ${k.padEnd(22)}${v}`);
};

async function readMarker(c) {
  const { rows } = await c.query(`SELECT t.id, s.value FROM tenants t LEFT JOIN club_settings s ON s.tenant_id = t.id AND s.key = $2 WHERE t.slug = $1`, [SLUG, MARKER_KEY]);
  if (!rows[0]) return null;
  return { tenantId: rows[0].id, marker: rows[0].value };
}

async function remove(c, apply) {
  const found = await readMarker(c);
  if (!found) {
    console.log("5 Foxes isn't here: nothing to remove.");
    return;
  }
  if (!found.marker) throw new Exit(1, `A club with the slug ${SLUG} exists but this script didn't make it (no ${MARKER_KEY} marker). Not touching it.`);
  const T = found.tenantId;
  printCounts(`${apply ? "Removing" : "DRY RUN: would remove"} (club ${T}):`, await counts(c, T));
  const switched = [...(found.marker.socialFor ?? []), ...(found.marker.marketFor ?? [])];
  for (const s of switched) console.log(`  and put back club ${s.tenantId}'s ${Object.keys(s.before).join("/")} module rows as they were`);
  for (const s of found.marker.marketFor ?? []) if (s.members?.length) console.log(`  and the ${s.members.length} made-up members of ${s.slug} and their listings`);
  if (!apply) return;
  // The Marketplace first: listings hold their photos (RESTRICT), and reports on them name the club.
  await removeMarket(c, SEEDED_LISTINGS, SEEDED_PLAYERS, [T], { reportsToo: "r.club_id = $1" });
  for (const t of await clubTables(c)) await c.query(`DELETE FROM ${t} WHERE tenant_id = $1`, [T]);
  await c.query(`DELETE FROM social_club_bans WHERE club_id = $1`, [T]);
  await c.query(`DELETE FROM social_posts WHERE club_id = $1`, [T]);
  await c.query(`DELETE FROM social_kudos WHERE player_id IN (${SEEDED_PLAYERS})`);
  await c.query(`DELETE FROM social_comments WHERE author_id IN (${SEEDED_PLAYERS})`);
  await c.query(`DELETE FROM social_follows WHERE follower_id IN (${SEEDED_PLAYERS}) OR followee_id IN (${SEEDED_PLAYERS})`);
  await c.query(`DELETE FROM user_blocks WHERE blocker_id IN (${SEEDED_PLAYERS}) OR blocked_id IN (${SEEDED_PLAYERS})`);
  await c.query(`DELETE FROM social_posts WHERE author_id IN (${SEEDED_PLAYERS})`);
  await c.query(`DELETE FROM social_profiles WHERE player_id IN (${SEEDED_PLAYERS})`);
  // The made-up members of other clubs (--market-for): their places there.
  await c.query(`DELETE FROM club_roles WHERE player_id IN (${SEEDED_PLAYERS})`);
  await c.query(`DELETE FROM club_members WHERE user_id IN (${SEEDED_PLAYERS})`);
  await c.query(`DELETE FROM players WHERE email LIKE '%@${DOMAIN}'`);
  for (const s of switched) {
    for (const [moduleId, before] of Object.entries(s.before)) {
      await c.query(`DELETE FROM tenant_modules WHERE tenant_id = $1 AND module_id = $2`, [s.tenantId, moduleId]);
      if (before) await c.query(`INSERT INTO tenant_modules SELECT * FROM jsonb_populate_record(NULL::tenant_modules, $1::jsonb)`, [JSON.stringify(before)]);
    }
  }
  await c.query(`DELETE FROM tenants WHERE id = $1`, [T]);
  console.log("Removed. The owners' own accounts were not touched; only their 5 Foxes memberships went with the club.");
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

export class Exit extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

function parseArgs(argv) {
  const o = { apply: false, remove: false, emails: [], socialFor: [], marketFor: [], productionOk: false };
  for (let n = 0; n < argv.length; n++) {
    const a = argv[n];
    if (a === "--apply") o.apply = true;
    else if (a === "--remove") o.remove = true;
    else if (a === "--production-ok-step-11-live") o.productionOk = true;
    else if (a === "--member-email" || a === "--social-for" || a === "--market-for") {
      const v = argv[++n];
      if (!v || v.startsWith("--")) throw new Exit(2, `${a} needs a value.`);
      ({ "--member-email": o.emails, "--social-for": o.socialFor, "--market-for": o.marketFor })[a].push(v.trim());
    } else if (a === "--help" || a === "-h") o.help = true;
    else throw new Exit(2, `Unknown option ${a}. See the header of scripts/db/seed-five-foxes.mjs.`);
  }
  return o;
}

/** JSON with keys sorted: jsonb stores keys in its own order, so compare this way. */
export const canon = (v) => JSON.stringify(v, (_, x) => (x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => a.localeCompare(b))) : x));

/**
 * Another club's module rows as they are now, to put back on --remove. Only the modules no earlier
 * --social-for or --market-for recorded for that club: each row's first state is the one kept, so
 * putting them back in any order restores it exactly.
 */
async function rowsBefore(c, marker, tenantId, moduleIds) {
  const done = new Set([...(marker.socialFor ?? []), ...(marker.marketFor ?? [])].filter((s) => s.tenantId === tenantId).flatMap((s) => Object.keys(s.before)));
  const before = {};
  for (const moduleId of moduleIds.filter((m) => !done.has(m))) {
    before[moduleId] = (await c.query(`SELECT to_jsonb(m) AS row FROM tenant_modules m WHERE tenant_id = $1 AND module_id = $2`, [tenantId, moduleId])).rows[0]?.row ?? null;
  }
  return before;
}

export const nzToday = () => new Date().toLocaleDateString("en-CA", { timeZone: "Pacific/Auckland" });

async function seed(c, o) {
  const found = await readMarker(c);
  if (found && !found.marker) throw new Exit(1, `A club with the slug ${SLUG} exists but this script didn't make it (no ${MARKER_KEY} marker). Not touching it.`);
  const marker = found?.marker ? structuredClone(found.marker) : { script: "seed-five-foxes", version: 1, anchor: nzToday(), owners: [], socialFor: [] };
  marker.marketFor ??= [];
  const plan = buildPlan(marker.anchor);
  const market = buildMarketPlan(marker.market?.anchor ?? nzToday());
  let T = found?.tenantId ?? null;
  const taken = Number((await c.query(`SELECT count(*) FROM players WHERE email = ANY($1)`, [plan.people.map((p) => p.email)])).rows[0].count);
  if (!T && taken) throw new Exit(1, `${taken} @${DOMAIN} accounts exist without the club: run --remove --apply first.`);

  if (T) console.log(`5 Foxes is already seeded (club ${T}, counted from ${marker.anchor}): its content is left as it is.`);
  else if (!o.apply) printCounts(`DRY RUN: would make 5 Foxes (counted from ${marker.anchor}):`, { ...planCounts(plan), ...marketPlanCounts(market) });
  else {
    T = await writeClub(c, plan);
    console.log(`Made 5 Foxes: club ${T}.`);
  }
  // The Marketplace part, once (a club seeded before it gets it now).
  if (T && !marker.market) {
    if (!o.apply) printCounts(`DRY RUN: would add 5 Foxes' Marketplace (dated from ${market.anchor}):`, marketPlanCounts(market));
    else {
      await writeFoxesMarket(c, T, market);
      marker.market = { anchor: market.anchor };
      console.log(`5 Foxes' Marketplace: ${market.listings.length + 1} listings, dated from ${market.anchor}.`);
    }
  }

  // The members passed at run time: memberships only, their accounts untouched.
  for (const email of o.emails) {
    const { rows } = await c.query(`SELECT id, email, first_name, last_name, leaderboard_visible, EXISTS (SELECT 1 FROM social_profiles sp WHERE sp.player_id = p.id) AS social FROM players p WHERE lower(email) = lower($1) AND deleted_at IS NULL`, [email]);
    const p = rows[0];
    if (!p) {
      console.log(`  ${email}: no account with this email, skipped.`);
      continue;
    }
    const social = p.social ? "has a social profile, so sees 5 Foxes in Social" : "has no social profile (Social stays opt-in)";
    if (marker.owners.some((x) => x.userId === p.id)) {
      console.log(`  account ${p.id}: already added; ${social}.`);
      continue;
    }
    const already = T && (await c.query(`SELECT 1 FROM club_members WHERE tenant_id = $1 AND user_id = $2`, [T, p.id])).rows[0];
    if (already) {
      console.log(`  account ${p.id}: already a member of 5 Foxes (not by this script), left as is.`);
      continue;
    }
    if (!o.apply) {
      console.log(`  account ${p.id}: would get a 5 Foxes membership (member, Thursdays); ${social}.`);
      continue;
    }
    const start = onOrBefore(marker.anchor, "thursday");
    await c.query(`INSERT INTO club_members (tenant_id, user_id, role, status, joined_at, leaderboard_visible) VALUES ($1, $2, 'member', 'active', $3, $4)`, [T, p.id, at(marker.anchor, "08:00"), p.leaderboard_visible]);
    const m = await insert(c, "memberships", { tenant_id: T, email: p.email, plan: "monthly", first_name: p.first_name, last_name: p.last_name, period_start: start, period_end: addDays(start, 27), status: "active", day: "thursday", recurring: false, created_at: at(marker.anchor, "08:00") }, "id");
    marker.owners.push({ userId: p.id, membershipId: m.id });
    console.log(`  account ${p.id}: added to 5 Foxes (member, Thursday membership); ${social}.`);
  }

  // Social and Moderation for other clubs, keeping their rows as they were.
  const pilot = new Set(pilotClubs(process.env.SOCIAL_PILOT_TENANTS));
  if (T) pilot.add(T);
  for (const slug of o.socialFor) {
    const club = (await c.query(`SELECT id FROM tenants WHERE slug = $1`, [slug])).rows[0];
    if (!club) {
      console.log(`  --social-for ${slug}: no such club, skipped.`);
      continue;
    }
    pilot.add(club.id);
    if (club.id === T) continue;
    const recorded = marker.socialFor.some((s) => s.tenantId === club.id);
    if (!o.apply) {
      console.log(`  ${slug} (club ${club.id}): would switch Social and Moderation on${recorded ? " (already done)" : ""}.`);
      continue;
    }
    if (!recorded) marker.socialFor.push({ tenantId: club.id, slug, before: await rowsBefore(c, marker, club.id, ["social", "moderation"]) });
    await c.query(
      `INSERT INTO tenant_modules (tenant_id, module_id, enabled, enabled_at, updated_at) SELECT $1, x, TRUE, now(), now() FROM unnest(ARRAY['moderation', 'social']) x
       ON CONFLICT (tenant_id, module_id) DO UPDATE SET enabled = TRUE, enabled_at = now(), updated_at = now() WHERE NOT tenant_modules.enabled`,
      [club.id],
    );
    console.log(`  ${slug} (club ${club.id}): Social and Moderation on.`);
  }

  // The Marketplace and Moderation for other clubs, rows kept as for Social; Three Wolves also gets made-up sellers.
  const marketPilot = new Set(pilotClubs(process.env.MARKET_PILOT_TENANTS));
  if (T) marketPilot.add(T);
  for (const slug of o.marketFor) {
    const club = (await c.query(`SELECT id, currency, sports FROM tenants WHERE slug = $1`, [slug])).rows[0];
    if (!club) {
      console.log(`  --market-for ${slug}: no such club, skipped.`);
      continue;
    }
    marketPilot.add(club.id);
    if (club.id === T) continue;
    const recorded = marker.marketFor.find((s) => s.tenantId === club.id);
    const anchor = recorded?.anchor ?? nzToday();
    const wolves = slug === "three-wolves" ? buildWolvesPlan(anchor, club.currency, club.sports) : [];
    const made = wolves.length ? `, with ${wolves.length} made-up members and their ${wolves.length} listings` : " (no made-up members or listings are made for this club)";
    if (!o.apply) {
      console.log(`  ${slug} (club ${club.id}): would switch the Marketplace and Moderation on${made}${recorded ? " (already done)" : ""}.`);
      continue;
    }
    if (!recorded) {
      const taken = Number((await c.query(`SELECT count(*) FROM players WHERE email = ANY($1)`, [wolves.map((w) => w.email)])).rows[0].count);
      if (taken) throw new Exit(1, `${taken} of the made-up ${slug} members' addresses already have accounts this script didn't record: run --remove --apply first.`);
      const before = await rowsBefore(c, marker, club.id, ["marketplace", "moderation"]);
      marker.marketFor.push({ tenantId: club.id, slug, anchor, before, members: await writeWolves(c, club, slug, wolves, anchor) });
    }
    await c.query(
      `INSERT INTO tenant_modules (tenant_id, module_id, enabled, enabled_at, updated_at) SELECT $1, x, TRUE, now(), now() FROM unnest(ARRAY['marketplace', 'moderation']) x
       ON CONFLICT (tenant_id, module_id) DO UPDATE SET enabled = TRUE, enabled_at = now(), updated_at = now() WHERE NOT tenant_modules.enabled`,
      [club.id],
    );
    console.log(`  ${slug} (club ${club.id}): the Marketplace and Moderation on${recorded ? "" : made.replace(", with", "; made")}.`);
  }

  if (o.apply && canon(marker) !== canon(found?.marker ?? null)) {
    await c.query(
      `INSERT INTO club_settings (tenant_id, key, value, updated_at) VALUES ($1, $2, $3, now()) ON CONFLICT (tenant_id, key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
      [T, MARKER_KEY, JSON.stringify(marker)],
    );
  }
  if (T && (o.apply || found)) printCounts(`Rows now (club ${T}, 5 Foxes):`, await counts(c, T));
  const list = (set) => [...set].sort((a, b) => a - b).join(",");
  const ids = list(pilot);
  const marketIds = list(marketPilot);
  console.log(`\nClubs: five-foxes = ${T ?? "(made by --apply)"}${o.socialFor.length ? `; --social-for: ${o.socialFor.join(", ")}` : ""}${o.marketFor.length ? `; --market-for: ${o.marketFor.join(", ")}` : ""}.`);
  console.log(`The deployment also needs (Vercel env, then redeploy):\n  SOCIAL_PILOT_TENANTS=${T ? ids : `${ids ? `${ids},` : ""}<five-foxes id>`}`);
  console.log(`  MARKET_PILOT_TENANTS=${T ? marketIds : `${marketIds ? `${marketIds},` : ""}<five-foxes id>`}`);
  console.log("Nothing was sent: no email, text or notification, and nothing queued.");
}

/**
 * The safety rules every seed of a made-up club shares (this one and
 * seed-review-demo.mjs): refuses production before connecting (unless step 11
 * is live and the flag was given), refuses a database without the copy
 * marker, then runs `body(c)` in one transaction (read-only for a dry run)
 * under an advisory lock named `name`.
 */
export async function runOnCopy(env, o, name, body) {
  const url = env.POSTGRES_URL;
  if (!url) throw new Exit(2, "POSTGRES_URL is not set.");
  const reasons = productionReasons(env);
  // A URL whose host doesn't say where it connects is refused even with step 11 live: nothing about it can be proved.
  const unreadable = ["POSTGRES_URL", "APP_DATABASE_URL"].flatMap((name) => connectionUrlProblems(name, env[name]));
  if (unreadable.length) throw new Exit(2, `Refusing: ${unreadable.join("; ")}. Give the plain URL of the copy. Nothing was written.`);
  const live = stepElevenLive(env, o.productionOk);
  const refuse = (why) => {
    // Even with step 11 live: --market-for makes made-up members (and their listings) in a club this script didn't
    // create, which on production is a real club with real people. Never there.
    if (live && o.marketFor?.length) {
      throw new Exit(2, `Refusing: this looks like production (${why.join("; ")}), and --market-for would put made-up people into a real club (${o.marketFor.join(", ")}). Switch the Marketplace on there through Admin instead. Nothing was written.`);
    }
    if (live) return;
    throw new Exit(2, `Refusing: this looks like production (${why.join("; ")}). No second club in the shared database until Phase 3 step 11 (TENANT_SCOPE=enforce with APP_DATABASE_URL) is live; run it on a copy. Nothing was written.`);
  };
  if (reasons.length) refuse(reasons);

  const c = await dbClient(url, name);
  await c.connect();
  try {
    await c.query(o.apply ? "BEGIN" : "BEGIN READ ONLY");
    await c.query("SET LOCAL lock_timeout = '5s'");
    const copy = (await c.query(`SELECT value FROM player_settings WHERE key = $1`, [COPY_MARKER_KEY]).catch(() => ({ rows: [] }))).rows[0];
    if (!copy) {
      reasons.push(`the database has no copy marker (player_settings '${COPY_MARKER_KEY}')`);
      refuse(reasons);
    }
    if (reasons.length && live) {
      console.warn(`WARNING: production (${reasons.join("; ")}), allowed only because step 11 is live and --production-ok-step-11-live was given. The owner must approve this run first; stop now if they haven't.`);
    }
    if (o.apply) await c.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [name]);
    if (!o.apply) console.log("DRY RUN (nothing is written; add --apply to write).");
    await body(c);
    await c.query(o.apply ? "COMMIT" : "ROLLBACK");
  } catch (e) {
    await c.query("ROLLBACK").catch(() => {});
    throw e;
  } finally {
    await c.end();
  }
}

export async function main(argv = process.argv.slice(2), env = process.env) {
  const o = parseArgs(argv);
  if (o.help) {
    console.log("See the header of scripts/db/seed-five-foxes.mjs.");
    return;
  }
  await runOnCopy(env, o, "seed-five-foxes", (c) => (o.remove ? remove(c, o.apply) : seed(c, o)));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((e) => {
    console.error(e instanceof Exit ? e.message : e);
    process.exit(e instanceof Exit ? e.code : 1);
  });
}

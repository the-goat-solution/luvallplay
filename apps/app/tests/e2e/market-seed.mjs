// The Marketplace's seed for end-to-end runs and screenshots (Marketplace v2,
// docs/design/marketplace-v2-backend/API.md, "How to seed"): believable
// listings with several photos and delivery options, a question answered, a
// buyer waiting, one of the club's own listings, and trades in every state a
// screen has to show, made through the real API wherever the API can make
// them (so the seed breaks when the contract does):
//
//   completed    Cora sold a racquet to Mia; both rated, so both ratings are public
//   oneSided     Pete sold a shirt to Cora; only Pete has rated (blind: Cora sees "they rated you", not what)
//   awaiting     Mia sold a tube of shuttles to Pete; Pete hasn't said he got it
//   disputed     Cora "sold" a bag to Pete; Pete said it didn't happen
//
// Use it from a script that has the harness running (tests/e2e/market-shots.mjs
// shows how: scripts/e2e/env.mjs's startEnv, then a pg client on env.dbUrl):
//
//   import { seedMarket, serveMarketPhotos } from "./market-seed.mjs";
//   const seeded = await seedMarket({ db, api: `${env.base}/api/v1/app`, PEOPLE, JOIN_CLUB_SQL });
//   await serveMarketPhotos(context);            // a Playwright context: the photos are flat drawings
//   seeded.tokens.member.token                   // sign a page in: localStorage "lp.token"
//   seeded.listings.racquet.id, seeded.trades.completed.id, seeded.members.coach (a Marketplace id)
//
// Run by itself it starts the harness, seeds, checks the seed through the API
// (search, the seller filter, a profile, "my profile", the trades) and prints
// what it made; with --keep it leaves the servers running for a browser:
//
//   (cd ../web && E2E_BUILD=1 pnpm build) && E2E_PG_URL=postgres://postgres:postgres@localhost:5432 node tests/e2e/market-seed.mjs [--keep]
//
// Synthetic people only (scripts/e2e/env.mjs's PEOPLE); email is captured.
import { createHash, randomBytes } from "node:crypto";
import { createRequire } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";

export const MARKET_STORE = "https://shots.public.blob.vercel-storage.com";

// The listings' photos: flat drawings on a light ground (no real product's photos).
const svg = (bg, body) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 400"><rect width="400" height="400" fill="${bg}"/>${body}</svg>`;
const racquet = (bg, frame, grip) =>
  svg(bg, `<ellipse cx="200" cy="130" rx="78" ry="100" fill="none" stroke="${frame}" stroke-width="14"/><path d="M200 230 L200 360" stroke="${frame}" stroke-width="16" stroke-linecap="round"/><rect x="186" y="300" width="28" height="70" rx="8" fill="${grip}"/>`);
export const MARKET_DRAWINGS = {
  racquet: racquet("#e9eef2", "#1d3b57", "#c9572c"),
  racquet2: racquet("#eef0ea", "#3d5a2a", "#e8e2d0"),
  racquet3: racquet("#f1ece6", "#7a1f3d", "#1d3b57"),
  racquet4: racquet("#e8edf3", "#184467", "#e9b949"),
  racquet5: racquet("#eef2ee", "#2d6a3e", "#ffffff"),
  shoes: svg("#f2efe9", `<path d="M60 250 Q70 180 140 190 L210 200 Q260 210 300 250 L340 262 Q356 270 350 290 L70 290 Q54 280 60 250 Z" fill="#ffffff" stroke="#2c3e50" stroke-width="8"/><path d="M70 290 L350 290" stroke="#c9572c" stroke-width="14"/>`),
  shoes2: svg("#ecebe6", `<path d="M60 250 Q70 180 140 190 L210 200 Q260 210 300 250 L340 262 Q356 270 350 290 L70 290 Q54 280 60 250 Z" fill="#f6f6f6" stroke="#184467" stroke-width="8"/><path d="M70 290 L350 290" stroke="#184467" stroke-width="14"/>`),
  bag: svg("#edf1ef", `<rect x="70" y="150" width="260" height="170" rx="40" fill="#1f3550"/><path d="M130 150 Q130 90 200 90 Q270 90 270 150" fill="none" stroke="#1f3550" stroke-width="16"/><rect x="90" y="200" width="220" height="16" fill="#c9572c"/>`),
  tube: svg("#eef2ee", `<rect x="160" y="60" width="80" height="290" rx="20" fill="#2d6a3e"/><rect x="160" y="150" width="80" height="70" fill="#ffffff" opacity=".85"/><circle cx="200" cy="60" r="32" fill="#ffffff" stroke="#2d6a3e" stroke-width="8"/>`),
  grips: svg("#f3eef0", `<g transform="rotate(-20 200 200)"><rect x="90" y="120" width="220" height="44" rx="22" fill="#7a1f3d"/><rect x="90" y="180" width="220" height="44" rx="22" fill="#e9b949"/><rect x="90" y="240" width="220" height="44" rx="22" fill="#1d3b57"/></g>`),
  shirt: svg("#eef1f4", `<path d="M140 80 L80 120 L104 172 L128 160 L128 320 L272 320 L272 160 L296 172 L320 120 L260 80 Q200 116 140 80 Z" fill="#184467"/>`),
};

/** Serves the seed's photo addresses in a Playwright context (the harness has no photo store). */
export async function serveMarketPhotos(context) {
  await context.route(`${MARKET_STORE}/**`, (route) => {
    const name = new URL(route.request().url()).pathname.split("/").pop().replace(/-\d+\.svg$/, "");
    return route.fulfill({ status: 200, headers: { "content-type": "image/svg+xml" }, body: MARKET_DRAWINGS[name] ?? MARKET_DRAWINGS.shirt });
  });
}

/**
 * Seeds the Marketplace. `db`: a connected pg client on the harness's
 * database; `api`: `${env.base}/api/v1/app`; PEOPLE and JOIN_CLUB_SQL from
 * scripts/e2e/env.mjs. Answers the people's session tokens, their Marketplace
 * ids, the listings and the trades.
 */
export async function seedMarket({ db, api, PEOPLE, JOIN_CLUB_SQL }) {
  const tokens = {};
  for (const who of ["member", "coach", "player", "owner", "admin"]) {
    const id = (await db.query(`SELECT id FROM players WHERE email = $1`, [PEOPLE[who].email])).rows[0].id;
    await db.query(JOIN_CLUB_SQL, [id]);
    const token = randomBytes(32).toString("base64url");
    await db.query(`INSERT INTO player_sessions (player_id, token_hash, user_agent, expires_at) VALUES ($1, $2, 'e2e-market-seed', NOW() + INTERVAL '90 days')`, [id, createHash("sha256").update(token).digest("hex")]);
    tokens[who] = { id, token, email: PEOPLE[who].email };
  }
  const call = async (method, p, who, body) => {
    const r = await fetch(`${api}${p}`, { method, headers: { Authorization: `Bearer ${tokens[who].token}`, ...(body ? { "Content-Type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const json = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(`${method} ${p} as ${who}: ${r.status} ${JSON.stringify(json)}`);
    return json;
  };
  await db.query(`UPDATE tenants SET terms = terms || '{"contact_email": "club.desk@e2e.test"}'::jsonb WHERE id = 1`);
  // An approved listing photo of this person's, as the upload and the image check leave it.
  let n = 0;
  const photo = async (who, drawing) => {
    const url = `${MARKET_STORE}/market-photos/${tokens[who].id}/${drawing}-${++n}.svg`;
    return (await db.query(`INSERT INTO player_photos (tenant_id, player_id, purpose, status, original_url, display_url, thumb_url, width, height, bytes) VALUES (1, $1, 'market', 'approved', $2, $2, $2, 1200, 1200, 2000) RETURNING id`, [tokens[who].id, url])).rows[0].id;
  };

  // The owner stays outside (the Join screen); the others are members. Olivia's name is the club's listing's lister only.
  const members = {};
  for (const [who, name] of [["member", "Mia Member"], ["coach", "Cora Coach"], ["player", "Pete Player"], ["admin", "Adam Admin"]]) {
    await call("POST", "/market/me", who, { adultConfirmed: true, rulesVersion: "2026-12-10", displayName: name });
    members[who] = (await call("GET", "/market/me", who)).member.publicId;
  }
  const list = async (who, drawings, body) => {
    const photoIds = [];
    for (const d of drawings) photoIds.push(await photo(who, d));
    return (await call("POST", "/market/listings", who, { clubId: 1, sport: "badminton", city: "Hamilton", photoIds, ...body })).listing;
  };
  // Listings are ordered by when they were made, to the second: a pause keeps the order the same on every run.
  const pause = () => new Promise((r) => setTimeout(r, 1100));
  /** A sale from listing to "marked sold": the buyer asks, the seller accepts and marks it sold. Answers the trade. */
  const sell = async (seller, buyer, listing) => {
    const c = (await call("POST", `/market/listings/${listing.id}/commitments`, buyer, { termsVersion: listing.termsVersion, consentToShareEmail: true })).commitment;
    await call("POST", `/market/commitments/${c.id}/confirm`, seller);
    return (await call("POST", `/market/listings/${listing.id}/sold`, seller)).trade;
  };
  const listings = {};
  const trades = {};

  // ── The trades, oldest first ────────────────────────────────────────────
  listings.soldRacquet = await list("coach", ["racquet3", "racquet4"], { title: "Victor Thruster K 9900, 4U", priceMinor: 12000, category: "racquets", condition: "good", description: "My spare. Strung with BG80 at 26 lb.", deliveryOptions: ["pickup", "meetup"] });
  trades.completed = await sell("coach", "member", listings.soldRacquet);
  await call("POST", `/market/trades/${trades.completed.id}/confirm`, "member");
  await call("POST", `/market/trades/${trades.completed.id}/rating`, "member", { stars: 5, comment: "Exactly as described. Cora brought it to Friday's play day." });
  await call("POST", `/market/trades/${trades.completed.id}/rating`, "coach", { stars: 5, comment: "Paid on the spot, easy to deal with." });
  await pause();
  listings.soldShirt = await list("player", ["shirt"], { title: "Li-Ning club shirt, medium", priceMinor: 2500, category: "clothing", condition: "like_new", description: "Worn once. Too big for me.", city: "Cambridge", deliveryOptions: ["delivery", "meetup"] });
  trades.oneSided = await sell("player", "coach", listings.soldShirt);
  await call("POST", `/market/trades/${trades.oneSided.id}/confirm`, "coach");
  await call("POST", `/market/trades/${trades.oneSided.id}/rating`, "player", { stars: 4, comment: "Friendly, a little late to the meet-up." });
  await pause();
  listings.soldTube = await list("member", ["tube"], { title: "RSL Classic shuttles, tube of 12", priceMinor: 3000, category: "balls_shuttles", condition: "new", description: "Speed 77. Unopened.", deliveryOptions: ["pickup"] });
  trades.awaiting = await sell("member", "player", listings.soldTube);
  await pause();
  listings.soldBag = await list("coach", ["bag"], { title: "Yonex tournament bag, navy", priceMinor: 6000, category: "bags", condition: "good", description: "Holds six racquets and a pair of shoes.", deliveryOptions: ["meetup"] });
  trades.disputed = await sell("coach", "player", listings.soldBag);
  trades.disputed = (await call("POST", `/market/trades/${trades.disputed.id}/dispute`, "player")).trade;
  await pause();

  // ── What is for sale ────────────────────────────────────────────────────
  listings.grips = await list("coach", ["grips"], { title: "Towel grips, 3 unopened", priceMinor: 1200, category: "strings_grips", condition: "new", description: "Bought too many. Still in the packet.", deliveryOptions: ["delivery"] });
  await pause();
  listings.shoes = await list("player", ["shoes", "shoes2"], { title: "Court shoes, size 42, worn twice", priceMinor: 4000, category: "shoes", condition: "like_new", description: "Yonex Power Cushion 65Z. Too small for me, worn for two sessions on a wooden floor.", city: "Cambridge", deliveryOptions: ["pickup"] });
  await pause();
  listings.bag = await list("coach", ["bag"], { title: "Racquet bag, holds 6", priceMinor: 0, category: "bags", condition: "fair", description: "Zip on the side pocket is stiff. Free to someone who'll use it.", deliveryOptions: ["meetup"] });
  await pause();
  // Ten photos, the most a listing takes: the full-screen viewer's longest run.
  listings.bundle = await list("admin", ["racquet", "racquet2", "racquet3", "racquet4", "racquet5", "shoes", "shoes2", "bag", "tube", "grips"], {
    title: "Starter bundle: 2 racquets, shoes, bag",
    priceMinor: 9900,
    category: "other",
    condition: "good",
    description: "Everything my daughter used in her first season. Racquets are Yonex Nanoray, shoes are size 38.",
    city: "Đà Nẵng",
    deliveryOptions: ["delivery", "pickup", "meetup"],
  });
  await pause();
  listings.racquet = await list("member", ["racquet", "racquet2", "racquet3", "racquet4", "racquet5"], {
    title: "Yonex Astrox 88D, 4U, restrung in October",
    priceMinor: 15000,
    category: "racquets",
    condition: "good",
    description: "Restrung with BG66 at 25 lb in October.\n\nLight scuffs on the frame top; no cracks. Original grip under a new towel grip.",
    deliveryOptions: ["delivery", "pickup", "meetup"],
  });
  await pause();
  // A question answered on Mia's racquet, and Pete waiting to buy it.
  const q = (await call("POST", `/market/listings/${listings.racquet.id}/questions`, "player", { body: "Is the grip size G5? And would you post it to Cambridge?" })).question;
  await call("PUT", `/market/questions/${q.id}/answer`, "member", { body: "Yes, G5. I can post it, or meet at Friday's play day." });
  await call("POST", `/market/listings/${listings.racquet.id}/commitments`, "player", { termsVersion: listings.racquet.termsVersion, consentToShareEmail: true });
  // The club's own tube of shuttles (as Admin → Club listings leaves it): no seller block, no trade when it sells.
  const clubPhoto = await photo("owner", "tube");
  const club = (
    await db.query(
      `INSERT INTO market_listings (seller_player_id, club_id, seller_club_id, sport, category, condition, title, description, search_text, price_minor, currency, city, expires_at, delivery_options)
       VALUES ($1, 1, 1, 'badminton', 'balls_shuttles', 'new', 'Yonex AS-30 shuttles, tube of 12', 'From the club''s own stock. Speed 77.', 'yonex as-30 shuttles tube of 12', 3800, 'NZD', 'Hamilton', now() + interval '30 days', '{pickup}') RETURNING id`,
      [tokens.owner.id],
    )
  ).rows[0].id;
  await db.query(`INSERT INTO market_listing_photos (listing_id, position, photo_id) VALUES ($1, 1, $2)`, [club, clubPhoto]);
  listings.club = { id: Number(club) };
  // The trades as they are now, for the one who has something to do in each.
  trades.completed = (await call("GET", `/market/trades/${trades.completed.id}`, "member")).trade;
  trades.oneSided = (await call("GET", `/market/trades/${trades.oneSided.id}`, "coach")).trade;
  trades.awaiting = (await call("GET", `/market/trades/${trades.awaiting.id}`, "player")).trade;
  return { tokens, members, listings, trades, call };
}

// ── Run by itself: start the harness, seed, check, print ─────────────────────
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const APP_DIR = path.resolve(import.meta.dirname, "..", "..");
  const WEB_DIR = path.resolve(APP_DIR, "..", "web");
  const pg = createRequire(path.join(WEB_DIR, "package.json"))("pg");
  process.chdir(WEB_DIR);
  const e2e = await import(path.join(WEB_DIR, "scripts/e2e/env.mjs"));
  const env = await e2e.startEnv({ log: () => {} });
  const db = new pg.Client({ connectionString: env.dbUrl });
  await db.connect();
  const keep = process.argv.includes("--keep");
  // Ctrl-C (or a kill) while it is kept running: the servers it started are stopped with it.
  for (const signal of ["SIGINT", "SIGTERM"]) {
    process.on(signal, () => {
      env.stop();
      process.exit(130);
    });
  }
  let failed = false;
  try {
    const s = await seedMarket({ db, api: `${env.base}/api/v1/app`, PEOPLE: e2e.PEOPLE, JOIN_CLUB_SQL: e2e.JOIN_CLUB_SQL });
    const checks = [];
    const check = (name, ok, got) => {
      checks.push({ name, ok });
      if (!ok) {
        failed = true;
        console.error(`FAILED: ${name}: ${JSON.stringify(got)}`);
      }
    };
    const ids = (r) => r.listings.map((l) => l.id);
    const browse = await s.call("GET", "/market/listings", "player");
    check("browse: every listing for sale, newest first, with cover, seller and delivery options", browse.listings.length === 6 && browse.listings[0].id === s.listings.club.id && browse.listings.every((l) => l.cover && l.deliveryOptions.length > 0), ids(browse));
    const byName = await s.call("GET", `/market/listings?text=${encodeURIComponent("yonex hamilton under 200")}`, "player");
    check("search: a name, a town and a price in one field", byName.search?.price?.max === 200 && ids(byName).includes(s.listings.racquet.id) && !ids(byName).includes(s.listings.shoes.id), [byName.search, ids(byName)]);
    const accents = await s.call("GET", `/market/listings?text=${encodeURIComponent("da nang")}`, "player");
    check("search: accents don't matter", ids(accents).length === 1 && ids(accents)[0] === s.listings.bundle.id, ids(accents));
    const range = await s.call("GET", `/market/listings?text=${encodeURIComponent("30-50")}`, "member");
    check("search: a price range", ids(range).sort().join() === [s.listings.shoes.id, s.listings.club.id].sort().join(), ids(range));
    const sellers = await s.call("GET", `/market/listings?seller=${s.members.coach}`, "member");
    check("browse: one seller's listings", ids(sellers).sort().join() === [s.listings.grips.id, s.listings.bag.id].sort().join(), ids(sellers));
    const bundle = (await s.call("GET", `/market/listings/${s.listings.bundle.id}`, "member")).listing;
    check("a listing: ten photos with sizes, three delivery options, the seller", bundle.photos.length === 10 && bundle.photos.every((p) => p.width === 1200) && bundle.deliveryOptions.length === 3 && bundle.seller.publicId === s.members.admin, bundle);
    const cora = await s.call("GET", `/market/members/${s.members.coach}`, "member");
    check("a profile: ratings as seller and as buyer, sales completed, listings for sale", cora.ratings.asSeller.count === 1 && cora.ratings.asSeller.average === 5 && cora.completedTrades.asSeller === 1 && cora.completedTrades.asBuyer === 1 && cora.listings.length === 2, cora);
    const said = await s.call("GET", `/market/members/${s.members.coach}/ratings`, "player");
    check("a profile's ratings: stars, comment, first name and initial", said.ratings.length === 1 && said.ratings[0].by === "Mia M." && said.ratings[0].stars === 5, said);
    const mine = await s.call("GET", "/market/profile", "member");
    check("my profile: listings in groups, counts, ratings", mine.counts.committed + mine.counts.active === 1 && mine.counts.sold === 1 && mine.listings.sold[0].trade?.status === "awaiting_buyer" && mine.ratings.asBuyer.count === 1, mine.counts);
    check("a trade both rated: both ratings are public", s.trades.completed.status === "completed" && s.trades.completed.myRating?.stars === 5 && s.trades.completed.theirRating?.stars === 5, s.trades.completed);
    check("a trade one side rated: blind", s.trades.oneSided.theirRated === true && s.trades.oneSided.theirRating === null && s.trades.oneSided.canRate === true, s.trades.oneSided);
    check("a trade waiting for its buyer", s.trades.awaiting.status === "awaiting_buyer" && s.trades.awaiting.canConfirm === true && s.trades.awaiting.canDispute === true, s.trades.awaiting);
    check("a disputed trade: nobody rates", s.trades.disputed.status === "disputed" && s.trades.disputed.canRate === false, s.trades.disputed);
    // The notices the trades sent, as the people's inboxes hold them (sent after each answer: a moment's wait).
    await new Promise((r) => setTimeout(r, 1500));
    const inbox = (
      await db.query(
        `SELECT p.first_name AS "to", split_part(m.body, E'\\n', 1) AS title FROM messages m JOIN message_threads t ON t.id = m.thread_id JOIN players p ON p.id = t.player_id
         WHERE m.body ~ '(sold to you|Rate |rated your trade|didn''t happen)' ORDER BY m.id`,
      )
    ).rows;
    check("notices: asked to confirm, asked to rate, told of a rating, told of a dispute", inbox.length >= 9, inbox);
    console.log(JSON.stringify({ base: env.base, members: s.members, listings: Object.fromEntries(Object.entries(s.listings).map(([k, v]) => [k, v.id])), trades: Object.fromEntries(Object.entries(s.trades).map(([k, v]) => [k, v.id])), tradeNotices: inbox, checks: `${checks.filter((c) => c.ok).length}/${checks.length} passed` }, null, 2));
    if (keep && !failed) {
      console.log(`Kept running at ${env.base}. Sign a page in with localStorage "lp.token":`);
      for (const [who, t] of Object.entries(s.tokens)) console.log(`  ${who}: ${t.token}`);
      await new Promise(() => {});
    }
  } catch (e) {
    failed = true;
    console.error(e);
  } finally {
    await db.end().catch(() => {});
    env.stop();
  }
  process.exit(failed ? 1 : 0);
}

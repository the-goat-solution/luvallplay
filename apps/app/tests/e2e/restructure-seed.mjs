// Believable data for the app restructure's screens (docs/design/app-restructure): Home's highlights, Community's
// two tabs, a person's profile with their posts and listings, Me and My stats. Shared by restructure-shots.mjs (the
// screenshots) and check-layout.mjs (the layout sweep), on the journeys' harness (apps/web/scripts/e2e/env.mjs).
//
// - seedBase: play days, messages, the club shop, Social joined (as home-shots.mjs does);
// - seedExtra: posts with photos, kudos and comments (so "highlights" has something to choose), and the Marketplace:
//   listings from three people in several states (for sale, a buyer waiting, a buyer accepted, sold, ended), with
//   photos, a question and the club's own listing;
// - storePhotos: the listings' and posts' photos, flat drawings answered in the browser for the store's address.
// Synthetic people only.
import { createHash, randomBytes } from "node:crypto";

export const STORE = "https://shots.public.blob.vercel-storage.com";

const svg = (bg, body) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 400"><rect width="400" height="400" fill="${bg}"/>${body}</svg>`;
export const DRAWINGS = {
  racquet: svg("#e9eef2", `<ellipse cx="200" cy="130" rx="78" ry="100" fill="none" stroke="#1d3b57" stroke-width="14"/><path d="M200 230 L200 360" stroke="#1d3b57" stroke-width="16" stroke-linecap="round"/><rect x="186" y="300" width="28" height="70" rx="8" fill="#c9572c"/><path d="M140 90 L260 170 M140 170 L260 90 M130 130 L270 130 M200 40 L200 220" stroke="#1d3b57" stroke-width="3" opacity=".5"/>`),
  racquet2: svg("#eef0ea", `<ellipse cx="200" cy="130" rx="78" ry="100" fill="none" stroke="#3d5a2a" stroke-width="14"/><path d="M200 230 L200 360" stroke="#3d5a2a" stroke-width="16" stroke-linecap="round"/><rect x="186" y="300" width="28" height="70" rx="8" fill="#e8e2d0"/>`),
  shoes: svg("#f2efe9", `<path d="M60 250 Q70 180 140 190 L210 200 Q260 210 300 250 L340 262 Q356 270 350 290 L70 290 Q54 280 60 250 Z" fill="#ffffff" stroke="#2c3e50" stroke-width="8"/><path d="M70 290 L350 290" stroke="#c9572c" stroke-width="14"/><path d="M150 200 L170 240 M180 204 L196 244 M210 208 L222 246" stroke="#2c3e50" stroke-width="5"/>`),
  bag: svg("#edf1ef", `<rect x="70" y="150" width="260" height="170" rx="40" fill="#1f3550"/><path d="M130 150 Q130 90 200 90 Q270 90 270 150" fill="none" stroke="#1f3550" stroke-width="16"/><rect x="90" y="200" width="220" height="16" fill="#c9572c"/>`),
  tube: svg("#eef2ee", `<rect x="160" y="60" width="80" height="290" rx="20" fill="#2d6a3e"/><rect x="160" y="150" width="80" height="70" fill="#ffffff" opacity=".85"/><circle cx="200" cy="60" r="32" fill="#ffffff" stroke="#2d6a3e" stroke-width="8"/>`),
  grips: svg("#f3eef0", `<g transform="rotate(-20 200 200)"><rect x="90" y="120" width="220" height="44" rx="22" fill="#7a1f3d"/><rect x="90" y="180" width="220" height="44" rx="22" fill="#e9b949"/><rect x="90" y="240" width="220" height="44" rx="22" fill="#1d3b57"/></g>`),
  shirt: svg("#eef1f4", `<path d="M140 80 L80 120 L104 172 L128 160 L128 320 L272 320 L272 160 L296 172 L320 120 L260 80 Q200 116 140 80 Z" fill="#184467"/>`),
  court: svg("#dfeadf", `<rect x="50" y="90" width="300" height="220" fill="#2d6a3e"/><path d="M50 200 L350 200 M200 90 L200 310 M80 90 L80 310 M320 90 L320 310" stroke="#ffffff" stroke-width="5"/><rect x="50" y="90" width="300" height="220" fill="none" stroke="#ffffff" stroke-width="6"/>`),
  nets: svg("#e7ecf3", `<path d="M60 120 L60 320 M340 120 L340 320" stroke="#1f3550" stroke-width="12" stroke-linecap="round"/><rect x="60" y="130" width="280" height="80" fill="none" stroke="#1f3550" stroke-width="6"/><path d="M100 130 L100 210 M140 130 L140 210 M180 130 L180 210 M220 130 L220 210 M260 130 L260 210 M300 130 L300 210 M60 170 L340 170" stroke="#1f3550" stroke-width="3" opacity=".6"/>`),
};

/** The photo store, answered in the browser: each address's drawing by its file name. */
export async function storePhotos(context) {
  await context.route(`${STORE}/**`, (route) => {
    const name = new URL(route.request().url()).pathname.split("/").pop().replace(/-\d+\.svg$/, "");
    return route.fulfill({ status: 200, headers: { "content-type": "image/svg+xml" }, body: DRAWINGS[name] ?? DRAWINGS.shirt });
  });
}

function nzDate(offsetDays) {
  return new Date(Date.now() + offsetDays * 86_400_000).toLocaleDateString("en-CA", { timeZone: "Pacific/Auckland" });
}
function weekday(day, from) {
  for (let i = from; i < from + 14; i++) if (new Date(`${nzDate(i)}T12:00:00Z`).getUTCDay() === day) return nzDate(i);
  throw new Error("no weekday");
}
const pause = () => new Promise((r) => setTimeout(r, 1100));

export function caller(api) {
  return async (method, p, token, body) => {
    const r = await fetch(`${api}${p}`, { method, headers: { Authorization: `Bearer ${token}`, ...(body ? { "Content-Type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const json = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(`${method} ${p}: ${r.status} ${JSON.stringify(json)}`);
    return json;
  };
}

/** Sessions for Mia, Cora, Pete and Olivia, each in the club. */
export async function seedPeople(db, { PEOPLE, JOIN_CLUB_SQL }) {
  const tokens = {};
  for (const who of ["member", "coach", "player", "owner"]) {
    const id = (await db.query(`SELECT id FROM players WHERE email = $1`, [PEOPLE[who].email])).rows[0].id;
    await db.query(JOIN_CLUB_SQL, [id]);
    const token = randomBytes(32).toString("base64url");
    await db.query(`INSERT INTO player_sessions (player_id, token_hash, user_agent, expires_at) VALUES ($1, $2, 'e2e-shots', NOW() + INTERVAL '90 days')`, [id, createHash("sha256").update(token).digest("hex")]);
    tokens[who] = { id, token };
  }
  return tokens;
}

/** Play days, two more conversations, the club shop, and Social joined with three posts (as home-shots.mjs). */
export async function seedBase(db, call, tokens, { PEOPLE }) {
  const data = (c) => `data:image/svg+xml;base64,${Buffer.from(c).toString("base64")}`;
  for (const from of [15, 22, 29]) {
    for (const [day, start] of [[5, "19:00"], [3, "19:30"]]) {
      await db.query(
        `INSERT INTO sessions (date, max_spots, google_event_id, event_start_time, event_end_time, event_location)
         VALUES ($1::date, 16, 'e2e-' || $1::text, ($1::text || ' ' || $2::text || ':00 Pacific/Auckland')::timestamptz, ($1::text || ' ' || $2::text || ':00 Pacific/Auckland')::timestamptz + INTERVAL '2 hours', 'Pioneer Stadium')
         ON CONFLICT (tenant_id, date) DO NOTHING`,
        [weekday(day, from), start],
      );
    }
  }
  await db.query(`UPDATE day_signup_settings SET paused = FALSE`);
  await db.query(`UPDATE memberships SET period_end = period_end + 28 WHERE email = $1`, [PEOPLE.member.email]);
  for (const [subject, body, unread, hoursAgo] of [
    ["Court change on Friday", "We're on courts 5–8 this Friday while the hall resurfaces 1–4.", true, 3],
    ["Shuttles for the season", "Thanks, I'll bring the new tube of AS-30s on Wednesday.", false, 50],
  ]) {
    const t = await db.query(`INSERT INTO message_threads (player_id, subject, started_by, unread_for_player, last_message_at) VALUES ($1, $2, 'admin', $3, NOW() - make_interval(hours => $4)) RETURNING id`, [tokens.member.id, subject, unread, hoursAgo]);
    await db.query(`INSERT INTO messages (thread_id, sender, body, created_at) VALUES ($1, 'admin', $2, NOW() - make_interval(hours => $3))`, [t.rows[0].id, body, hoursAgo]);
  }
  for (const m of ["shop", "payments-to-check"]) await db.query(`INSERT INTO tenant_modules (tenant_id, module_id, enabled) VALUES (1, $1, TRUE) ON CONFLICT (tenant_id, module_id) DO UPDATE SET enabled = TRUE`, [m]);
  await db.query(`UPDATE shop_products SET images = $1::jsonb, price_cents = 3500 WHERE kind = 'jersey'`, [JSON.stringify([data(DRAWINGS.shirt)])]);
  await db.query(`UPDATE shop_variants SET stock = 6 WHERE product_id IN (SELECT id FROM shop_products WHERE kind = 'jersey')`);
  const tube = (await db.query(`INSERT INTO shop_products (slug, name_en, name_vi, desc_en, desc_vi, price_cents, images, has_fit, has_sizes, sort) VALUES ('yonex-as30-tube', 'Yonex AS-30 shuttles, tube of 12', 'Cầu Yonex AS-30, ống 12 quả', 'Feather, speed 77. The club plays these on Fridays.', 'Cầu lông vũ, tốc độ 77. CLB dùng loại này vào thứ Sáu.', 3800, $1::jsonb, FALSE, FALSE, 2) RETURNING id`, [JSON.stringify([data(DRAWINGS.tube)])])).rows[0].id;
  await db.query(`INSERT INTO shop_variants (product_id, fit, size, stock) VALUES ($1, 'unisex', 'one', 20)`, [tube]);
  const names = { member: "Mia M.", coach: "Cora C.", player: "Pete P.", owner: "Olivia O." };
  for (const [who, name] of Object.entries(names)) await call("POST", "/social/me", tokens[who].token, { displayName: name, visibility: "club", adultConfirmed: true, rulesVersion: "2026-12" });
  const clubId = (await call("GET", "/social/me", tokens.member.token)).clubs[0].id;
  for (const [who, body] of [
    ["owner", "New nets go up on Friday. Thanks to everyone who stayed to pack down last week."],
    ["player", "Anyone keen for doubles before Wednesday's session? I'm there from 7."],
    ["coach", "Footwork drill from Friday: split step on the server's swing, not after it. Try it this week."],
  ]) {
    await call("POST", "/social/posts", tokens[who].token, { clubId, body });
    await pause();
  }
}

/**
 * More of Community (posts with photos, kudos, comments; two of them Mia's own) and the Marketplace. Returns what the
 * screens' addresses need: Mia's and Cora's public ids, and the listings' ids. `only`: "community" stops before the
 * Marketplace (market-v2-serve.mjs seeds its own).
 */
export async function seedExtra(db, call, tokens, only = null) {
  let n = 0;
  const photo = async (who, drawing, purpose) => {
    const url = `${STORE}/${purpose}-photos/${tokens[who].id}/${drawing}-${++n}.svg`;
    return (await db.query(`INSERT INTO player_photos (tenant_id, player_id, purpose, status, original_url, display_url, thumb_url, width, height, bytes) VALUES (1, $1, $3, 'approved', $2, $2, $2, 400, 400, 2000) RETURNING id`, [tokens[who].id, url, purpose])).rows[0].id;
  };
  const me = await call("GET", "/social/me", tokens.member.token);
  const cora = await call("GET", "/social/me", tokens.coach.token);
  const clubId = me.clubs[0].id;

  // Community: older posts that people liked (the highlights), and Mia's own.
  const post = async (who, body, drawings = []) => {
    const photoIds = await Promise.all(drawings.map((d) => photo(who, d, "social")));
    const p = (await call("POST", "/social/posts", tokens[who].token, { clubId, body, ...(photoIds.length ? { photoId: photoIds[0], photoIds } : {}) })).post;
    await pause();
    return p.id;
  };
  const kudos = async (id, people, reaction) => { for (const who of people) await call("PUT", `/social/posts/${id}/kudos`, tokens[who].token, reaction ? { reaction } : {}); };
  const comment = (id, who, body) => call("POST", `/social/posts/${id}/comments`, tokens[who].token, { body });
  const nets = await post("owner", "The new nets are up on courts 1 to 4. Come and try them on Friday night.", ["nets", "court"]);
  await kudos(nets, ["member", "coach", "player"]);
  await comment(nets, "player", "They look great. See you Friday.");
  await comment(nets, "member", "Thank you for sorting these out!");
  const mine = await post("member", "First smash clear over the back line tonight. Three months of Cora's footwork drills paying off.", ["court"]);
  await kudos(mine, ["coach", "owner"], "fire");
  await comment(mine, "coach", "Told you. Split step first, always.");
  const mine2 = await post("member", "Does anyone have a spare 4U racquet I could try on Wednesday before I buy one?");
  await kudos(mine2, ["player"]);
  if (only === "community") return { me: me.profile.publicId, other: cora.profile.publicId, post: mine, nets };

  // The Marketplace: Mia, Cora and Pete have joined.
  await db.query(`UPDATE tenants SET terms = terms || '{"contact_email": "club.desk@e2e.test"}'::jsonb WHERE id = 1`);
  for (const [who, name] of [["member", "Mia M."], ["coach", "Cora C."], ["player", "Pete P."]]) {
    await call("POST", "/market/me", tokens[who].token, { adultConfirmed: true, rulesVersion: "2026-12-10", displayName: name });
  }
  const list = async (who, drawings, body) => {
    const l = (await call("POST", "/market/listings", tokens[who].token, { clubId: 1, sport: "badminton", city: "Hamilton", photoIds: await Promise.all(drawings.map((d) => photo(who, d, "market"))), ...body })).listing;
    await pause();
    return l;
  };
  const commit = async (l, who) => (await call("POST", `/market/listings/${l.id}/commitments`, tokens[who].token, { termsVersion: l.termsVersion, consentToShareEmail: true })).commitment;
  // Other people's.
  await list("coach", ["grips"], { title: "Towel grips, 3 unopened", priceMinor: 1200, category: "strings_grips", condition: "new", description: "Bought too many. Still in the packet." });
  const shoes = await list("player", ["shoes"], { title: "Court shoes, size 42, worn twice", priceMinor: 4000, category: "shoes", condition: "like_new", description: "Yonex Power Cushion 65Z. Too small for me, worn for two sessions on a wooden floor.", city: "Cambridge" });
  await list("coach", ["bag"], { title: "Racquet bag, holds 6", priceMinor: 0, category: "bags", condition: "fair", description: "Zip on the side pocket is stiff. Free to someone who'll use it." });
  // Mia's own, one in each state.
  const sold = await list("member", ["shirt"], { title: "Club jersey, women's M, 2025 season", priceMinor: 1500, category: "clothing", condition: "good", description: "Last season's jersey, washed cold." });
  await call("POST", `/market/listings/${sold.id}/sold`, tokens.member.token);
  const ended = await list("member", ["tube"], { title: "Half a tube of AS-30 shuttles", priceMinor: 800, category: "balls_shuttles", condition: "good", description: "Six left, speed 77." });
  await db.query(`UPDATE market_listings SET status = 'expired', expires_at = now() - interval '2 days' WHERE id = $1`, [ended.id]);
  const bag = await list("member", ["bag"], { title: "Shoe bag with a vented pocket", priceMinor: 1000, category: "bags", condition: "like_new", description: "Used for one season." });
  const accepted = await commit(bag, "coach");
  await call("POST", `/market/commitments/${accepted.id}/confirm`, tokens.member.token);
  const racquet = await list("member", ["racquet", "racquet2"], { title: "Yonex Astrox 88D, 4U, restrung in October", priceMinor: 15000, category: "racquets", condition: "good", description: "Restrung with BG66 at 25 lb in October.\n\nLight scuffs on the frame top; no cracks. Original grip under a new towel grip." });
  const q = (await call("POST", `/market/listings/${racquet.id}/questions`, tokens.player.token, { body: "Is the grip size G5? And would you post it to Cambridge?" })).question;
  await call("PUT", `/market/questions/${q.id}/answer`, tokens.member.token, { body: "Yes, G5. I'd rather meet at Friday's play day than post it." });
  await commit(racquet, "player");
  await list("member", ["grips"], { title: "Overgrips, white, pack of 5", priceMinor: 900, category: "strings_grips", condition: "new", description: "Unopened." });
  // The club's own tube of shuttles (as Admin → Club listings leaves it).
  const clubPhoto = await photo("owner", "tube", "market");
  const club = (await db.query(
    `INSERT INTO market_listings (seller_player_id, club_id, seller_club_id, sport, category, condition, title, description, search_text, price_minor, currency, city, expires_at)
     VALUES ($1, 1, 1, 'badminton', 'balls_shuttles', 'new', 'Yonex AS-30 shuttles, tube of 12', 'From the club''s own stock. Speed 77.', 'yonex as-30 shuttles tube of 12', 3800, 'NZD', 'Hamilton', now() + interval '30 days') RETURNING id`,
    [tokens.owner.id],
  )).rows[0].id;
  await db.query(`INSERT INTO market_listing_photos (listing_id, position, photo_id) VALUES ($1, 1, $2)`, [club, clubPhoto]);
  return { me: me.profile.publicId, other: cora.profile.publicId, listing: racquet.id, shoes: shoes.id, post: mine };
}

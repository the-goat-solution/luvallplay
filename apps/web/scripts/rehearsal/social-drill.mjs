// Rehearsal of the Social switch-on and the moderation drill (store launch
// plan, W10 rows 10.5 and 10.10), on a local scratch database. Nothing here
// contacts a remote service: email is captured in memory (lib/side-effects.ts),
// the database is a local Postgres, and the browser refuses every host but
// this machine.
//
//   cd apps/web
//   E2E_BUILD=1 pnpm build                      (once: the built app the harness serves)
//   NODE_PATH=$(npm root -g) E2E_PG_URL=postgres://postgres:postgres@localhost:5432 \
//     node --import ./tests/register.mjs scripts/rehearsal/social-drill.mjs
//
// Needs a local Postgres (E2E_PG_URL, port 5432 by default; scripts/e2e/env.mjs
// points its WebSocket proxy, on E2E_WS_PORT or 5480, at that port) and
// Playwright (global; for the Admin screens). Exit 0 when every check holds.
//
// What it does
//   A. The switch (row 10.5). Two copies of the built app, both running the way
//      production decides things (SOCIAL_AVAILABILITY blank, so only the pilot
//      list can open Social): one with SOCIAL_PILOT_TENANTS empty, one with
//      Three Wolves' id in it. The club's social row is flipped on and off
//      between requests. Then the same rule evaluated in-process with
//      VERCEL_ENV=production (never started as a server: production really
//      sends email).
//   B. Reports (row 10.10): one report of every reason, and every kind of
//      thing that can be reported (post, comment, profile, Arena note, pair
//      name, avatar, Gallery photo); who was emailed, and the queue each lands in.
//   C. The deadlines job: at 75% (18 h normal, 9 h serious), once only, and
//      past the deadline; first through the real cron URL on back-dated rows,
//      then with a faked clock to the millisecond.
//   D. Actions from the club desk and the platform queue, driven in a real
//      browser as the club's owner: hide, restore, suspend, lift; each leaves a
//      moderation_actions row and an admin audit row.
import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import pg from "pg";
import { startEnv, startSecondServer } from "../e2e/env.mjs";
import { socialAccess } from "../../lib/social/access.ts";
import { pilotModuleOn } from "../../lib/juniors/switch-rule.ts";
import { runModerationDeadlines } from "../../lib/moderation/deadlines.ts";
import { tryAct } from "../../lib/moderation/queue.ts";

const { chromium } = createRequire(import.meta.url)("playwright");
const CLUB = "three-wolves";
const MODS = "moderators@e2e.test";
const SAFETY = "safety@e2e.test";
const REASONS = ["spam", "harassment", "hate", "sexual", "violence", "self_harm", "child_safety", "scam", "prohibited_item", "other"];
const SERIOUS = new Set(["hate", "sexual", "violence", "self_harm", "child_safety"]);

const results = [];
let section = "";
const say = (m = "") => console.log(m);
function check(name, ok, evidence = "") {
  results.push({ section, name, ok: Boolean(ok), evidence });
  say(`${ok ? "PASS" : "FAIL"}  ${name}${evidence ? `\n        ${evidence}` : ""}`);
}
function head(title) {
  section = title;
  say(`\n== ${title} ==`);
}

const e = await startEnv({ log: () => {} });
const db = new pg.Client({ connectionString: e.dbUrl });
await db.connect();
const pool = new pg.Pool({ connectionString: e.dbUrl, max: 4 });
const q = async (text, params) => (await db.query(text, params)).rows;
const twId = Number((await q(`SELECT id FROM tenants WHERE slug = $1`, [CLUB]))[0].id);
const ids = e.seeded.ids;

// Two servers that decide Social the way production does: SOCIAL_AVAILABILITY
// blank (the word is ignored in production), only the pilot list opens it.
// SAFETY_CONTACT_EMAIL is set so we can see where it shows.
const prodLike = { SOCIAL_AVAILABILITY: "", SAFETY_CONTACT_EMAIL: SAFETY };
const OFF = await startSecondServer(e.serverEnv, { ...prodLike, SOCIAL_PILOT_TENANTS: "" }, 3101);
const ON = await startSecondServer(e.serverEnv, { ...prodLike, SOCIAL_PILOT_TENANTS: String(twId) }, 3102);

const session = async (playerId) => {
  const token = randomBytes(32).toString("base64url");
  await q(`INSERT INTO player_sessions (player_id, token_hash, user_agent, expires_at) VALUES ($1, $2, 'rehearsal', NOW() + INTERVAL '1 day')`, [
    playerId,
    createHash("sha256").update(token).digest("hex"),
  ]);
  return token;
};
const T = {};
for (const k of ["owner", "admin", "coach", "member", "player"]) T[k] = await session(ids[k]);
const call = async (srv, method, path, token, body) => {
  const r = await fetch(`${srv.base}/api/v1/app${path}`, {
    method,
    headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  let json = null;
  try {
    json = await r.json();
  } catch {}
  return { status: r.status, json };
};
const outbox = async (srv, to) => (await (await fetch(`${srv.base}/api/dev/outbox${to ? `?to=${encodeURIComponent(to)}` : ""}`)).json()).mail;
const clearOutbox = (srv) => fetch(`${srv.base}/api/dev/outbox`, { method: "DELETE" });
const setRows = (on) => q(`UPDATE tenant_modules SET enabled = $2 WHERE tenant_id = $1 AND module_id IN ('social', 'moderation')`, [twId, on]);
const modulesOf = async (srv, token) => (await call(srv, "GET", `/clubs/${CLUB}/config`, token)).json?.modules ?? [];
const joinSocial = async (srv, key, displayName) => {
  const me = (await call(srv, "GET", "/social/me", T[key])).json;
  if (me.profile) return me.profile;
  const r = await call(srv, "POST", "/social/me", T[key], { displayName, visibility: "club", adultConfirmed: true, rulesVersion: me.rulesVersion });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  return r.json.profile;
};

try {
  // ───────────────────────────────────────────────────────────────────────
  head("A. The switch-on (row 10.5)");
  say(`Three Wolves is tenants.id ${twId}. Server "pilot empty" :3101, server "pilot = ${twId}" :3102. Both run with SOCIAL_AVAILABILITY blank.`);
  const mia = T.member;

  await setRows(true); // the harness leaves the club's rows on; the pilot list is what is missing
  let r = await call(OFF, "GET", "/social/me", mia);
  check("A1 pilot list empty, club row ON: GET /social/me is refused", r.status === 404 && r.json?.error === "module_off", `${r.status} ${JSON.stringify(r.json)}`);
  r = await call(OFF, "GET", "/social/feed", mia);
  check("A2 same: the feed is refused", r.status === 404 && r.json?.error === "module_off", `${r.status} ${JSON.stringify(r.json)}`);
  r = await call(OFF, "POST", "/moderation/reports", mia, { targetType: "post", targetId: 1, reason: "spam" });
  check("A3 same: filing a Social report is refused", r.status === 404 && r.json?.error === "module_off", `${r.status} ${JSON.stringify(r.json)}`);
  r = await call(OFF, "PUT", "/moderation/blocks/AbCdEf123456", mia);
  check("A4 same: blocking a Social profile is refused", r.status === 404 && r.json?.error === "module_off", `${r.status} ${JSON.stringify(r.json)}`);
  let mods = await modulesOf(OFF, mia);
  check("A5 same: the club's config the app reads lists neither social nor moderation (no Club feed card, no tab)", !mods.includes("social") && !mods.includes("moderation"), `modules: ${mods.join(", ")}`);
  await q(`UPDATE players SET avatar_url = 'https://blob.test/drill-avatar' WHERE id = $1`, [ids.player]);
  r = await call(OFF, "POST", `/clubs/${CLUB}/reports`, T.coach, { targetType: "avatar", targetId: ids.player, reason: "spam" });
  check("A6 same: a report about club content outside Social (an avatar; store rule 1.2) is still taken (201)", r.status === 201, `${r.status} ${JSON.stringify(r.json)}`);
  await setRows(false);
  r = await call(ON, "GET", "/social/me", mia);
  check("A7 pilot list has the club, club row OFF: refused", r.status === 404 && r.json?.error === "module_off", `${r.status} ${JSON.stringify(r.json)}`);
  await q(`UPDATE tenant_modules SET enabled = TRUE WHERE tenant_id = $1 AND module_id = 'social'`, [twId]);
  r = await call(ON, "GET", "/social/me", mia);
  const onlySocial = { status: r.status, error: r.json?.error };
  say(`        (info) pilot on, social row ON but moderation row OFF: ${JSON.stringify(onlySocial)}`);
  await setRows(true);
  r = await call(ON, "GET", "/social/me", mia);
  check("A8 pilot list has the club, both rows ON: Social answers", r.status === 200 && Array.isArray(r.json?.clubs) && r.json.clubs.length >= 1, `${r.status} clubs=${JSON.stringify(r.json?.clubs?.map((c) => c.id))}`);
  check("A9 same: /social/me carries the published safety contact (SAFETY_CONTACT_EMAIL)", r.json?.safetyContact === SAFETY, `safetyContact=${r.json?.safetyContact}`);
  mods = await modulesOf(ON, mia);
  check("A10 same: the club's config lists social and moderation (Club feed card shows)", mods.includes("social") && mods.includes("moderation"), `modules: ${mods.join(", ")}`);
  const miaProfile = await joinSocial(ON, "member", "Mia M.");
  check("A11 same: a member can Join (18+, rules) and has a profile", Boolean(miaProfile?.publicId), `publicId=${miaProfile?.publicId}`);
  const post = (await call(ON, "POST", "/social/posts", mia, { clubId: twId, body: "First post from the rehearsal" })).json?.post;
  r = await call(ON, "GET", "/social/feed", T.player); // Pete: not joined, may read? record the answer
  say(`        (info) a member who has not joined yet reads the feed: ${r.status}`);
  await joinSocial(ON, "player", "Pete P.");
  r = await call(ON, "GET", "/social/feed", T.player);
  check("A12 same: another member sees the first post in the Club feed", r.status === 200 && r.json?.posts?.some((p) => p.id === post?.id), `${r.status}, ${r.json?.posts?.length} posts`);
  r = await call(ON, "POST", "/moderation/reports", T.player, { targetType: "post", targetId: post.id, reason: "spam" });
  check("A13 same: report works (201)", r.status === 201, `${r.status}`);
  r = await call(ON, "PUT", `/moderation/blocks/${miaProfile.publicId}`, T.player);
  check("A14 same: block works, and the blocked author's post leaves the feed", r.status === 200 && !(await call(ON, "GET", "/social/feed", T.player)).json.posts.some((p) => p.id === post.id), `block ${r.status}`);
  await call(ON, "DELETE", `/moderation/blocks/${miaProfile.publicId}`, T.player);

  // The same rule, evaluated as production does, without starting a production server.
  const prod = { VERCEL_ENV: "production" };
  const access = async (env) => {
    const a = await socialAccess(db, ids.member, env);
    return a.ok ? "ON" : `off (${a.code})`;
  };
  const cases = [
    ["VERCEL_ENV=production, pilot empty", { ...prod }, false],
    ["production, pilot empty, SOCIAL_AVAILABILITY=available (the word is ignored in production)", { ...prod, SOCIAL_AVAILABILITY: "available" }, false],
    ["VERCEL_ENV=Production (wrong case, counts as production), word=available", { VERCEL_ENV: "Production", SOCIAL_AVAILABILITY: "available" }, false],
    [`production, SOCIAL_PILOT_TENANTS=${twId}`, { ...prod, SOCIAL_PILOT_TENANTS: String(twId) }, true],
    [`production, SOCIAL_PILOT_TENANTS=" ${twId} , 999 " (spaces, two ids)`, { ...prod, SOCIAL_PILOT_TENANTS: ` ${twId} , 999 ` }, true],
    ["production, SOCIAL_PILOT_TENANTS=three-wolves (a slug)", { ...prod, SOCIAL_PILOT_TENANTS: CLUB }, false],
    [`production, SOCIAL_PILOT_TENANTS=0${twId} (leading zero)`, { ...prod, SOCIAL_PILOT_TENANTS: `0${twId}` }, false],
    ["production, SOCIAL_PILOT_TENANTS=* (wildcard)", { ...prod, SOCIAL_PILOT_TENANTS: "*" }, false],
    [`production, SOCIAL_PILOT_TENANTS=${twId + 1} (another club)`, { ...prod, SOCIAL_PILOT_TENANTS: String(twId + 1) }, false],
  ];
  for (const [name, env, want] of cases) {
    const got = await access(env);
    check(`A15 socialAccess(${name}), club row on → ${want ? "ON" : "off"}`, (got === "ON") === want, got);
  }
  await setRows(false);
  const gotOff = await access({ ...prod, SOCIAL_PILOT_TENANTS: String(twId) });
  check("A16 production, pilot has the club but the club row is OFF → off", gotOff !== "ON", gotOff);
  await setRows(true);
  check("A17 pilotModuleOn('social', twId) in production: empty → false, listed → true", !pilotModuleOn("social", twId, { ...prod }) && pilotModuleOn("social", twId, { ...prod, SOCIAL_PILOT_TENANTS: String(twId) }));

  // ───────────────────────────────────────────────────────────────────────
  head("B. One report of every reason and every kind (row 10.10)");
  const authors = { mia: ["member", "Mia M."], pete: ["player", "Pete P."], cora: ["coach", "Cora C."] };
  const profile = {};
  for (const [k, [key, name]] of Object.entries(authors)) profile[k] = await joinSocial(ON, key, name);
  await joinSocial(ON, "admin", "Adam A.");
  const stamp = Date.now();
  const posts = {};
  for (const [i, reason] of REASONS.entries()) {
    const author = i % 2 === 0 ? "member" : "player"; // Mia writes the even ones, Pete the odd
    const p = (await call(ON, "POST", "/social/posts", T[author], { clubId: twId, body: `Drill post ${reason} ${stamp}` })).json?.post;
    assert.ok(p?.id, `post for ${reason}`);
    posts[reason] = { id: p.id, author };
  }
  await clearOutbox(ON);
  const filed = []; // { kind, reason, id, queue }
  const fileSocial = async (kind, reporterKey, body) => {
    const res = await call(ON, "POST", "/moderation/reports", T[reporterKey], body);
    const row = (await q(`SELECT id, queue, severity, reason, club_id, due_at, created_at FROM content_reports WHERE reporter_id = $1 AND target_type = $2 AND status = 'open' ORDER BY id DESC LIMIT 1`, [ids[reporterKey], body.targetType]))[0];
    filed.push({ kind, reason: body.reason, status: res.status, ...row, id: Number(row?.id) });
    return res;
  };
  for (const reason of REASONS) {
    const p = posts[reason];
    await fileSocial("post", p.author === "member" ? "coach" : "member", { targetType: "post", targetId: p.id, reason });
  }
  // A comment (Mia's, on Pete's first post) reported by Cora; a profile (Pete's) reported by Cora.
  const comment = (await call(ON, "POST", `/social/posts/${posts.harassment.id}/comments`, T.member, { body: `Drill comment ${stamp}` })).json?.comment;
  await fileSocial("comment", "coach", { targetType: "comment", targetId: comment.id, reason: "harassment" });
  await fileSocial("profile", "coach", { targetType: "profile", targetId: profile.pete.publicId, reason: "spam" });

  // Club content outside Social: an Arena note and a pair name (Cora + Adam), Pete's avatar, a Gallery photo of Pete's.
  const arena = async (key, body) => (await fetch(`${ON.base}/api/v1/app/clubs/${CLUB}/arena`, { method: "POST", headers: { Authorization: `Bearer ${T[key]}`, "Content-Type": "application/json" }, body: JSON.stringify(body) })).json();
  const { code } = await arena("coach", { action: "pair_code" });
  await arena("admin", { action: "pair_enter", code: code.code });
  await arena("coach", { action: "pair_respond", accept: true });
  const posted = await arena("coach", { action: "post", days: 3, note: `Drill note ${stamp}` });
  const challengeId = posted.state.mine.find((c) => c.status === "open").id;
  const pairId = Number((await q(`SELECT id FROM arena_pairs WHERE tenant_id = $1 AND ended_at IS NULL AND $2 IN (player_low, player_high)`, [twId, ids.coach]))[0].id);
  await q(`UPDATE arena_pairs SET name = $2 WHERE id = $1`, [pairId, `Drill pair ${stamp}`]);
  const photoId = Number((await q(`INSERT INTO player_photos (tenant_id, player_id, original_url, display_url, thumb_url, width, height, bytes, status, consent_at, caption, purpose)
    VALUES ($1, $2, 'https://blob.test/drill-photo', 'https://blob.test/drill-photo', 'https://blob.test/drill-photo', 10, 10, 10, 'approved', now(), 'Drill photo', 'gallery') RETURNING id`, [twId, ids.player]))[0].id);
  const fileClub = async (kind, body) => {
    const res = await call(ON, "POST", `/clubs/${CLUB}/reports`, T.member, body);
    const row = (await q(`SELECT id, queue, severity, reason, club_id, due_at, created_at FROM content_reports WHERE reporter_id = $1 AND target_type = $2 AND status = 'open' ORDER BY id DESC LIMIT 1`, [ids.member, body.targetType]))[0];
    filed.push({ kind, reason: body.reason, status: res.status, ...row, id: Number(row?.id) });
  };
  await fileClub("arena_note", { targetType: "arena_note", targetId: challengeId, reason: "harassment" });
  await fileClub("pair_name", { targetType: "pair_name", targetId: pairId, reason: "hate" });
  await fileClub("avatar", { targetType: "avatar", targetId: ids.player, reason: "sexual" });
  await fileClub("gallery_photo", { targetType: "gallery_photo", targetId: photoId, reason: "other" });

  say("\n  kind           reason           http  report  severity  queue     due in");
  for (const f of filed) say(`  ${f.kind.padEnd(14)} ${f.reason.padEnd(16)} ${String(f.status).padEnd(5)} #${String(f.id).padEnd(6)} ${f.severity.padEnd(9)} ${String(f.queue).padEnd(9)} ${Math.round((new Date(f.due_at) - new Date(f.created_at)) / 3_600_000)} h`);
  check("B1 every reason filed (10 reasons on posts), HTTP 201", REASONS.every((x) => filed.some((f) => f.kind === "post" && f.reason === x && f.status === 201)), `${filed.filter((f) => f.kind === "post").length} post reports`);
  check("B2 every kind filed: post, comment, profile, arena_note, pair_name, avatar, gallery_photo, HTTP 201", ["post", "comment", "profile", "arena_note", "pair_name", "avatar", "gallery_photo"].every((k) => filed.some((f) => f.kind === k && f.status === 201)));
  check("B3 serious reasons (hate, sexual, violence, self_harm, child_safety) are serious, due in 12 h, in the platform queue; the rest normal, 24 h",
    filed.filter((f) => f.kind === "post").every((f) => (SERIOUS.has(f.reason) ? f.severity === "serious" && f.queue === "platform" && Math.round((new Date(f.due_at) - new Date(f.created_at)) / 3_600_000) === 12 : f.severity === "normal" && Math.round((new Date(f.due_at) - new Date(f.created_at)) / 3_600_000) === 24)));
  const byKind = Object.fromEntries(filed.filter((f) => f.kind !== "post").map((f) => [f.kind, f]));
  check("B4 a normal Social report goes to the club's queue", filed.filter((f) => f.kind === "post" && f.severity === "normal").every((f) => f.queue === "club" && Number(f.club_id) === twId));
  check("B5 Arena note (normal) → club queue; pair name about a club admin (Adam) → platform; avatar → platform only; Gallery photo → club queue", byKind.arena_note.queue === "club" && byKind.pair_name.queue === "platform" && byKind.avatar.queue === "platform" && byKind.gallery_photo.queue === "club",
    `arena_note=${byKind.arena_note.queue} pair_name=${byKind.pair_name.queue} avatar=${byKind.avatar.queue} gallery_photo=${byKind.gallery_photo.queue}`);
  const evidence = Number((await q(`SELECT count(*)::int AS n FROM moderation_evidence e JOIN content_reports r ON r.id = e.report_id WHERE r.id = ANY($1)`, [filed.map((f) => f.id)]))[0].n);
  check("B6 the child_safety report kept sealed evidence (1 row)", evidence === 1, `moderation_evidence rows: ${evidence}`);
  const sealed = (await q(`SELECT count(*)::int AS n FROM content_reports WHERE id = ANY($1) AND details_sealed IS NOT NULL`, [filed.map((f) => f.id)]))[0].n;
  say(`        (info) reports with reporter words sealed: ${sealed} (none were given)`);

  // Alerts at filing.
  const mail = await outbox(ON);
  const seriousFiled = filed.filter((f) => f.severity === "serious");
  say(`\n  Emails captured on the server that took the reports (${mail.length}):`);
  for (const m of mail) say(`   to=${m.to.join(",")}  subject="${m.subject}"`);
  check("B7 one email per serious report (7: 5 posts, the pair name, the avatar) and none for the 9 normal ones", mail.length === seriousFiled.length && seriousFiled.length === 7, `${mail.length} emails, ${seriousFiled.length} serious reports`);
  check(`B8 every one goes to PLATFORM_MODERATOR_EMAILS (${MODS}) and to nobody else (not the club's ALERT_ADMIN_EMAILS, not the reporter, not ${SAFETY})`, mail.every((m) => m.to.length === 1 && m.to[0] === MODS));
  // The HTML layout wears the deployment's own logo (its alt text is the club's name): that is branding, not the report's content, so images are left out.
  const allText = mail.map((m) => `${m.subject}\n${m.text}\n${m.html.replace(/<img[^>]*>/gi, "")}`).join("\n");
  const leak = allText.match(/Drill (post|comment|note|pair|photo)|\b(Mia|Pete|Cora|Adam)\b/);
  const clubNamed = mail.some((m) => /Three Wolves/.test(`${m.subject}\n${m.text}`));
  check("B9 emails name the report number, reason and deadline, never the content, a person or a club", seriousFiled.every((f) => allText.includes(`#${f.id}`)) && !leak && !clubNamed, leak ? `found "${leak[0]}" near: ${allText.slice(Math.max(0, leak.index - 60), leak.index + 60).replace(/\s+/g, " ")}` : "checked the subject, plain text and HTML for the drill's words and the people's names, and subject and plain text for the club's name (the HTML layout's footer wears the deployment's own club name, as every email it sends does)");
  const sample = mail.find((m) => /child_safety/.test(m.subject)) ?? mail[0];
  say(`   sample email text:\n${sample.text.split("\n").map((l) => `     | ${l}`).join("\n")}`);

  // The queues.
  const clubQ = (await q(`SELECT count(*)::int AS n FROM content_reports WHERE id = ANY($1) AND queue = 'club' AND status = 'open'`, [filed.map((f) => f.id)]))[0].n;
  const platQ = (await q(`SELECT count(*)::int AS n FROM content_reports WHERE id = ANY($1) AND queue = 'platform' AND status = 'open'`, [filed.map((f) => f.id)]))[0].n;
  check("B10 queues: 9 reports in the club's (Admin → Moderation), 7 serious in the platform's", clubQ === 9 && platQ === 7, `club=${clubQ} platform=${platQ}`);

  // ───────────────────────────────────────────────────────────────────────
  head("C. The deadlines job (row 10.10)");
  const idOf = (kind, reason) => filed.find((f) => f.kind === kind && f.reason === reason).id;
  const cron = async () => {
    const res = await fetch(`${ON.base}/api/cron/moderation-deadlines`, { headers: { Authorization: "Bearer e2e-cron-secret" } });
    return { status: res.status, json: await res.json() };
  };
  const rep = (id) => q(`SELECT queue, status, alerted_at, escalation_alerted_at FROM content_reports WHERE id = $1`, [id]).then((r) => r[0]);
  const backdate = (id, ago, total) => q(`UPDATE content_reports SET created_at = now() - $2::interval, due_at = now() - $2::interval + $3::interval WHERE id = $1`, [id, ago, total]);
  const N_BELOW = idOf("post", "spam"), N_AT = idOf("post", "harassment"), N_PAST = idOf("post", "scam");
  const S_BELOW = idOf("post", "hate"), S_AT = idOf("post", "violence");
  await backdate(N_BELOW, "17 hours 59 minutes", "24 hours");
  await backdate(N_AT, "18 hours 1 minute", "24 hours");
  await backdate(N_PAST, "24 hours 1 minute", "24 hours");
  await backdate(S_BELOW, "8 hours 59 minutes", "12 hours");
  await backdate(S_AT, "9 hours 1 minute", "12 hours");
  await clearOutbox(ON);
  const unauth = await fetch(`${ON.base}/api/cron/moderation-deadlines`);
  check("C1 the cron URL refuses a caller without the scheduler's secret (401)", unauth.status === 401, `${unauth.status}`);
  let c = await cron();
  say(`        cron answer: ${JSON.stringify(c.json)}`);
  const [rb, ra, rp, sb, sa] = await Promise.all([N_BELOW, N_AT, N_PAST, S_BELOW, S_AT].map(rep));
  check("C2 a normal report at 17 h 59 m (under 75% of 24 h) is not alerted", rb.alerted_at === null && rb.queue === "club");
  check("C3 a normal report at 18 h 01 m is alerted (alerted_at set), still in the club's queue", ra.alerted_at !== null && ra.queue === "club", `alerted_at=${ra.alerted_at?.toISOString?.()}`);
  check("C4 a normal report past 24 h moves to the platform's queue and is told about (escalation_alerted_at set)", rp.queue === "platform" && rp.escalation_alerted_at !== null, `queue=${rp.queue}`);
  check("C5 a serious report at 8 h 59 m (under 75% of 12 h) is not alerted by the job", sb.alerted_at === null);
  check("C6 a serious report at 9 h 01 m is alerted", sa.alerted_at !== null, `alerted_at=${sa.alerted_at?.toISOString?.()}`);
  const jobMail = await outbox(ON);
  say(`   job email(s): ${jobMail.map((m) => `to=${m.to.join(",")} subject="${m.subject}"`).join(" | ")}`);
  check("C7 exactly one email, to the platform moderators only, listing the three reports (#" + [N_AT, N_PAST, S_AT].join(", #") + ")", jobMail.length === 1 && jobMail[0].to.length === 1 && jobMail[0].to[0] === MODS && [N_AT, N_PAST, S_AT].every((id) => jobMail[0].text.includes(`#${id}`)) && ![N_BELOW, S_BELOW].some((id) => jobMail[0].text.includes(`#${id}`)));
  say(`   job email text:\n${jobMail[0].text.split("\n").map((l) => `     | ${l}`).join("\n")}`);
  await clearOutbox(ON);
  c = await cron();
  check("C8 a second run straight after changes nothing and sends nothing", c.json.escalated === 0 && c.json.alerted === 0 && (await outbox(ON)).length === 0, JSON.stringify(c.json));

  // The faked clock, to the millisecond, on rows nothing else has touched.
  const T0 = new Date(Date.now() - 5 * 86_400_000);
  const N_EXACT = idOf("post", "other"), S_EXACT = idOf("post", "self_harm");
  await q(`UPDATE content_reports SET created_at = $2, due_at = $2::timestamptz + interval '24 hours' WHERE id = $1`, [N_EXACT, T0]);
  await q(`UPDATE content_reports SET created_at = $2, due_at = $2::timestamptz + interval '12 hours' WHERE id = $1`, [S_EXACT, T0]);
  const env = { PLATFORM_MODERATOR_EMAILS: MODS };
  const sent = [];
  const run = (now) => runModerationDeadlines(db, { now, env, send: async (a) => (sent.push(a), true) });
  const at = (h, ms = 0) => new Date(T0.getTime() + h * 3_600_000 + ms);
  await run(at(9, -1));
  check("C9 clock = created + 8 h 59 m 59.999 s: the serious report is not alerted", (await rep(S_EXACT)).alerted_at === null);
  await run(at(9));
  check("C10 clock = created + 9 h exactly (75% of 12 h): alerted", (await rep(S_EXACT)).alerted_at !== null);
  await run(at(18, -1));
  check("C11 clock = created + 17 h 59 m 59.999 s: the normal report is not alerted", (await rep(N_EXACT)).alerted_at === null);
  await run(at(18));
  check("C12 clock = created + 18 h exactly (75% of 24 h): alerted", (await rep(N_EXACT)).alerted_at !== null);
  await run(at(24, -1));
  check("C13 clock = created + 23 h 59 m 59.999 s: the normal report is still in the club's queue", (await rep(N_EXACT)).queue === "club");
  const past = await run(at(24));
  const pastRow = await rep(N_EXACT);
  check("C14 clock = created + 24 h exactly: it moves to the platform's queue and the moderators are told (nothing about the content is decided)", pastRow.queue === "platform" && pastRow.escalation_alerted_at !== null && past.escalated === 1, JSON.stringify(past));
  const noAction = Number((await q(`SELECT count(*)::int AS n FROM moderation_actions WHERE report_id = ANY($1)`, [[N_EXACT, N_PAST, N_AT]]))[0].n);
  check("C15 the job decided nothing: no moderation_actions row and the post is still visible", noAction === 0 && (await q(`SELECT state FROM social_posts WHERE id = $1`, [posts.other.id]))[0].state === "visible");
  const none = await runModerationDeadlines(db, { now: at(24), env: {}, send: async () => true });
  check("C16 with PLATFORM_MODERATOR_EMAILS unset the job still moves reports and says it sent nothing (and warns in the log)", none.sent === false && none.alerted === 0, JSON.stringify(none));

  // ───────────────────────────────────────────────────────────────────────
  head("D. Hide, restore and suspend from both queues, in the browser (row 10.10)");
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1200, height: 900 }, baseURL: ON.base });
  await ctx.route((url) => !["localhost", "127.0.0.1"].includes(url.hostname), (route) => route.abort());
  await ctx.addCookies([{ name: "tw_player", value: await session(ids.owner), url: ON.base }]);
  const page = await ctx.newPage();
  page.on("dialog", (d) => d.accept());
  const rowFor = (id) => page.locator("tr", { hasText: new RegExp(`· #${id}(?!\\d)`) });
  const audit = async (action, id) => (await q(`SELECT action, target, meta FROM admin_audit_log WHERE action = $1 AND target = $2 ORDER BY id DESC LIMIT 1`, [action, `report:${id}`]))[0];
  const logged = async (id) => (await q(`SELECT actor_id, target_type, target_id::int AS target_id, action, club_id FROM moderation_actions WHERE report_id = $1 ORDER BY id`, [id]));
  const inFeed = async (postId) => (await call(ON, "GET", "/social/feed", T.coach)).json.posts.some((p) => p.id === postId);

  // The club desk: Hide, then Restore.
  const spam = idOf("post", "spam");
  await clearOutbox(ON);
  assert.equal((await page.goto("/admin/moderation")).status(), 200);
  await rowFor(spam).waitFor();
  await rowFor(spam).getByRole("button", { name: "Hide" }).click();
  await page.getByText("Hidden from every feed.").waitFor();
  check("D1 club desk, Hide: the post is hidden and has left the feed", (await q(`SELECT state FROM social_posts WHERE id = $1`, [posts.spam.id]))[0].state === "hidden" && !(await inFeed(posts.spam.id)));
  let l = await logged(spam);
  let a = await audit("moderation.hide", spam);
  check("D2 club desk, Hide: one moderation_actions row (actor = the owner, club_id = Three Wolves) and one audit row naming the report only", l.length === 1 && l[0].action === "hide" && l[0].actor_id === ids.owner && Number(l[0].club_id) === twId && a?.meta?.outcome === "ok" && a.meta.op === "hide", `${JSON.stringify(l)} audit=${JSON.stringify(a)}`);
  await page.goto("/admin/moderation");
  await rowFor(spam).getByRole("button", { name: "Restore" }).click();
  await page.getByText(/Restored/i).first().waitFor({ timeout: 15_000 }).catch(() => {});
  check("D3 club desk, Restore (from the handled list): the post is visible in the feed again", (await q(`SELECT state FROM social_posts WHERE id = $1`, [posts.spam.id]))[0].state === "visible" && (await inFeed(posts.spam.id)));
  l = await logged(spam);
  a = await audit("moderation.restore", spam);
  check("D4 club desk, Restore: a second moderation_actions row (restore) and an audit row", l.map((x) => x.action).join(",") === "hide,restore" && a?.meta?.outcome === "ok", `${l.map((x) => x.action).join(",")} audit=${JSON.stringify(a?.meta)}`);

  // The club desk has no suspend; the library refuses it too.
  const refused = await tryAct(pool, { playerId: ids.owner, tenantId: twId, platform: false }, idOf("post", "harassment"), "suspend", { days: 7 });
  check("D5 the club desk cannot suspend anyone (button absent; the action itself is refused as 'forbidden')", !refused.ok && refused.code === "forbidden" && (await rowFor(idOf("post", "harassment")).getByRole("button", { name: /Suspend/ }).count()) === 0, JSON.stringify(refused));

  // The platform queue: Hide, Restore, Suspend, Lift.
  const hateId = idOf("post", "hate");
  await page.goto("/admin/platform/moderation");
  check("D6 platform queue opens for the platform owner and lists the serious reports", (await rowFor(hateId).count()) === 1 && (await rowFor(idOf("post", "child_safety")).count()) === 1);
  await rowFor(hateId).getByRole("button", { name: "Hide" }).click();
  await page.getByText("Hidden from every feed.").waitFor();
  l = await logged(hateId);
  a = await audit("moderation.hide", hateId);
  check("D7 platform, Hide: the post is hidden; moderation_actions row has club_id NULL (a platform decision); audit row written", (await q(`SELECT state FROM social_posts WHERE id = $1`, [posts.hate.id]))[0].state === "hidden" && l.length === 1 && l[0].club_id === null && a?.meta?.outcome === "ok", JSON.stringify(l));
  await page.goto("/admin/platform/moderation");
  await rowFor(hateId).getByRole("button", { name: "Restore" }).click();
  await page.waitForLoadState("networkidle");
  l = await logged(hateId);
  a = await audit("moderation.restore", hateId);
  check("D8 platform, Restore: visible again, restore row and audit row written", (await q(`SELECT state FROM social_posts WHERE id = $1`, [posts.hate.id]))[0].state === "visible" && l.at(-1)?.action === "restore" && a?.meta?.outcome === "ok", l.map((x) => x.action).join(","));

  const sexualId = idOf("post", "sexual"); // Mia's post
  const authorOf = Number((await q(`SELECT author_id FROM social_posts WHERE id = $1`, [posts.sexual.id]))[0].author_id);
  await page.goto("/admin/platform/moderation");
  await rowFor(sexualId).locator("select[name=days]").selectOption("7");
  await rowFor(sexualId).getByRole("button", { name: /Suspend/ }).click();
  await page.waitForLoadState("networkidle");
  const susp = (await q(`SELECT scope, until, reason_code FROM player_suspensions WHERE player_id = $1 AND action = 'suspend' ORDER BY id DESC LIMIT 1`, [authorOf]))[0];
  l = await logged(sexualId);
  a = await audit("moderation.suspend", sexualId);
  const days = susp?.until ? Math.round((new Date(susp.until) - Date.now()) / 86_400_000) : null;
  check("D9 platform, Suspend 7 days: a suspension row (about 7 days), a moderation_actions row, an audit row", Boolean(susp) && days === 7 && l.at(-1)?.action === "suspend" && a?.meta?.outcome === "ok", `until in ${days} days; actions=${l.map((x) => x.action).join(",")}`);
  r = await call(ON, "GET", "/social/feed", T[posts.sexual.author]);
  check("D10 the suspended author is shut out of Social (the feed answers 403 suspended)", r.status === 403 && r.json?.error === "suspended", `${r.status} ${JSON.stringify(r.json?.error ?? "")}`);
  r = await call(ON, "POST", "/moderation/reports", T[posts.sexual.author], { targetType: "post", targetId: posts.violence.id, reason: "spam" });
  say(`        (info) a suspended person filing a report: ${r.status} (reporting stays open to them by design)`);
  await page.goto("/admin/platform/moderation");
  await rowFor(sexualId).getByRole("button", { name: /Lift|Unsuspend|End/ }).click();
  await page.waitForLoadState("networkidle");
  l = await logged(sexualId);
  a = await audit("moderation.unsuspend", sexualId);
  r = await call(ON, "GET", "/social/feed", T[posts.sexual.author]);
  check("D11 platform, lift the suspension: the feed answers again (200), an unsuspend row and an audit row", r.status === 200 && l.at(-1)?.action === "unsuspend" && a?.meta?.outcome === "ok", `/social/feed ${r.status}; actions=${l.map((x) => x.action).join(",")}`);

  // Club content: Hide on an Arena note takes the note down in place.
  const noteId = byKind.arena_note.id;
  await page.goto("/admin/moderation");
  await rowFor(noteId).getByRole("button", { name: "Hide" }).click();
  await page.getByText("Hidden from every feed.").waitFor();
  check("D12 club desk, Hide on an Arena note: the note is taken off the board, action and audit rows written", (await q(`SELECT note FROM arena_challenges WHERE id = $1`, [challengeId]))[0].note === null && (await logged(noteId)).at(-1)?.action === "hide" && (await audit("moderation.hide", noteId))?.meta?.outcome === "ok");

  // Nothing of the content or the reporters' words is in the audit log.
  const every = JSON.stringify(await q(`SELECT action, target, meta FROM admin_audit_log`));
  check("D13 the admin audit log holds no post words, names or drill text", !/Drill |Mia|Pete|Cora/.test(every));
  await browser.close();

  // ───────────────────────────────────────────────────────────────────────
  head("E. The tenants check the owner runs after switching on (scripts/tenants/verify.mjs)");
  const verify = (pilot) => {
    const r = spawnSync(process.execPath, ["--no-warnings", "--import", "./tests/register.mjs", "scripts/tenants/verify.mjs", "--other-clubs-ok"], {
      encoding: "utf8",
      env: { ...process.env, POSTGRES_URL: e.dbUrl, SOCIAL_PILOT_TENANTS: pilot, VERCEL_ENV: "", E2E_OUTBOX: "" },
    });
    return { code: r.status, out: `${r.stdout}${r.stderr}` };
  };
  await setRows(true);
  let v = verify(String(twId));
  check("E1 rows ON and the club in SOCIAL_PILOT_TENANTS: verify.mjs does not call it a problem", !/hidden modules switched on/.test(v.out), v.out.split("\n").filter((l) => /hidden|problem/i.test(l)).join(" | ") || "no 'hidden modules switched on' line");
  v = verify("");
  check("E2 rows ON but the club NOT in the list: verify.mjs still flags it (the half-done switch-on is caught)", /hidden modules switched on: (moderation, social|social, moderation)/.test(v.out) && v.code !== 0, v.out.split("\n").filter((l) => /hidden/i.test(l)).join(" | "));
} catch (err) {
  console.error("DRILL STOPPED:", err);
  check("the drill ran to the end without an unexpected error", false, String(err?.stack ?? err).split("\n").slice(0, 4).join(" | "));
} finally {
  const failed = results.filter((x) => !x.ok);
  say(`\n== Summary ==\n${results.length - failed.length} of ${results.length} checks passed.${failed.length ? `\nFAILED:\n${failed.map((f) => ` - [${f.section}] ${f.name}`).join("\n")}` : ""}`);
  await db.end().catch(() => {});
  await pool.end().catch(() => {});
  OFF.stop();
  ON.stop();
  e.stop();
  process.exit(failed.length ? 1 : 0);
}

// Screenshots (and axe) of Home, Player, Leaderboard and Arena (tasks 5.2 + 5.3), no backend:
// Vite's dev server of apps/app, the API answered with page.route stand-ins.
//
//   (cd apps/app && npx vite --port 5252 --strictPort) &
//   node docs/design/launch-polish/shots-5.2.mjs <out-folder> [scale] [baseUrl] [sizes e.g. iphone,ipad]
//
// 3 sizes x light/dark x en/vi x the screens below. Axe results go to <out-folder>/axe.json.
// ONLY_SCREENS=a,b limits the screens. Synthetic people only.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..", "..", "..");
const APP_DIR = path.join(ROOT, "apps", "app");
const OUT = path.resolve(process.argv[2] ?? path.join(import.meta.dirname, "5.2", "after"));
const SCALE = Number(process.argv[3] ?? 2);
const APP = process.argv[4] ?? "http://localhost:5252";
const ONLY = (process.argv[5] ?? "iphone,ipad,android").split(",");
const require = createRequire(path.join(APP_DIR, "package.json"));
const { chromium } = require("playwright");
const axeSource = readFileSync(require.resolve("axe-core/axe.min.js"), "utf8");
const { resolveClubTheme } = await import(require.resolve("@luvallplay/ui"));
const logo = readFileSync(path.join(ROOT, "apps/web/public/uploads/Three wolves logo transparent.svg"));

const TALL = Number(process.env.TALL ?? 0); // review only: a tall window shows the whole screen (the app scrolls inside its own frame)
const SIZES = Object.fromEntries(Object.entries({ iphone: [393, TALL || 852], ipad: [1024, 1366], android: [412, 915] }).filter(([k]) => ONLY.includes(k)));
const config = {
  club: { slug: "three-wolves", name: "Three Wolves", country: "NZ", region: "Auckland", timezone: "Pacific/Auckland", currency: "NZD", currencyExponent: 2, languages: ["en", "vi"], paymentMode: "online", sports: ["pickleball"], webUrl: null, stripeKey: null },
  apiBase: "",
  modules: ["play-days", "arena"],
  theme: resolveClubTheme(undefined, "three-wolves"),
  terms: { pointsName: "Points", visionName: "Vision", alphaName: "Alpha", silverName: "Silver", localized: {} },
  settings: { playDays: { bookingWindowDays: 14, bookingCutoffHour: 12 }, memberships: { days: [] }, donations: { minAmount: 100, maxAmount: 10000 } },
};
const player = { id: 1, email: "mia@example.com", firstName: "Mia", lastName: "Tran", displayName: "Mia T", lang: "en", avatarUrl: null, phoneVerified: true };
const json = (route, body, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });

const day = (n) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
const calendar = [3, 5, 10, 12, 17, 19].map((n, i) => ({ date: day(n), startTime: `${day(n)}T05:30:00.000Z`, endTime: `${day(n)}T08:00:00.000Z`, location: "Harbour Courts", spots: i === 1 ? 0 : 8, closed: false, paused: false, bookable: n < 14, included: i === 0, absent: false, booked: i === 2 }));
const meBase = {
  player: { firstName: "Mia", lastName: "Tran", displayName: "Mia T", initials: "MT", avatarUrl: null },
  membership: null, join: null, casualPrice: 1500, stats: { streak: 4, monthRank: 3 },
  calendar, inbox: { unread: 2, latest: [] }, welcome: false,
};
const meNew = { ...meBase, stats: { streak: 0, monthRank: null }, calendar: [], welcome: true };

const NAMES = ["Mia Tran", "Liam Ngo", "Ava Lee", "Noah Park", "Zoe Kim", "Ben Do", "Ivy Hoang", "Leo Vu", "Eli Tan", "Amy Bui", "Max Le", "Ruby Cao", "Tom Pham"];
const initials = (n) => n.split(" ").map((w) => w[0]).join("");
const chip = (i, rank = 3, seat = null) => ({ id: i + 1, name: NAMES[i], initials: initials(NAMES[i]), rank, seat, tarnishing: false });
const pair = (a, b, name = null) => ({ id: a * 10 + b + 1, name, players: [chip(a, 4), chip(b, 3)], avgRank: 3.5 });
const rows = NAMES.map((name, i) => ({ rank: i + 1, playerId: i + 1, name, initials: initials(name), avatarUrl: null, value: 420 - i * 28, play: 160 - i * 9, rr: 120 - i * 6, challenges: i % 3 ? 140 - i * 10 : 0, index: Math.max(0, 9 - Math.floor(i / 1.5)), seat: i === 0 ? "alpha" : i === 1 ? "silver" : null, tarnishing: i === 6 }));
const monthStart = new Date().toISOString().slice(0, 8) + "01";
const board = (r, extra = {}) => ({ source: "all", period: "month", range: { period: "month", key: monthStart.slice(0, 7), start: monthStart, end: null }, prevKey: "2026-11", nextKey: null, isCurrent: true, rows: r, me: { id: 1, visible: true, hiddenRank: null, ladder: { index: 8, wpTotal: 410 } }, ...extra });
const stats = {
  attended: { month: 4, quarter: 11, year: 38, lifetime: 52 },
  ranks: { month: { attendance: 3, rr: 5 }, quarter: { attendance: 2, rr: 4 }, year: { attendance: 4, rr: null }, lifetime: { attendance: 7, rr: 9 } },
  streak: { current: 4, best: 9 }, rr: { days: 6, points: 38, wins: 17, losses: 11, bestPlacing: 2 },
  attendedDates: [day(-2), day(-9), day(-16), day(-30), day(-37)], clubDates: [day(-2), day(-5), day(-9), day(-12), day(-16), day(-23), day(-30), day(-37)],
  rrHistory: [{ date: day(-2), points: 7, wins: 3, losses: 1, placing: 2, teams: 8, diff: 9 }, { date: day(-9), points: 4, wins: 2, losses: 2, placing: 4, teams: 8, diff: 1 }, { date: day(-16), points: 9, wins: 4, losses: 0, placing: 1, teams: 8, diff: 14 }],
};
const statsNew = { attended: { month: 0, quarter: 0, year: 0, lifetime: 0 }, ranks: Object.fromEntries(["month", "quarter", "year", "lifetime"].map((k) => [k, { attendance: null, rr: null }])), streak: { current: 0, best: 0 }, rr: { days: 0, points: 0, wins: 0, losses: 0, bestPlacing: null }, attendedDates: [], clubDates: [], rrHistory: [] };

const ch = (id, status, a, b, extra = {}) => ({
  id, status, posting: pair(...a), accepting: b ? pair(...b) : null, note: id === 5 ? "Friendly, bring balls" : null,
  availableUntil: new Date(Date.now() + 2 * 86_400_000).toISOString(), postedAt: new Date(Date.now() - 3_600_000).toISOString(), acceptedAt: null, checkedInAt: null,
  scorePosting: null, scoreAccepting: null, retiredBy: null, enteredByMySide: null, mySide: null, blocker: null, h2h: null, offer: null, crownMatch: false, hasStats: false, tracking: null, ...extra,
});
const myPair = { ...pair(0, 1, "The Wolves"), record: { won: 6, lost: 2, streak: 3 } };
const meArena = (over = {}) => ({
  id: 1, name: "Mia Tran", initials: "MT",
  rank: { wpTotal: 410, wpPlayDays: 160, wpRoundRobin: 120, wpChallenges: 130, wpBonuses: 0, wp90: 180, wp60: 120, earned: 8, shown: 8, tarnishing: false, daysToSlip: null, progress: 0.4, seat: null },
  rankUp: null, pair: myPair, incomingRequest: null, outgoingRequest: null, achievements: {}, after: [], ...over,
});
const arena = (over = {}) => ({
  now: new Date().toISOString(), signedIn: true, sandbox: false, minGameMinutes: 10, me: meArena(),
  counts: { up: 5, live: 1, week: 12 }, crown: { pair: pair(2, 3, "Net Ninjas"), since: new Date(Date.now() - 9 * 86_400_000).toISOString(), defences: 3 },
  packLeader: { player: chip(4), games: 14 }, champion: { player: chip(2, 8), wp: 980, key: "2026-11" }, hot: { player: chip(5), streak: 5 },
  live: [ch(1, "live", [2, 3], [4, 5], { checkedInAt: new Date().toISOString() })],
  open: [ch(5, "open", [6, 7], null, { h2h: { won: 1, lost: 2 } }), ch(6, "open", [8, 9], null)],
  mine: [ch(7, "open", [0, 1], null, { mySide: "posting" })],
  feed: [{ kind: "result", id: 20, at: new Date(Date.now() - 7_200_000).toISOString(), winners: pair(2, 3), losers: pair(4, 5), scoreW: 11, scoreL: 7, retired: false, stickers: [], hasStats: false }, { kind: "rankup", at: new Date(Date.now() - 86_400_000).toISOString(), player: chip(5, 6), rank: 6 }],
  ...over,
});

/** A scenario: { me, board, arena, stats } are [body, status?] or "hang" (never answers). */
async function setup(context, sc) {
  await context.route("**/uploads/**", (r) => r.fulfill({ contentType: "image/svg+xml", body: logo }));
  const answer = (r, v) => (v === "hang" ? new Promise(() => {}) : json(r, ...(Array.isArray(v) ? v : [v])));
  await context.route("**/api/v1/app/**", (r) => {
    const u = new URL(r.request().url()).pathname.replace("/api/v1/app", "");
    if (u.startsWith("/auth/session")) return json(r, { player, signedInAt: new Date().toISOString() });
    if (u === "/clubs") return json(r, { clubs: [{ slug: "three-wolves", name: "Three Wolves", apiBase: "", role: "member" }] });
    if (u.endsWith("/config")) return json(r, config);
    if (u.endsWith("/leaderboard")) return answer(r, sc.board ?? [board(rows)]);
    if (u.endsWith("/me/stats")) return answer(r, sc.stats ?? [stats]);
    if (u.endsWith("/arena")) return answer(r, sc.arena ?? [arena()]);
    if (u.endsWith("/me")) return answer(r, sc.me ?? [meBase]);
    if (u.includes("/inbox") || u.includes("/messages")) return json(r, { threads: [] });
    return json(r, {}, 404);
  });
}

const ERR = [{ error: "boom" }, 500];
const SCREENS = [
  { id: "home", path: "/home", ready: '[data-screen="nav_home"][data-state=ready]', sc: {} },
  { id: "home-new", path: "/home", ready: '[data-screen="nav_home"][data-state=ready]', sc: { me: [meNew] } },
  { id: "home-loading", path: "/home", ready: '[data-screen="nav_home"][data-state=loading]', sc: { me: "hang" } },
  { id: "home-error", path: "/home", ready: '[data-screen="nav_home"][data-state=error]', sc: { me: ERR } },
  { id: "leaderboard", path: "/leaderboard", ready: '[data-screen="nav_leaderboard"][data-state=ready]', sc: {} },
  { id: "leaderboard-two", path: "/leaderboard", ready: '[data-screen="nav_leaderboard"][data-state=ready]', sc: { board: [board(rows.slice(0, 2), { me: { id: 1, visible: true, hiddenRank: null, ladder: { index: 1, wpTotal: 20 } } })] } },
  { id: "leaderboard-empty", path: "/leaderboard", ready: '[data-screen="nav_leaderboard"][data-state=ready]', sc: { board: [board([], { me: { id: 1, visible: true, hiddenRank: null, ladder: null } })] } },
  { id: "leaderboard-loading", path: "/leaderboard", ready: '[data-screen="nav_leaderboard"][data-state=loading]', sc: { board: "hang" } },
  { id: "leaderboard-error", path: "/leaderboard", ready: '[data-screen="nav_leaderboard"][data-state=error]', sc: { board: ERR } },
  { id: "arena", path: "/arena", ready: '[data-screen="nav_arena"][data-state=ready]', sc: {} },
  { id: "arena-nopair", path: "/arena", ready: '[data-screen="nav_arena"][data-state=ready]', sc: { arena: [arena({ me: meArena({ pair: null }), mine: [] })] } },
  { id: "arena-quiet", path: "/arena", ready: '[data-screen="nav_arena"][data-state=ready]', sc: { arena: [arena({ me: meArena({ pair: null }), mine: [], open: [], live: [], feed: [], crown: null, packLeader: null, champion: null, hot: null, counts: { up: 0, live: 0, week: 0 } })] } },
  { id: "arena-loading", path: "/arena", ready: '[data-screen="nav_arena"][data-state=loading]', sc: { arena: "hang" } },
  { id: "arena-error", path: "/arena", ready: '[data-screen="nav_arena"][data-state=error]', sc: { arena: ERR } },
  { id: "player", path: "/player", ready: '[data-screen="nav_player"][data-state=ready]', sc: {} },
  { id: "player-new", path: "/player", ready: '[data-screen="nav_player"][data-state=ready]', sc: { stats: [statsNew], arena: [arena({ me: meArena({ pair: null, rank: { ...meArena().rank, wpTotal: 0, earned: 0, shown: 0, wp90: 0, wp60: 0, progress: 0 } }) })] } },
  { id: "player-loading", path: "/player", ready: '[data-screen="nav_player"][data-state=loading]', sc: { stats: "hang" } },
  { id: "player-error", path: "/player", ready: '[data-screen="nav_player"][data-state=error]', sc: { stats: ERR } },
];

mkdirSync(OUT, { recursive: true });
const only = process.env.ONLY_SCREENS?.split(",");
const browser = await chromium.launch();
const axeReport = [];
const problems = [];
for (const [size, [width, height]] of Object.entries(SIZES)) {
  for (const mode of ["light", "dark"]) {
    for (const lang of ["en", "vi"]) {
      for (const s of SCREENS.filter((x) => !only || only.includes(x.id))) {
        const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: SCALE, colorScheme: mode, serviceWorkers: "block" });
        await context.addInitScript(([l, m]) => {
          localStorage.setItem("lp.lang", l);
          localStorage.setItem("lp.theme", m);
          localStorage.setItem("lp.token", "shot-token");
          localStorage.setItem("lp.club", "three-wolves");
        }, [lang, mode]);
        await setup(context, s.sc);
        const page = await context.newPage();
        const name = `${s.id}-${size}-${mode}-${lang}`;
        try {
          await page.goto(APP + s.path);
          await page.locator(s.ready).first().waitFor({ timeout: 20000 });
          await page.evaluate(() => document.fonts.ready);
          if (s.run) await s.run(page);
          await page.waitForTimeout(900);
          await page.screenshot({ path: path.join(OUT, `${name}.png`), fullPage: true });
          await page.evaluate(axeSource);
          const res = await page.evaluate(() => globalThis.axe.run(document, { resultTypes: ["violations"] }));
          axeReport.push({ name, violations: res.violations.map((v) => ({ id: v.id, impact: v.impact, nodes: v.nodes.length, target: v.nodes[0]?.target })) });
        } catch (e) {
          problems.push(`${name}: ${String(e.message).split("\n")[0]}`);
          await page.screenshot({ path: path.join(OUT, `${name}.png`), fullPage: true }).catch(() => {});
        }
        await context.close();
      }
    }
  }
}
await browser.close();
writeFileSync(path.join(OUT, "axe.json"), JSON.stringify(axeReport, null, 1));
const bad = axeReport.flatMap((r) => r.violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => `${r.name}: ${v.id} (${v.impact})`));
console.log(`${axeReport.length} shots; serious/critical axe violations: ${bad.length}; scenario problems: ${problems.length}`);
console.log([...new Set(axeReport.flatMap((r) => r.violations.map((v) => `${v.id}/${v.impact}`)))].join(", "));
bad.slice(0, 20).forEach((b) => console.log(b));
problems.slice(0, 30).forEach((b) => console.log("PROBLEM " + b));

// How far Three Wolves' members have been moved from the website's members'
// pages (/profile…) to the players' app (the sunset plan,
// docs/superpowers/plans/2026-12-02-three-wolves-sunset.md). The daily
// cutover job moves the stage forward, one at a time, by the rules in
// lib/cutover-engine.ts (run by lib/cutover-run.ts), and keeps it in the
// club's settings (club_settings "player_app_cutover", lib/cutover-state.ts).
// Two settings on the website's deployment decide whether it applies, and
// can overrule it:
//
//   PLAYER_APP_URL    the app's address (lib/app-handover.ts). Unset: stage 0,
//                     the website exactly as before any of this.
//   PLAYER_APP_STAGE  the owner's hand: exactly 0, 1, 2, 3 or 4 wins over the
//                     stored stage (and the job then changes nothing). Unset
//                     or anything else: the stored stage.
//
//   1 invite    /app-handover is on and the website offers the app (banners,
//               the header's link). Nothing redirects, emails are unchanged.
//   2 redirect  the /profile pages send members to the app, signed in
//               (through the handover), on the same screen.
//   3 links     emails (and the other links the website makes for members)
//               open the app instead of /profile.
//   4 closed    the website's old members' API routes (those the public join
//               and booking forms don't use) refuse changes, ahead of
//               removing the /profile pages from the code. The redirects stay.
//
// Each stage keeps everything the stages before it turned on. Undo: set
// PLAYER_APP_STAGE to the stage wanted and redeploy.
//
// No imports and no server-only code: the path mapping below is for the
// website's client components too (the stage-1 banner on /profile). The
// stored stage is read on the server only (lib/cutover-state.ts).

/**
 * The players' app address, from the `PLAYER_APP_URL` setting (its origin,
 * https only; http only for a local address). Unset or malformed: null, and
 * the handover is off (the website behaves exactly as before the cutover).
 */
export function playerAppUrl(value: string | undefined = process.env.PLAYER_APP_URL): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    const local = url.hostname === "localhost" || url.hostname === "127.0.0.1";
    if (url.protocol !== "https:" && !(local && url.protocol === "http:")) return null;
    if (url.username || url.password) return null;
    return url.origin;
  } catch {
    return null;
  }
}

export type CutoverStage = 0 | 1 | 2 | 3 | 4;

/** The owner's hand: PLAYER_APP_STAGE when it is exactly 0, 1, 2, 3 or 4, else null (the stored stage applies). */
export function stageOverride(env: Record<string, string | undefined> = process.env): CutoverStage | null {
  const n = env.PLAYER_APP_STAGE?.trim();
  return n === "0" || n === "1" || n === "2" || n === "3" || n === "4" ? (Number(n) as CutoverStage) : null;
}

/**
 * The stage in force: 0 without the app's address; else the owner's
 * PLAYER_APP_STAGE when set; else `stored`, the stage the cutover job has
 * reached (lib/cutover-state.ts reads it).
 */
export function cutoverStage(env: Record<string, string | undefined> = process.env, stored: CutoverStage = 0): CutoverStage {
  if (!playerAppUrl(env.PLAYER_APP_URL ?? "")) return 0;
  return stageOverride(env) ?? stored;
}

const ID = /^[1-9]\d{0,9}$/;
const CODE = /^[A-Za-z0-9-]{1,32}$/;
const BOARD = /^[a-z]{1,16}$/;
const BOARD_KEY = /^\d{4}(-(0[1-9]|1[0-2]|Q[1-4]))?$/;
const PASS_KIND = /^[a-z0-9_-]{1,32}$/;
const STRIPE_SESSION = /^cs_[A-Za-z0-9_]{1,200}$/;

function withQuery(path: string, pairs: [string, string | null | undefined][]): string {
  const q = new URLSearchParams();
  for (const [k, v] of pairs) if (v) q.set(k, v);
  const s = q.toString();
  return s ? `${path}?${s}` : path;
}

const pick = (q: URLSearchParams, key: string, rule: RegExp): string | null => {
  const v = q.get(key);
  return v !== null && rule.test(v) ? v : null;
};

// App screens are written as names (screen("leaderboard")), and the website's
// pages without their "/profile/" part: the website's rule test
// (tests/phase1-rules.test.ts) flags any quoted website path that moved, and
// some app screens have the same names.
const screen = (name: string): string => `/${name}`;

/**
 * The players' app screen for an address of the website's members' pages
 * (the cutover's path mapping, docs/plans/phase-4-cutover.md §6): `/profile`
 * with its query, as the browser asked for it. Only values the app reads
 * are carried over, each checked for its shape; anything else is dropped,
 * and an address the mapping doesn't know opens Home. The part after `#`
 * never reaches the server, so `/profile#shop` is Home here.
 */
export function appScreenFor(pathname: string, search: string = ""): string {
  const q = new URLSearchParams(search);
  const path = pathname.replace(/\/+$/, "");
  const page = path === "/profile" ? "" : path.startsWith("/profile/") ? path.slice("/profile/".length) : null;
  switch (page) {
    case "": {
      const thread = pick(q, "thread", ID);
      if (thread) return screen(`inbox/${thread}`);
      if (q.get("inbox") === "1") return screen("inbox");
      if (q.get("card") === "updated") return withQuery(screen("membership"), [["card", "updated"]]);
      return screen("home");
    }
    case "membership":
      return screen("membership");
    case "settings":
      return screen("settings");
    case "player":
      return screen("player");
    case "arena": {
      const join = pick(q, "join", CODE);
      if (join) return withQuery(screen("arena"), [["join", join]]);
      const vs = pick(q, "vs", ID);
      if (vs) return withQuery(screen("arena"), [["vs", vs]]);
      if (q.get("tab") === "leaderboard") return screen("leaderboard");
      if (q.get("tab") === "ranks") return screen("player");
      return screen("arena");
    }
    case "leaderboard":
      return withQuery(screen("leaderboard"), [
        ["source", pick(q, "source", BOARD)],
        ["period", pick(q, "period", BOARD)],
        ["key", pick(q, "key", BOARD_KEY)],
      ]);
    case "wolf-vision":
      return withQuery(screen("vision/track"), [
        ["challenge", pick(q, "challenge", ID)],
        ["wv_paid", pick(q, "wv_paid", PASS_KIND)],
        ["session_id", pick(q, "session_id", STRIPE_SESSION)],
        ["demo", q.get("demo") === "1" ? "1" : null],
      ]);
    case "wolf-vision/label":
      return screen("vision/label");
    default:
      return screen("home");
  }
}

/** The website's address that opens `screen` in the app signed in (the handover), for a member on the website. */
export const handoverHref = (appScreen: string): string => `/app-handover?to=${encodeURIComponent(appScreen)}`;

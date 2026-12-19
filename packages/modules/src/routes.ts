// Which module owns which route (build plan §6.2.3: "Turning a module off
// hides it … its admin areas, app screens, website sections, API routes,
// crons and emails stop").
//
// One table, read by the request proxy, the admin menu and the tests. A
// route belongs to the longest prefix that matches it. Owners are:
//
//   a module id   the route stops when the module is off for the club
//   "core"        always on: what a free, no-money club needs (§6.2.3)
//   "account"     sign-in and the player's own account: always on
//   "platform"    Luvallplay's own (health checks, setup, platform admins)
//
// apps/web/tests/module-routes.test.ts lists every page and API route in the
// app and fails on one that no rule covers, so a new endpoint can't ship
// without an owner.
import type { ModuleId } from "./registry.ts";

export type RouteOwner = ModuleId | "core" | "account" | "platform";

/** Prefix → owner. A prefix matches itself and anything under it ("/api/arena" covers "/api/arena/player/7"). */
export const ROUTE_OWNERS: readonly (readonly [prefix: string, owner: RouteOwner])[] = [
  // ── Pages ───────────────────────────────────────────────────────────────
  ["/", "core"],
  // Another club's home page from the club website templates (MULTI_CLUB; apps/web/lib/club-website.ts): its Website module, which is core.
  ["/club-website", "core"],
  ["/login", "account"],
  // The cutover's session handover to the players' app (apps/web/app/app-handover): sign-in, always on.
  ["/app-handover", "account"],
  // The iPhone app's text-message check page (apps/web/lib/recaptcha-frame.ts): sign-in, always on.
  ["/app-check/recaptcha", "account"],
  ["/profile", "account"],
  // The public "Start your club" application (onboarding plan O-4): Luvallplay's own, never a club's module.
  ["/start", "platform"],
  ["/profile/arena", "arena"],
  ["/profile/leaderboard", "arena"],
  ["/profile/wolf-vision", "vision"],
  ["/challenges", "arena"],
  ["/casual-play", "court-board"],
  ["/mini-game", "round-robin"],
  ["/gallery", "gallery"],
  ["/jersey", "shop"],
  ["/renew-membership", "memberships"],
  ["/cancel-membership", "memberships"],
  // ── Admin ───────────────────────────────────────────────────────────────
  ["/admin", "core"],
  ["/admin/setup", "platform"],
  // Juniors' own pages stop while the module is off. Its set-up page is where an owner switches it on, so it is served while off (and 404s while hidden).
  ["/admin/juniors", "juniors"],
  ["/admin/juniors/setup", "core"],
  ["/admin/platform", "platform"],
  ["/admin/challenges", "arena"],
  ["/admin/day-requests", "day-requests"],
  ["/admin/rotation", "round-robin"],
  ["/admin/play-days/schedule", "day-requests"],
  ["/admin/device-check", "vision"],
  ["/admin/financials", "finance"],
  ["/admin/financials/bank", "bank-matching"],
  ["/admin/shop", "shop"],
  ["/admin/jersey", "shop"],
  ["/admin/members", "memberships"],
  ["/admin/photos", "gallery"],
  // ── API: account and core ───────────────────────────────────────────────
  ["/api/auth", "account"],
  ["/api/profile", "account"],
  ["/api/admin/handoff", "account"],
  // The club cover (C3), set by an owner or admin in the admin portal: part of the club's settings.
  ["/api/admin/club-cover", "core"],
  // The players' app API (packages/api). Each endpoint names its own module
  // in the contract; the wrapper (lib/app-api.ts) answers 404 when it is off.
  ["/api/v1/app", "core"],
  ["/api/v1/app/auth", "account"],
  ["/api/v1/app/account", "account"],
  ["/api/sessions", "core"],
  ["/api/spots", "core"],
  // Read only and signed out: the NZ badminton clubs that chose to be listed, for the website (apps/web/lib/public-nz-clubs.ts).
  ["/api/public", "core"],
  ["/api/waitlist", "core"],
  ["/api/cron/headcount-alerts", "core"],
  ["/api/cron/send-roster", "core"],
  ["/api/cron/roster-attendance", "core"],
  ["/api/cron/housekeeping", "core"],
  // The sunset plan's automatic stages (apps/web/lib/cutover-run.ts): the deployment's own club only.
  ["/api/cron/app-cutover", "core"],
  // One endpoint for every kind of payment; each handler checks its own module.
  ["/api/stripe-webhook", "core"],
  // ── API: platform ───────────────────────────────────────────────────────
  ["/api/health", "platform"],
  ["/api/dev", "platform"],
  ["/api/revalidate", "platform"],
  // ── API: modules ────────────────────────────────────────────────────────
  ["/api/arena", "arena"],
  ["/api/wolf-vision", "vision"],
  ["/api/casual-play", "court-board"],
  ["/api/create-payment-intent", "casual-play"],
  ["/api/mini-game", "round-robin"],
  ["/api/day-requests", "day-requests"],
  ["/api/cron/sync-calendar", "calendar-sync"],
  ["/api/create-subscription", "memberships"],
  ["/api/renew-membership", "memberships"],
  ["/api/profile/membership", "memberships"],
  ["/api/admin/cancel-membership", "memberships"],
  ["/api/admin/free-month", "memberships"],
  ["/api/admin/close-play-day", "memberships"],
  ["/api/admin/retry-payment", "card-payments"],
  ["/api/admin/stripe-sync", "card-payments"],
  ["/api/cron/membership-reminders", "memberships"],
  ["/api/admin/finance", "finance"],
  ["/api/cron/sync-finance", "finance"],
  ["/api/bank", "bank-matching"],
  ["/api/jersey", "shop"],
  ["/api/admin/jersey", "shop"],
  ["/api/admin/shop", "shop"],
  ["/api/cron/shop-upkeep", "shop"],
  ["/api/profile/shop", "shop"],
  ["/api/create-donation-intent", "donations"],
  ["/api/create-donation-subscription", "donations"],
  ["/api/profile/photos", "gallery"],
  ["/api/profile/integrations", "integrations"],
  ["/api/v1", "integrations"],
  ["/api/mcp", "integrations"],
  ["/api/cron/webhook-retries", "integrations"],
  // The platform's, not the Moderation module's: reports are filed in every club (Arena notes, pair names, player
  // and Gallery photos), also where that module is off, and their deadlines and emails must still run.
  ["/api/cron/moderation-deadlines", "platform"],
  // A club's review queue. The platform's (/admin/platform/moderation) is the platform console's.
  ["/admin/moderation", "moderation"],
  // Skill ratings (item 2.1): the nightly job that freezes the week and catches what the on-validation refresh missed.
  ["/api/cron/ratings", "ratings"],
  // The pairs ladder and challenge matches (item 2.8): its admin page and the nightly job that lapses unanswered challenges. Played through the polls module's results.
  ["/admin/ladder", "polls"],
  ["/api/cron/ladder", "polls"],
  // The weekly recap post (item 2.5): Community's, and it also needs Skill ratings (the job checks that club by club).
  ["/api/cron/weekly-recap", "social"],
  // The Marketplace's daily expiry, and the club's own listings (Task 6).
  ["/api/cron/market-expire", "marketplace"],
  ["/admin/marketplace", "marketplace"],
];

const matches = (prefix: string, path: string) => prefix === "/" ? path === "/" : path === prefix || path.startsWith(`${prefix}/`);

/** The owner of a path (its longest matching prefix), or null when no rule covers it. */
export function routeOwner(pathname: string): RouteOwner | null {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  let best: readonly [string, RouteOwner] | null = null;
  for (const rule of ROUTE_OWNERS) {
    if (matches(rule[0], path) && (!best || rule[0].length > best[0].length)) best = rule;
  }
  return best ? best[1] : null;
}

const ALWAYS_ON: ReadonlySet<string> = new Set(["core", "account", "platform"]);

/**
 * The module that stops this path for a club, or null when the path is
 * served. `enabled` is the ids of the modules switched on for the club.
 * A path no rule covers is served: an unknown page is the app's own 404.
 */
export function blockedByModule(pathname: string, enabled: ReadonlySet<string>): ModuleId | null {
  const owner = routeOwner(pathname);
  if (!owner || ALWAYS_ON.has(owner) || enabled.has(owner)) return null;
  return owner as ModuleId;
}

/** Every prefix owned by a module that can be switched off: what the proxy has to look at. */
export function moduleOwnedPrefixes(): string[] {
  return ROUTE_OWNERS.filter(([, owner]) => !ALWAYS_ON.has(owner)).map(([prefix]) => prefix);
}

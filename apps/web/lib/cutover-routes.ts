// What the website's proxy (apps/web/proxy.ts) does with the old members'
// addresses at each cutover stage (the sunset plan's T2.1 and T4.1). Pure: the
// proxy passes the stage in force (lib/cutover-state.ts).
//
// Stage 2 and after: every /profile… page forwards to the app, on the same
// screen (lib/app-cutover.ts appScreenFor): through the handover when the
// browser has a website session cookie (it arrives signed in), else straight
// to the app's sign-in, which opens that screen afterwards (?next=). Always a
// temporary redirect (R4): 307 for a read, 303 for anything else, so a posted
// form becomes a read of the new address.
//
// Stage 4 and after: the old members' API routes, used only by the website's
// members' pages, refuse every change with 410 and point to the app. Reads
// still answer (an open tab can still show what it had). Never touched: the
// routes the public join and booking forms use (/api/profile/me,
// /api/profile/details), the one-click link in the welcome email
// (/api/profile/leaderboard-optout), the players' app API (/api/v1/app/**),
// admin, and everything else on the website.
import { appScreenFor, handoverHref, type CutoverStage } from "./app-cutover.ts";

const isRead = (method: string) => method === "GET" || method === "HEAD";

export const isProfilePage = (pathname: string) => pathname === "/profile" || pathname.startsWith("/profile/");

/** Where a /profile… request goes from stage 2, or null when it stays on the website. */
export function profileForward(
  input: { pathname: string; search: string; method: string; hasSessionCookie: boolean; appUrl: string | null },
  stage: CutoverStage,
): { location: string; status: 307 | 303 } | null {
  if (stage < 2 || !input.appUrl || !isProfilePage(input.pathname)) return null;
  const screen = appScreenFor(input.pathname, input.search);
  const location = input.hasSessionCookie
    ? handoverHref(screen)
    : screen === "/home"
      ? `${input.appUrl}/signin`
      : `${input.appUrl}/signin?next=${encodeURIComponent(screen)}`;
  return { location, status: isRead(input.method) ? 307 : 303 };
}

/** The old members' API: every route under these, except STILL_OPEN. */
export const CLOSED_API_PREFIXES = ["/api/profile", "/api/arena", "/api/wolf-vision"] as const;
/** Used by the public join and booking forms, and by the welcome email's one-click link: they stay open. */
export const STILL_OPEN = ["/api/profile/me", "/api/profile/details", "/api/profile/leaderboard-optout"] as const;

const under = (pathname: string, prefix: string) => pathname === prefix || pathname.startsWith(`${prefix}/`);

/** True when this request is a change to an old members' API route at stage 4 or after. */
export function closedToChanges(pathname: string, method: string, stage: CutoverStage): boolean {
  if (stage < 4 || isRead(method) || method === "OPTIONS") return false;
  if (STILL_OPEN.some((p) => under(pathname, p))) return false;
  return CLOSED_API_PREFIXES.some((p) => under(pathname, p));
}

/** The 410's body: a stable code, a message in both languages, and where to go instead. */
export function movedToAppBody(appUrl: string | null): { error: "moved_to_app"; message: string; message_vi: string; app: string | null } {
  const where = appUrl ?? "the Luvallplay app";
  return {
    error: "moved_to_app",
    message: `This has moved to the Luvallplay app. Open ${where} to carry on; nothing was changed here.`,
    message_vi: `Phần này đã chuyển sang ứng dụng Luvallplay. Hãy mở ${appUrl ?? "ứng dụng Luvallplay"} để tiếp tục; không có gì được thay đổi ở đây.`,
    app: appUrl,
  };
}

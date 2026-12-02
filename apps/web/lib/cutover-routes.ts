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

// Routes. The shell is in the first bundle; sign-in, an invite, the handover
// and each tab's screen are chunks of their own, loaded when first opened
// (sign-in's is fetched as the app starts without a token: main.tsx).
import { createRootRoute, createRoute, createRouter, lazyRouteComponent, Navigate, Outlet, redirect, type RouteComponent } from "@tanstack/react-router";
import { storage, store } from "./app.ts";
import { useBareInvite } from "./hooks.tsx";
import { navV2Enabled } from "./lib/nav-flag.ts";
import { loadNavV2 } from "./lib/nav-v2-load.ts";
import { appNext, nextSearch } from "./lib/next-path.ts";
import { boardSearch } from "./lib/board-search.ts";
import { startMoves } from "./lib/page-move.ts";
import { Crash } from "./components/Crash.tsx";
import { loadSkeleton, PageSkeleton } from "./components/LazySkeleton.tsx";
import { loadCalendarCard } from "./screens/me/LazyCalendarCard.tsx";
import { Splash } from "./Frame.tsx";
import { Shell } from "./screens/Shell.tsx";

/** Sign-in's code (main.tsx fetches it at once when there is no token). */
export const loadSignIn = () => import("./screens/SignIn.tsx");

const root = createRootRoute({ component: Outlet });

// The pages' skeletons (a small chunk of their own) are fetched now, as the app starts, so the first slow page has one.
void loadSkeleton();

const index = createRoute({
  getParentRoute: () => root,
  path: "/",
  beforeLoad: () => {
    throw redirect({ to: store.get().token ? "/home" : "/signin", replace: true });
  },
});

const signIn = createRoute({
  getParentRoute: () => root,
  path: "/signin",
  // ?next=<path>: the screen a signed-out visitor asked for, opened after sign-in (lib/next-path.ts).
  validateSearch: nextSearch,
  beforeLoad: ({ search }) => {
    if (store.get().token) throw redirect({ href: appNext(search.next), replace: true });
  },
  component: lazyRouteComponent(loadSignIn, "SignInScreen"),
  // While its code comes: the app's mark, never a page's skeleton.
  pendingComponent: Splash,
});

// The cutover's handover from the club's website (lib/handover.ts): signed in or not, it decides where to go.
const handover = createRoute({ getParentRoute: () => root, path: "/handover", component: lazyRouteComponent(() => import("./screens/Handover.tsx"), "HandoverScreen"), pendingComponent: Splash });

// The new navigation (build sheet N0), chosen once as the app starts (lib/nav-flag.ts). Off: every route below is
// today's, and the new ones send to the screen of today's that shows the same.
const V2 = navV2Enabled();
/** A club's invite or QR link, /c/<club> itself (not its pages). */
const INVITE = /^\/c\/[^/]+\/?$/;

/**
 * The shell, or a club's invite on a page of its own (the club's look, then sign-in: screens/Invite.tsx), as it always
 * was for someone signed out, for someone not in the club, and for everyone while the new navigation is off. A member
 * with the new navigation gets the club's page in the shell instead (screens/club/ClubSpace.tsx).
 */
function ShellRoute() {
  return useBareInvite() ? <Outlet /> : <Shell />;
}

const shell = createRoute({
  getParentRoute: () => root,
  id: "shell",
  beforeLoad: async ({ location }) => {
    // Signed out: to sign-in, keeping the address asked for so it opens afterwards. An invite link opens as it is.
    if (!store.get().token && !INVITE.test(location.pathname)) throw redirect({ to: "/signin", search: nextSearch({ next: location.href }), replace: true });
    // The new navigation's rules, before the shell draws (lib/nav-v2-load.ts).
    if (V2) await loadNavV2();
  },
  component: ShellRoute,
});

/** A route of today's navigation: its screen, or with the new navigation a move to where that screen now is (screens/Moved.tsx). */
const movedScreen = V2 ? lazyRouteComponent(() => import("./screens/Moved.tsx")) : null;
const moved = (screen: RouteComponent): RouteComponent => movedScreen ?? screen;

/** A route of the new navigation only: with it off, today's screen that shows the same (lib/nav-v2.ts oldRouteFor). */
const onlyV2 = async ({ location }: { location: { pathname: string; search: unknown } }) => {
  if (V2) return;
  const { oldRouteFor } = await import("./lib/nav-v2-moves.ts");
  const old = oldRouteFor(location.pathname, location.search as Record<string, unknown>);
  if (old?.club) store.set({ club: old.club });
  throw redirect({ href: old?.href ?? "/home", replace: true });
};

// Screens that today's routes and the club page's share: one loader each, so the first script names each chunk once.
const loadDay = () => import("./screens/Day.tsx");
const loadPollList = () => import("./screens/polls/List.tsx");
const loadPollCreate = () => import("./screens/polls/Create.tsx");
const loadPollDetail = () => import("./screens/polls/Detail.tsx");
const loadMatchList = () => import("./screens/open-matches/List.tsx");
const loadMatch = () => import("./screens/open-matches/Detail.tsx");
const loadRatingsBoard = () => import("./screens/ratings/Board.tsx");
const loadRatingsProfile = () => import("./screens/ratings/Profile.tsx");
const loadShop = () => import("./screens/Shop.tsx");
const loadVision = () => import("./screens/Vision.tsx");
const loadVisionTrack = () => import("./screens/VisionTrack.tsx");
const loadVisionLabel = () => import("./screens/VisionLabel.tsx");
const loadFamily = () => import("./screens/Family.tsx");

// Home's Play calendar card is a chunk of its own (screens/me/LazyCalendarCard.tsx), fetched with Home's, so the card is
// there with Home's first frame.
const home = createRoute({ getParentRoute: () => shell, path: "/home", component: lazyRouteComponent(() => Promise.all([import("./screens/Home.tsx"), loadCalendarCard()]).then(([m]) => m)) });
// Me was the first tab before Home; Settings now lives in My profile. Old links still land. With the new navigation
// Me is a tab again: your stats, memberships, photos and settings (screens/MeTab.tsx).
const me = createRoute({ getParentRoute: () => shell, path: "/me", beforeLoad: () => { if (!V2) throw redirect({ to: "/home", replace: true }); }, component: lazyRouteComponent(() => import("./screens/MeTab.tsx")) });
// My stats: every number in one page, opened from Me (screens/Stats.tsx). With the new navigation off: today's My stats tab.
const meStats = createRoute({ getParentRoute: () => shell, path: "/me/stats", beforeLoad: onlyV2, component: lazyRouteComponent(() => import("./screens/Stats.tsx")) });
const profile = createRoute({ getParentRoute: () => shell, path: "/profile", component: moved(lazyRouteComponent(() => import("./screens/Profile.tsx"))) });
const arena = createRoute({ getParentRoute: () => shell, path: "/arena", component: lazyRouteComponent(() => import("./screens/Arena.tsx")) });
// The chosen board is in the address (lib/board-search.ts).
const leaderboard = createRoute({ getParentRoute: () => shell, path: "/leaderboard", validateSearch: boardSearch, component: lazyRouteComponent(V2 ? () => import("./screens/compete/Board.tsx") : () => import("./screens/Leaderboard.tsx")) });
const vision = createRoute({ getParentRoute: () => shell, path: "/vision", component: moved(lazyRouteComponent(loadVision)) });
const player = createRoute({ getParentRoute: () => shell, path: "/player", component: moved(lazyRouteComponent(() => import("./screens/Player.tsx"))) });
// The inbox isn't a tab (as on the website, where it opens from Me's bell).
const inboxScreen = lazyRouteComponent(() => import("./screens/Inbox.tsx"));
// With several clubs, a conversation is one club's: ?club=<slug> says whose.
const clubSearch = (search: Record<string, unknown>): { club?: string } =>
  typeof search.club === "string" && /^[a-z0-9]+(-[a-z0-9]+)*$/.test(search.club) ? { club: search.club } : {};
const inbox = createRoute({ getParentRoute: () => shell, path: "/inbox", component: inboxScreen, validateSearch: clubSearch });
const inboxNew = createRoute({ getParentRoute: () => shell, path: "/inbox/new", component: inboxScreen, validateSearch: clubSearch });
const inboxThread = createRoute({ getParentRoute: () => shell, path: "/inbox/$id", component: inboxScreen, validateSearch: clubSearch });
const welcome = createRoute({ getParentRoute: () => shell, path: "/welcome", validateSearch: nextSearch, component: lazyRouteComponent(() => import("./screens/Welcome.tsx")) });
const membership = createRoute({ getParentRoute: () => shell, path: "/membership", component: moved(lazyRouteComponent(() => import("./screens/Membership.tsx"))) });
// Family (module juniors): a guardian's children in the club shown. Reached from My profile.
const family = createRoute({ getParentRoute: () => shell, path: "/family", component: moved(lazyRouteComponent(loadFamily)) });
// The tracker has no skeleton (it is a camera stage): Vision stays up while its code comes, however long.
const visionTrack = createRoute({ getParentRoute: () => shell, path: "/vision/track", pendingMs: Infinity, component: moved(lazyRouteComponent(loadVisionTrack)) });
const visionLabel = createRoute({ getParentRoute: () => shell, path: "/vision/label", component: moved(lazyRouteComponent(loadVisionLabel)) });
// The club feed (Social): pages of Home, outside the tab bar, reached from Home's card. Without
// Social each page goes Home (screens/social/Gate.tsx), as an address the app doesn't have does.
const community = createRoute({ getParentRoute: () => shell, path: "/community", component: lazyRouteComponent(() => import("./screens/social/Feed.tsx")) });
const communityJoin = createRoute({ getParentRoute: () => shell, path: "/community/join", component: lazyRouteComponent(() => import("./screens/social/JoinSocial.tsx")) });
const communityRules = createRoute({ getParentRoute: () => shell, path: "/community/rules", component: lazyRouteComponent(() => import("./screens/social/CommunityRules.tsx")) });
const communityPerson = createRoute({ getParentRoute: () => shell, path: "/community/people/$id", component: lazyRouteComponent(() => import("./screens/social/SocialProfile.tsx")) });
// One post with its comments (links to one post: Home's card, "See your post", a post's time).
const communityPost = createRoute({ getParentRoute: () => shell, path: "/community/posts/$id", component: lazyRouteComponent(() => import("./screens/social/PostPage.tsx")) });
// The Marketplace (Marketplace plan, Task 7): pages of Home, outside the tab bar, reached from Home's
// "From players" card and My profile: /market (Browse), and /market/<id>, a listing or /market/new,
// /mine, /join. One small chunk picks the page (screens/market/Page.tsx), so the first screen carries
// none of the pages' own lists of chunks; each page reads its own address. Without the Marketplace, Home.
const marketScreen = lazyRouteComponent(() => import("./screens/market/Page.tsx"));
const market = createRoute({ getParentRoute: () => shell, path: "/market", component: marketScreen });
const marketPage = createRoute({ getParentRoute: () => shell, path: "/market/$id", component: marketScreen });
// The club shop, opened out from Home's strip: every product with its sizes and ways to pay, and your
// orders (screens/Shop.tsx). Home's page; ?club=<slug> narrows it to one club when there are several.
const shop = createRoute({ getParentRoute: () => shell, path: "/shop", validateSearch: clubSearch, component: moved(lazyRouteComponent(loadShop)) });
// Home's Play calendar opened out (every play day, by month), and one play day on its own page, opened from a
// calendar row: ?club=<slug> says whose with several clubs (screens/Calendar.tsx, screens/Day.tsx).
const calendar = createRoute({ getParentRoute: () => shell, path: "/calendar", component: moved(lazyRouteComponent(() => import("./screens/Calendar.tsx"))) });
const day = createRoute({ getParentRoute: () => shell, path: "/day/$date", validateSearch: clubSearch, component: moved(lazyRouteComponent(loadDay)) });
// Availability polls (module polls): the club's polls, a new one (club admins), one poll; reached from
// Home's shortcut. Without the module, each page goes Home (screens/polls).
const polls = createRoute({ getParentRoute: () => shell, path: "/polls", component: moved(lazyRouteComponent(loadPollList)) });
const pollNew = createRoute({ getParentRoute: () => shell, path: "/polls/new", component: moved(lazyRouteComponent(loadPollCreate)) });
const poll = createRoute({ getParentRoute: () => shell, path: "/polls/$id", component: moved(lazyRouteComponent(loadPollDetail)) });
// Open matches (module polls, item 1.6): the games that need players, and one game with its Join button (where a notice opens).
const matches = createRoute({ getParentRoute: () => shell, path: "/open-matches", component: moved(lazyRouteComponent(loadMatchList)) });
const match = createRoute({ getParentRoute: () => shell, path: "/open-matches/$id", component: moved(lazyRouteComponent(loadMatch)) });
// Skill ratings (module ratings, item 2.2): the club's board and a profile (/ratings/me is your own, /ratings/<id> another member's); reached from a card on the club's Play page, the Compete board and My stats.
const ratingsBoard = createRoute({ getParentRoute: () => shell, path: "/ratings", component: moved(lazyRouteComponent(loadRatingsBoard)) });
const ratingsPlayer = createRoute({ getParentRoute: () => shell, path: "/ratings/$id", component: moved(lazyRouteComponent(loadRatingsProfile)) });
// Settings: with the new navigation a page of its own, opened from the gear in the top bar (screens/SettingsPage.tsx); before it, a section of My profile.
const settings = createRoute({
  getParentRoute: () => shell,
  path: "/settings",
  beforeLoad: () => { if (!V2) throw redirect({ to: "/profile", hash: "settings", replace: true }); },
  component: lazyRouteComponent(() => import("./screens/SettingsPage.tsx")),
});

// ── The new navigation's own routes (build sheet N0) ──
// The Clubs tab (your clubs, searched in place) and find-a-club (screens/club).
const clubs = createRoute({ getParentRoute: () => shell, path: "/clubs", beforeLoad: onlyV2, component: lazyRouteComponent(() => import("./screens/club/Clubs.tsx")) });
const clubsFind = createRoute({ getParentRoute: () => shell, path: "/clubs/find", beforeLoad: onlyV2, component: lazyRouteComponent(() => import("./screens/club/FindClubs.tsx")) });
// A club's group page: its posts and polls (the new navigation only).
const communityClub = createRoute({ getParentRoute: () => shell, path: "/community/clubs/$club", beforeLoad: onlyV2, component: lazyRouteComponent(() => import("./screens/social/ClubGroup.tsx")) });
// The Compete tab: the Arena's challenges (/arena) or the Leaderboard (/leaderboard), the one last open.
const compete = createRoute({
  getParentRoute: () => shell,
  path: "/compete",
  beforeLoad: async (ctx) => {
    await onlyV2(ctx);
    throw redirect({ to: storage.get("competeView") === "leaderboard" ? "/leaderboard" : "/arena", replace: true });
  },
});
// A club's page: the club is in the address, and everything inside is that club's (screens/club/ClubSpace.tsx).
// /c/<club> itself is also the club's invite link (ShellRoute above, screens/club/Index.tsx).
// Its pages (not the invite itself) with the new navigation off: today's screen that shows the same (onlyV2).
const clubSpace = createRoute({ getParentRoute: () => shell, path: "/c/$club", beforeLoad: ({ location }) => (INVITE.test(location.pathname) ? undefined : onlyV2({ location })), component: V2 ? lazyRouteComponent(() => import("./screens/club/ClubSpace.tsx")) : Outlet, pendingComponent: Splash });
const clubIndex = createRoute({ getParentRoute: () => clubSpace, path: "/", component: lazyRouteComponent(() => import("./screens/club/Index.tsx")), pendingComponent: Splash });
const inClub = <P extends string>(path: P, load: () => Promise<{ default: RouteComponent }>, extra: { pendingMs?: number } = {}) =>
  createRoute({ getParentRoute: () => clubSpace, path, component: lazyRouteComponent(load), ...extra });
const clubPlay = inClub("play", () => import("./screens/club/Play.tsx"));
const clubDay = inClub("day/$date", loadDay);
const clubPolls = inClub("polls", loadPollList);
const clubPollNew = inClub("polls/new", loadPollCreate);
const clubPoll = inClub("polls/$id", loadPollDetail);
const clubMatches = inClub("open-matches", loadMatchList);
const clubMatch = inClub("open-matches/$id", loadMatch);
const clubRatings = inClub("ratings", loadRatingsBoard);
const clubRatingsPlayer = inClub("ratings/$id", loadRatingsProfile);
const clubShop = inClub("shop", loadShop);
const clubAbout = inClub("about", () => import("./screens/club/About.tsx"));
const clubVision = inClub("vision", loadVision);
const clubVisionTrack = inClub("vision/track", loadVisionTrack, { pendingMs: Infinity });
const clubVisionLabel = inClub("vision/label", loadVisionLabel);
const clubFamily = inClub("family", loadFamily);
// Opened from Me's "View all": the person's whole play history and all their photos in this club (Back leads to Me).
const clubHistory = inClub("history", () => import("./screens/player/History.tsx"));
const clubPhotos = inClub("photos", () => import("./screens/me/PhotosAll.tsx"));

const routeTree = root.addChildren([
  index,
  signIn,
  handover,
  shell.addChildren([
    home, me, meStats, profile, player, arena, leaderboard, vision, visionLabel, visionTrack, settings, welcome, membership, family, inbox, inboxNew, inboxThread, community, communityJoin, communityRules, communityClub, communityPerson, communityPost, market, marketPage, shop, calendar, day, polls, pollNew, poll, matches, match, ratingsBoard, ratingsPlayer,
    clubs, clubsFind, compete,
    clubSpace.addChildren([clubIndex, clubPlay, clubDay, clubPolls, clubPollNew, clubPoll, clubMatches, clubMatch, clubRatings, clubRatingsPlayer, clubShop, clubAbout, clubVision, clubVisionTrack, clubVisionLabel, clubFamily, clubHistory, clubPhotos]),
  ]),
]);

export const router = createRouter({
  routeTree,
  defaultPreload: "intent",
  scrollRestoration: true,
  // The page doesn't scroll, the shell's content does (styles/app.css): a new screen starts at its
  // top, and going back restores where it was (an element that scrolled is remembered by its id).
  scrollToTopSelectors: ['[data-scroll-restoration-id="main"]', '[data-scroll-restoration-id="shell"]'],
  // An address the app doesn't have: to the start (Me, or sign-in). A redirect
  // thrown here isn't caught (it showed the router's bare error page).
  defaultNotFoundComponent: () => <Navigate to="/" replace />,
  // A screen that fails says so (components/Crash.tsx), inside the shell when the shell itself is fine.
  defaultErrorComponent: Crash,
  // A page whose code is still on the way: the page before stays up to 300 ms (a quick load shows nothing new), then
  // the page's skeleton, for at least the router's 500 ms (docs/design/loading-states.md, lib/skeleton-timing.ts).
  // A page without a skeleton (the tracker) keeps the page before up instead (pendingMs: Infinity on its route).
  defaultPendingComponent: () => <PageSkeleton now />,
  defaultPendingMs: 300,
});
// Into a page of its own and back out of it: the two pages move as a pair (lib/page-move.ts).
startMoves(router);

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}

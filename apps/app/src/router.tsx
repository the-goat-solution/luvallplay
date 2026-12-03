// Routes. The shell is in the first bundle; sign-in, an invite, the handover
// and each tab's screen are chunks of their own, loaded when first opened
// (sign-in's is fetched as the app starts without a token: main.tsx).
import { createRootRoute, createRoute, createRouter, lazyRouteComponent, Navigate, Outlet, redirect } from "@tanstack/react-router";
import { store } from "./app.ts";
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

const invite = createRoute({ getParentRoute: () => root, path: "/c/$club", component: lazyRouteComponent(() => import("./screens/Invite.tsx"), "InviteScreen"), pendingComponent: Splash });
// The cutover's handover from the club's website (lib/handover.ts): signed in or not, it decides where to go.
const handover = createRoute({ getParentRoute: () => root, path: "/handover", component: lazyRouteComponent(() => import("./screens/Handover.tsx"), "HandoverScreen"), pendingComponent: Splash });

const shell = createRoute({
  getParentRoute: () => root,
  id: "shell",
  beforeLoad: ({ location }) => {
    // Signed out: to sign-in, keeping the address asked for so it opens afterwards.
    if (!store.get().token) throw redirect({ to: "/signin", search: nextSearch({ next: location.href }), replace: true });
  },
  component: Shell,
});

// Home's Play calendar card is a chunk of its own (screens/me/LazyCalendarCard.tsx), fetched with Home's, so the card is
// there with Home's first frame.
const home = createRoute({ getParentRoute: () => shell, path: "/home", component: lazyRouteComponent(() => Promise.all([import("./screens/Home.tsx"), loadCalendarCard()]).then(([m]) => m)) });
// Me was the first tab before Home; Settings now lives in My profile. Old links still land.
const me = createRoute({ getParentRoute: () => shell, path: "/me", beforeLoad: () => { throw redirect({ to: "/home", replace: true }); } });
const profile = createRoute({ getParentRoute: () => shell, path: "/profile", component: lazyRouteComponent(() => import("./screens/Profile.tsx")) });
const arena = createRoute({ getParentRoute: () => shell, path: "/arena", component: lazyRouteComponent(() => import("./screens/Arena.tsx")) });
// The chosen board is in the address (lib/board-search.ts).
const leaderboard = createRoute({ getParentRoute: () => shell, path: "/leaderboard", validateSearch: boardSearch, component: lazyRouteComponent(() => import("./screens/Leaderboard.tsx")) });
const vision = createRoute({ getParentRoute: () => shell, path: "/vision", component: lazyRouteComponent(() => import("./screens/Vision.tsx")) });
const player = createRoute({ getParentRoute: () => shell, path: "/player", component: lazyRouteComponent(() => import("./screens/Player.tsx")) });
// The inbox isn't a tab (as on the website, where it opens from Me's bell).
const inboxScreen = lazyRouteComponent(() => import("./screens/Inbox.tsx"));
// With several clubs, a conversation is one club's: ?club=<slug> says whose.
const clubSearch = (search: Record<string, unknown>): { club?: string } =>
  typeof search.club === "string" && /^[a-z0-9]+(-[a-z0-9]+)*$/.test(search.club) ? { club: search.club } : {};
const inbox = createRoute({ getParentRoute: () => shell, path: "/inbox", component: inboxScreen, validateSearch: clubSearch });
const inboxNew = createRoute({ getParentRoute: () => shell, path: "/inbox/new", component: inboxScreen, validateSearch: clubSearch });
const inboxThread = createRoute({ getParentRoute: () => shell, path: "/inbox/$id", component: inboxScreen, validateSearch: clubSearch });
const welcome = createRoute({ getParentRoute: () => shell, path: "/welcome", validateSearch: nextSearch, component: lazyRouteComponent(() => import("./screens/Welcome.tsx")) });
const membership = createRoute({ getParentRoute: () => shell, path: "/membership", component: lazyRouteComponent(() => import("./screens/Membership.tsx")) });
// Family (module juniors): a guardian's children in the club shown. Reached from My profile.
const family = createRoute({ getParentRoute: () => shell, path: "/family", component: lazyRouteComponent(() => import("./screens/Family.tsx")) });
// The tracker has no skeleton (it is a camera stage): Vision stays up while its code comes, however long.
const visionTrack = createRoute({ getParentRoute: () => shell, path: "/vision/track", pendingMs: Infinity, component: lazyRouteComponent(() => import("./screens/VisionTrack.tsx")) });
const visionLabel = createRoute({ getParentRoute: () => shell, path: "/vision/label", component: lazyRouteComponent(() => import("./screens/VisionLabel.tsx")) });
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
const shop = createRoute({ getParentRoute: () => shell, path: "/shop", validateSearch: clubSearch, component: lazyRouteComponent(() => import("./screens/Shop.tsx")) });
// Home's Play calendar opened out (every play day, by month), and one play day on its own page, opened from a
// calendar row: ?club=<slug> says whose with several clubs (screens/Calendar.tsx, screens/Day.tsx).
const calendar = createRoute({ getParentRoute: () => shell, path: "/calendar", component: lazyRouteComponent(() => import("./screens/Calendar.tsx")) });
const day = createRoute({ getParentRoute: () => shell, path: "/day/$date", validateSearch: clubSearch, component: lazyRouteComponent(() => import("./screens/Day.tsx")) });
// Availability polls (module polls): the club's polls, a new one (club admins), one poll; reached from
// Home's shortcut. Without the module, each page goes Home (screens/polls).
const polls = createRoute({ getParentRoute: () => shell, path: "/polls", component: lazyRouteComponent(() => import("./screens/polls/List.tsx")) });
const pollNew = createRoute({ getParentRoute: () => shell, path: "/polls/new", component: lazyRouteComponent(() => import("./screens/polls/Create.tsx")) });
const poll = createRoute({ getParentRoute: () => shell, path: "/polls/$id", component: lazyRouteComponent(() => import("./screens/polls/Detail.tsx")) });
const settings = createRoute({ getParentRoute: () => shell, path: "/settings", beforeLoad: () => { throw redirect({ to: "/profile", hash: "settings", replace: true }); } });

const routeTree = root.addChildren([index, signIn, invite, handover, shell.addChildren([home, me, profile, player, arena, leaderboard, vision, visionLabel, visionTrack, settings, welcome, membership, family, inbox, inboxNew, inboxThread, community, communityJoin, communityRules, communityPerson, communityPost, market, marketPage, shop, calendar, day, polls, pollNew, poll])]);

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

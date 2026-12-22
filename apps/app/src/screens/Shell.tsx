// The signed-in app: the club's look, its name and logo, the navigation for
// the window's size, the club switcher, and the screen for the current tab.
import { Fragment, lazy, Suspense, useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { Link, Outlet, useCanGoBack, useLocation, useNavigate, useRouter } from "@tanstack/react-router";
import { apiForClub, storage, store } from "../app.ts";
import { arenaActionCount, badgeText } from "../lib/arena-badge.ts";
import { platformOf, storeLinks, storeToOffer } from "../lib/get-app.ts";
import { countOpen } from "../lib/app-opens.ts";
import { isNative } from "../lib/native/platform.ts";
import { LuvallplayMark, Notice, OnLuvallplay, Splash, useLook } from "../Frame.tsx";
import { StartupError } from "../components/StartupError.tsx";
import { STARTUP_LIMIT_MS, serverUnavailable, startupView, type StartupView } from "../lib/startup.ts";
import { ClubScopeProvider, useClubConfigs, useClubs, useCurrentClub, useLang, useMode, useNavEdge, useNavKind, usePrefs, useSession, useT, useWho, useWindowClass, type Club, type ClubConfig } from "../hooks.tsx";
import { backTarget, isFocusPath, isGenericPath, isHomePath, moduleForPath, spaceClub, tabForPath, TABS, titleKeyForPath, visibleTabs, visibleTabsAcross, type BackTarget, type TabId } from "../lib/nav.ts";
import { navV2Enabled } from "../lib/nav-flag.ts";
import { navV2 } from "../lib/nav-v2-load.ts";
import type { TabV2Id } from "../lib/nav-v2.ts";
import { translator } from "../lib/messages.ts";
import { applyTheme } from "../lib/theme.ts";
import { ClubSurface, useClubLook } from "../components/club-look.ts";
import { ClubBadge, ClubLogo, ClubTag } from "../components/ClubTag.tsx";
import { Icon, type IconName } from "../components/Icon.tsx";
// The notification banner and what it needs load after the first screen (it is not part of it).
const NoticeBanner = lazy(() => import("../components/NoticeBanner.tsx").then((m) => ({ default: m.NoticeBanner })));
import { useUnread } from "./me/data.ts";
import { focus } from "../lib/focus.ts";
import { online } from "../lib/offline.ts";
import { sendQueued } from "../lib/queue.ts";
import { skipToken, useQuery, useQueryClient } from "@tanstack/react-query";
import type { ArenaState } from "./arena/data.ts";
import { useVersus } from "./arena/versus-store.ts";
import { cssToHex, hideNav, onNavEvents, pushNav, startNav } from "../lib/native/nav.ts";
import { setAppBadge } from "../lib/native/badge.ts";
import { asBack, holdMove, lastMove, moving } from "../lib/page-move.ts";
import { closeTopDialog } from "../lib/top-dialog.ts";

/** The signed-in person's initials, the same for the top bar and the native bars: first and last name, else the display name's. */
const playerInitials = (p: { firstName: string; lastName: string; displayName: string } | undefined): string =>
  p ? `${p.firstName.trim()[0] ?? ""}${p.lastName.trim()[0] ?? ""}`.toUpperCase() || (p.displayName.trim()[0] ?? "").toUpperCase() : "";

// iPhone Duo's native bars (lib/native/nav.ts): where the shell has them, the page draws neither its tab bar nor its
// messages and picture; the system's own do that. Everywhere else the report says "not available".
const navStore = startNav();
// The SF Symbol for each tab on those bars.
const TAB_SYMBOL: Record<TabId, string> = { home: "house", player: "trophy", arena: "sportscourt", leaderboard: "chart.bar", vision: "eye" };

// Each tab's picture (components/Icon.tsx): Home a house, Player a trophy,
// Arena crossed rackets, Leaderboard a podium, Vision an eye in a camera frame.
const TAB_ICON: Record<TabId, IconName> = { home: "home", player: "trophy", arena: "rackets", leaderboard: "podium", vision: "vision" };

// The new navigation (build sheet N0), chosen once as the app starts (lib/nav-flag.ts): global tabs under Luvallplay's
// look (Community a group, Clubs a crest, Compete a trophy, Me the person), and the club in the address.
const V2 = navV2Enabled();
/** Compete's club choice: only with the new navigation (its module is loaded then: lib/nav-v2-load.ts). The flag is fixed for the run, so the hooks called never change. */
const noChoice = (): string | null => null;
const TAB_ICON_V2: Record<TabV2Id, IconName> = { home: "home", community: "people", clubs: "crest", compete: "trophy", me: "user" };
// On a Duo the system's bars draw these same icons (the shell bundles them: apps/native/scripts/nav-icons.mjs); the SF
// Symbol is only what an icon that isn't there falls back to.
const TAB_SYMBOL_V2: Record<TabV2Id, string> = { home: "house", community: "person.3", clubs: "shield", compete: "trophy", me: "person.crop.circle" };
const bundled = (icon: IconName) => `nav-${icon}`;

/** A tab as the bar draws it, from either navigation. */
type NavTab = { id: string; path: string; label: string; icon: IconName; symbol: string; badge: number; picture?: string | null };

/**
 * The new navigation's top bar buttons: search (find a club, for now) and the notifications bell, which opens the
 * inbox, with the unread count across clubs. No picture: Me is a tab.
 */
function TopActionsV2({ clubs, t }: { clubs: Club[] | null; t: ReturnType<typeof useT> }) {
  const unread = useUnread(clubs);
  return (
    <div className="top-actions">
      <Link to="/clubs/find" className="head-icon" aria-label={t("top_search")} activeProps={{ "aria-current": "page" }}>
        <Icon name="search" />
      </Link>
      <Link
        to="/inbox"
        className="head-icon"
        aria-label={unread > 0 ? `${t("ann_title")}, ${t("me_inbox_unread", { n: unread })}` : t("ann_title")}
        activeProps={{ "aria-current": "page" }}
      >
        <Icon name="megaphone" />
        {unread > 0 && <span className="badge" aria-hidden="true">{badgeText(unread)}</span>}
      </Link>
      <Link to="/settings" className="head-icon" aria-label={t("nav_settings")} activeProps={{ "aria-current": "page" }}>
        <Icon name="gear" />
      </Link>
    </div>
  );
}

/**
 * Compete's head (the new navigation): Challenges or Leaderboard, and with two or more clubs that have the Arena,
 * which club, chosen here and kept for Compete only (lib/club-choice.ts), never changed by anything else.
 */
function CompeteBar({ clubs, current, configOf, t, pathname }: { clubs: Club[]; current: Club; configOf: (c: Club) => ClubConfig | null; t: ReturnType<typeof useT>; pathname: string }) {
  const remember = (view: "arena" | "leaderboard") => () => storage.set("competeView", view);
  const several = clubs.filter((c) => configOf(c)?.modules.includes("arena")).length > 1;
  return (
    <div className="compete-bar">
      {several ? (
        <SpacePicker clubs={clubs} current={current} configOf={configOf} module="arena" onPick={(slug) => navV2?.setClubChoice("compete", slug)} label={t("compete_choose_club")} />
      ) : (
        clubs.length > 1 && <ClubTag club={current} config={configOf(current)} />
      )}
      <nav className="segmented" aria-label={t("compete_view")}>
        <Link to="/arena" replace onClick={remember("arena")} aria-current={pathname.startsWith("/arena") ? "page" : undefined}>{t("compete_challenges")}</Link>
        <Link to="/leaderboard" replace onClick={remember("leaderboard")} aria-current={pathname.startsWith("/leaderboard") ? "page" : undefined}>{t("nav_leaderboard")}</Link>
      </nav>
    </div>
  );
}

/** The top bar's right side: the messages (with the unread count across clubs) and the person's picture, which opens My profile. */
function TopActions({ clubs, t }: { clubs: Club[] | null; t: ReturnType<typeof useT> }) {
  const session = useSession();
  const unread = useUnread(clubs);
  const p = session.data?.player;
  const initials = playerInitials(p);
  return (
    <div className="top-actions">
      <Link
        to="/inbox"
        className="head-icon"
        aria-label={unread > 0 ? `${t("msg_title")}, ${t("me_inbox_unread", { n: unread })}` : t("msg_title")}
        activeProps={{ "aria-current": "page" }}
      >
        <Icon name="message" />
        {unread > 0 && <span className="badge" aria-hidden="true">{badgeText(unread)}</span>}
      </Link>
      {/* Named by hidden text, not aria-label: the initials shown aren't words, and a label that doesn't contain what's shown confuses voice control. */}
      <Link to="/profile" className="head-avatar" activeProps={{ "aria-current": "page" }}>
        {initials ? <span aria-hidden="true">{initials}</span> : <Icon name="user" size={20} />}
        {/* The photo sits over the initials and is taken away if it won't load, as components/Picture.tsx does (kept small here: this is on the first screen). */}
        {p?.avatarUrl && <img src={p.avatarUrl} alt="" onError={(e) => e.currentTarget.remove()} />}
        <span className="visually-hidden">{t("nav_profile")}</span>
      </Link>
    </div>
  );
}

/**
 * The top bar's Back, on every screen that isn't a tab or Home (lib/nav.ts backTarget): back to the screen the person
 * came from, as the system's own bars do, and when there is none (a link from a notification or an email opened it)
 * to the screen it belongs under, in place of this one. `page` names where it leads (the new navigation names the page
 * you came from, lib/nav-v2.ts backLabelV2). Always a real link, so it works with the keyboard, a long press and a
 * screen reader.
 */
// The top bar's Back was activated: the screen it leads to takes the focus, though Back itself is gone by then.
let backTapped = false;

function BackButton({ target, page, t, compact = false }: { target: BackTarget; page: string; t: ReturnType<typeof useT>; compact?: boolean }) {
  const router = useRouter();
  const canGoBack = useCanGoBack();
  return (
    <Link
      to={target.to as "/home"}
      replace={!canGoBack}
      className="head-back"
      aria-label={page === t("nav_back") ? page : t("nav_back_to", { page })}
      onClick={(e) => {
        backTapped = true;
        if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        if (!canGoBack) return asBack();
        e.preventDefault();
        router.history.back();
      }}
    >
      <Icon name="chevronLeft" size={26} />
      {/* With the page's name beside it, the chevron alone (its accessible name still says where it leads). */}
      {!compact && <span className="head-back-label" aria-hidden="true">{page}</span>}
    </Link>
  );
}

/**
 * In a club's space (with two or more clubs): the club's crest and name in
 * the top bar, a button that lists the clubs that have this space, to show
 * another. The choice is kept for the next time.
 */
function SpacePicker({ clubs, current, configOf, module, onPick = (slug) => store.set({ club: slug }), label }: { clubs: Club[]; current: Club; configOf: (c: Club) => ClubConfig | null; module: string | null; onPick?: (slug: string) => void; label?: string }) {
  const t = useT(configOf(current));
  const [open, setOpen] = useState(false);
  const id = useId();
  const ref = useRef<HTMLDivElement>(null);
  const choices = clubs.filter((c) => module === null || (configOf(c)?.modules.includes(module) ?? false));
  useEffect(() => {
    if (!open) return;
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("keydown", close);
    document.addEventListener("pointerdown", close);
    return () => {
      document.removeEventListener("keydown", close);
      document.removeEventListener("pointerdown", close);
    };
  }, [open]);
  const config = configOf(current);
  const look = useClubLook(config ?? current);
  const head = (
    <>
      {config?.theme.logoUrl ? <ClubLogo config={config} /> : <ClubBadge club={current} config={config} size="head" />}
      <span className="club-name">{current.name}</span>
    </>
  );
  if (choices.length < 2) return <div ref={look} className="space-title">{head}</div>;
  return (
    <div className="switcher space-picker" ref={ref}>
      {/* In the club's look (components/club-look.ts); each choice below in its own. */}
      <button ref={look} className="space-title space-button" type="button" aria-label={`${current.name}, ${label ?? t("switch_club")}`} aria-expanded={open} aria-controls={id} onClick={() => setOpen((o) => !o)}>
        {head}
        <Icon name="chevronDown" size={18} className="chevron" />
      </button>
      {open && (
        <ul className="switcher-list card" id={id} aria-label={label ?? t("your_clubs")}>
          {choices.map((c) => (
            <li key={c.slug}>
              <ClubSurface config={configOf(c) ?? c}>
              <button
                className="switcher-item"
                type="button"
                aria-current={c.slug === current.slug ? "true" : undefined}
                onClick={() => {
                  onPick(c.slug);
                  setOpen(false);
                }}
              >
                <ClubBadge club={c} config={configOf(c)} />
                <span className="switcher-name">{c.name}</span>
                {c.slug === current.slug && (
                  <Icon name="check" size={18} className="switcher-check" label={t("switch_current")} />
                )}
              </button>
              </ClubSurface>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** On the other tabs: back to an accepted game whose "versus" splash was put off (from the board already loaded; never fetched here). */
function MatchPill({ slug, who, t }: { slug: string | null; who: string | null; t: ReturnType<typeof useT> }) {
  const board = useQuery<ArenaState>({ queryKey: ["arena", slug, who], queryFn: skipToken });
  const versus = useVersus(board.data);
  if (!versus.later) return null;
  return (
    <Link to="/arena" className="match-pill" data-testid="match-pill">
      <span className="match-pill-vs" aria-hidden="true">VS</span>
      <span>{t("match_waiting")}</span>
    </Link>
  );
}

/**
 * The Arena tab's red count (lib/arena-badge.ts). On the Arena, from the board
 * its screen polls (read only, never fetched here). Elsewhere, its own read
 * once a minute and on return: a key of its own, so it isn't kept offline as
 * the board is and never stands in for the Arena screen's own answer.
 */
function useArenaCount(club: Club | null, who: string | null, on: boolean, onArena: boolean): number {
  const slug = club?.slug ?? null;
  const shown = useQuery<ArenaState>({ queryKey: ["arena", slug, who], queryFn: skipToken });
  const away = useQuery<ArenaState>({
    queryKey: ["arena-count", slug, who],
    queryFn: ({ signal }) => apiForClub(club?.apiBase).arena.state({ club: club!.slug }, { signal }),
    enabled: on && !onArena && !!club && !!who,
    staleTime: 60_000,
    refetchInterval: 60_000,
    // A count that can't load is left out quietly; no retries.
    retry: false,
  });
  if (!on) return 0;
  return arenaActionCount(onArena ? (shown.data ?? away.data) : (away.data ?? shown.data));
}

/** The screens drawn on the floodlit stage (components/Stage.tsx). */
const STAGE_PATHS = /^\/(arena|leaderboard|vision)(\/|$)/;

/** How long a press on a side-bar icon is held before its name shows (Apple's long press is about half a second). */
const HOLD_MS = 450;

const GetTheApp = lazy(() => import("../components/GetTheApp.tsx"));
// The update nudge and gate: the store app only (it renders nothing in a browser).
const UpdateNotice = lazy(() => import("../components/UpdateNotice.tsx"));
// Pull to refresh: only a touch screen has it, and only one loads its code (components/PullToRefresh.tsx).
const PullToRefresh = lazy(() => import("../components/PullToRefresh.tsx"));
const TOUCH = typeof window !== "undefined" && "ontouchstart" in window;

/** On a phone's browser, every fifth open, once the store app is live: offer it (lib/get-app.ts). */
function useAppOffer() {
  const [offer] = useState(() => {
    const platform = platformOf(navigator.userAgent, navigator.platform, navigator.maxTouchPoints);
    const link = storeToOffer({
      platform,
      installedWebApp: window.matchMedia?.("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true,
      storeApp: "Capacitor" in window,
      opens: countOpen(storage),
      links: storeLinks(import.meta.env.VITE_APP_STORE_URL, import.meta.env.VITE_PLAY_STORE_URL),
    });
    return link && platform ? { link, platform } : null;
  });
  const [open, setOpen] = useState(false);
  // A moment after the screen is up, not over the first paint.
  useEffect(() => {
    if (!offer) return;
    const timer = setTimeout(() => setOpen(true), 1200);
    return () => clearTimeout(timer);
  }, [offer]);
  return { offer: open ? offer : null, close: () => setOpen(false) };
}

export function Shell() {
  const appOffer = useAppOffer();
  const prefs = usePrefs();
  const who = useWho();
  const focused = useSyncExternalStore(focus.subscribe, focus.get);
  const connected = useSyncExternalStore(online.subscribe, online.get);
  const session = useSession();
  const { clubs, current, config: currentConfig, loading, errors: startupErrors } = useCurrentClub();
  const configs = useClubConfigs(clubs);
  const clubsQuery = useClubs();
  const lang = useLang();
  const cls = useWindowClass();
  const navReport = useSyncExternalStore(navStore.subscribe, navStore.get);
  const native = navReport.available;
  // The native bars are a bottom tab bar: never the web's side bar beside them.
  const nav = useNavKind();
  const side = nav === "side" && !native;
  const unreadAll = useUnread(useClubs().data?.clubs ?? null);
  // The app icon's count follows the Inbox's (lib/native/status.ts): reading a message takes it down.
  useEffect(() => {
    // Signed out: none.
    setAppBadge(prefs.token ? unreadAll : 0);
  }, [unreadAll, prefs.token]);
  // On the leading half of a Duo's inner display the side bar stands on the leading edge, the outer one of the screen (Split View).
  const edge = useNavEdge();
  // The side bar shows icons only: holding one shows its name, as Apple's own apps do on iPhone Duo (lifting opens it).
  const [peek, setPeek] = useState<string | null>(null);
  const holdTimer = useRef<number | undefined>(undefined);
  const hold = (id: string) =>
    side
      ? {
          onPointerDown: (e: React.PointerEvent) => {
            if (e.pointerType === "mouse") return;
            window.clearTimeout(holdTimer.current);
            holdTimer.current = window.setTimeout(() => setPeek(id), HOLD_MS);
          },
          onPointerUp: () => { window.clearTimeout(holdTimer.current); setPeek(null); },
          onPointerCancel: () => { window.clearTimeout(holdTimer.current); setPeek(null); },
          onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
        }
      : {};
  const { pathname, state, href } = useLocation();
  // The new navigation's rules (null with it off). Loaded before the shell first draws (router.tsx).
  const N = V2 ? navV2 : null;
  const competeChoice = (N?.useClubChoice ?? noChoice)("compete");
  // Back (or forward) to a page already seen: the router puts it back where it was scrolled to, so it is where it was
  // left, still. Home's and My profile's blocks slide in when you arrive, never when you return (styles/app.css
  // data-return): sliding up at a restored scroll position was the jump going back to Home.
  const at = state.__TSR_index;
  const seen = useRef<[number, number, string]>([at, 0, href]);
  if (seen.current[2] !== href) seen.current = [at, +(at < seen.current[0]), href];
  // On the side layout the head and the capsules float over the page: over the floodlit stage
  // (Arena, Leaderboard, Vision: components/Stage.tsx) at night they take its dark look.
  // By day the stage is light like the pages around it, so the capsules need no look of their own there.
  const dark = useMode() === "dark";
  const overStage = side && dark && STAGE_PATHS.test(pathname);
  const shellRef = useRef<HTMLDivElement>(null);
  const headRef = useRef<HTMLElement>(null);
  const navRef = useRef<HTMLElement>(null);
  const navigate = useNavigate();
  const router = useRouter();
  const queryClient = useQueryClient();

  // Signed out (here, on another tab's 401, or the token was refused): back to sign-in.
  useEffect(() => {
    if (!prefs.token) void navigate({ to: "/signin", replace: true });
  }, [prefs.token, navigate]);
  // A name saved anywhere (here, in Settings or on the website) ends the reminder.
  const named = !!session.data?.player.firstName.trim();
  useEffect(() => {
    if (prefs.needsDetails && named) store.set({ needsDetails: false });
  }, [prefs.needsDetails, named]);
  const onWelcome = pathname === "/welcome";

  // One club: it is the app's, everywhere. Two or more: Home is all of them
  // in Luvallplay's look; a club space is one club, in its look.
  const list = clubs ?? [];
  const multi = list.length > 1;
  const home = isHomePath(pathname);
  // With one club the person's own screens (profile, settings, messages, the club feed) still wear Luvallplay's look,
  // as they do with several; the club's own (Home, its tabs, the shop, membership) wear the club's.
  const generic = !multi && isGenericPath(pathname);
  const configOf = (c: Club): ClubConfig | null => configs[list.indexOf(c)] ?? null;
  const modulesOf = (c: Club) => configOf(c)?.modules ?? null;
  const space = !V2 && multi && !home ? spaceClub(list, modulesOf, prefs.club, moduleForPath(pathname)) : null;
  // The new navigation: the club is the address's on a club page, Compete's own choice on Compete, else (one club) the
  // person's club; never a stored "current club". Its look is the club page's own: the shell is always Luvallplay's.
  const urlClub = N ? N.clubOfPath(pathname) : null;
  const onCompete = !!N?.isCompetePath(pathname);
  const competeClub = V2 ? spaceClub(list, modulesOf, competeChoice, "arena") : null;
  const scopeV2 = urlClub ? (list.find((c) => c.slug === urlClub) ?? null) : onCompete ? competeClub : multi ? null : current;
  const scopeClub = V2 ? scopeV2 : multi ? space : current;
  const config = V2 ? null : multi ? (space ? configOf(space) : null) : generic ? null : currentConfig;
  // On the side layout the head and the tab capsule float over the page. Over the floodlit
  // stage (Arena, Leaderboard, Vision: always dark) they wear the club's dark look, as the
  // stage itself does (components/Stage.tsx); elsewhere the page's own. After every render:
  // the elements only exist once the shell is up.
  const stageTheme = config?.theme ?? null;
  useLayoutEffect(() => {
    for (const el of [headRef.current, navRef.current]) {
      if (!el) continue;
      if (overStage) {
        el.setAttribute("data-look-scope", "");
        applyTheme(el, stageTheme, "dark");
      } else if (el.hasAttribute("data-look-scope")) {
        applyTheme(el, null, "dark");
        for (const a of ["data-look-scope", "data-theme", "data-look", "data-theme-vars"]) el.removeAttribute(a);
      }
    }
  });
  const t = useT(config);
  // The tab's title names the screen, and a new screen takes the focus (so a
  // screen reader starts at its content, not at the tab that was tapped).
  const titleKey = N ? N.titleKeyForPathV2(pathname) : titleKeyForPath(pathname);
  useLook(config, titleKey ? t(titleKey) : undefined);
  const lastPath = useRef(pathname);
  useEffect(() => {
    if (lastPath.current === pathname) return;
    lastPath.current = pathname;
    // Only when something was activated to get here (a tab, a link, the top bar's Back, which is gone by now): a
    // redirect while the app opens leaves the keyboard's start where it is.
    const tapped = backTapped;
    backTapped = false;
    if (tapped || (document.activeElement && document.activeElement !== document.body)) mainRef.current?.focus({ preventScroll: true });
  }, [pathname]);

  // In no club yet: Home explains, and there are no club tabs to show.
  const noClub = !!clubs && list.length === 0;
  const tabs = noClub ? [] : multi ? visibleTabsAcross(list.map(modulesOf)) : visibleTabs(currentConfig ? currentConfig.modules : null);
  // Each tab in its club's words ("Wolf Vision" is a club's name for Vision).
  const tabLabel = (tab: (typeof tabs)[number]) => {
    if (!multi) return translator(lang, currentConfig?.terms ?? null)(tab.label);
    const target = spaceClub(list, modulesOf, prefs.club, tab.module);
    return translator(lang, (target && configOf(target)?.terms) || null)(tab.label);
  };
  const here = tabForPath(pathname);
  const hereV2 = N ? N.tabV2ForPath(pathname) : null;
  const back = N ? N.backTargetV2(pathname) : backTarget(pathname);
  // What Back says: the new navigation names the page you came from (lib/trail.ts), else the one this belongs under.
  N?.noteTrail(at, pathname);
  const said = back && N ? N.backLabelV2(N.cameFrom(at), back.parent) : null;
  const backName = back ? ((said && "club" in said ? list.find((c) => c.slug === said.club)?.name : said && t(said.key)) || t(back.parent)) : null;
  // Messages, My profile and the pages under them open as a page of their own, with Back and the page's name in the
  // top bar (its own heading steps aside). On a phone the buttons and the tab bar step aside too; on a wider window,
  // where the rail or the sidebar has room, they stay, so the page doesn't jump sideways.
  const focusPage = N ? N.isFocusPathV2(pathname) : isFocusPath(pathname);
  const focusChrome = focusPage && (native || nav === "bar" || nav === "side");
  // Into a page of its own and back out (styles/app.css data-enter): "in" as a page opens over the tabs (a short move
  // forward), "out" as the tabs come back (Home comes forward from just behind). Set before the new screen paints.
  // Where a view transition carries the move (lib/page-move.ts) it is that, not this.
  // On a Duo the system's tab bar steps aside or comes back too, and its room is the page's safe area: the page would
  // first show at the old width and then narrow (or widen), its text re-wrapping, a moment later. So there the page
  // waits, unseen (data-settling), until the shell reports the new room, at most a third of a second, and then shows
  // once, at its final size. In a view transition the page you leave stays on screen while it waits (holdMove).
  const [enter, setEnter] = useState<"in" | "out" | null>(null);
  const [settling, setSettling] = useState(false);
  const wasFocus = useRef(focusPage);
  const settleFrom = useRef(navReport);
  const roomed = useRef<() => void>(undefined);
  // The move that waits for the room to settle ("in" or "out"), or null.
  const pending = useRef<"in" | "out" | null>(null);
  useLayoutEffect(() => {
    if (wasFocus.current === focusPage) return;
    wasFocus.current = focusPage;
    // Only for a move into a page or back out of it (lib/page-move.ts): not a tab tapped from a page of its own (the rail
    // and the sidebar stay there), nor a back the browser has already animated (Safari's swipe from the edge).
    const dir = lastMove() === (focusPage ? "forward" : "back") ? (focusPage ? "in" : "out") : null;
    settleFrom.current = navReport;
    if (moving()) {
      if (native) holdMove(new Promise<void>((done) => window.setTimeout((roomed.current = done), 350)));
      return;
    }
    if (!native) {
      setEnter(dir);
      return;
    }
    // (On a Duo the page still waits for the bars' new room, moving or not.)
    pending.current = dir;
    setEnter(null);
    setSettling(true);
    const timer = window.setTimeout(settle, 350);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusPage]);
  // Settled: in one update the page stops waiting and its move (a fade in at the final size) starts, so it is never seen
  // for a frame before the move.
  function settle() {
    const dir = pending.current;
    pending.current = null;
    setSettling(false);
    if (dir) setEnter(dir);
  }
  // The new room is reported: show the page now.
  useLayoutEffect(() => {
    if (navReport === settleFrom.current) return;
    roomed.current?.();
    if (settling) settle();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [navReport, settling]);
  useEffect(() => {
    if (!enter) return;
    const timer = window.setTimeout(() => setEnter(null), 420);
    return () => window.clearTimeout(timer);
  }, [enter]);
  const barTitle = focusPage && back && titleKey ? t(titleKey) : null;
  // A screen of a module the club (or, with several, every club) has off doesn't exist.
  const known = V2 ? !!clubs && configs.every((c) => c !== null) : multi ? configs.length > 0 && configs.every((c) => c !== null) : !!currentConfig;
  const tabsV2 = N ? N.visibleTabsV2(list.map(modulesOf)) : [];
  const gone = V2 ? known && !!hereV2 && !tabsV2.some((x) => x.id === hereV2.id) : (noClub && !home) || (known && !!here && !tabs.some((x) => x.id === here.id));
  // The Arena's "your match is on" pill: the club whose Arena would open.
  const arenaClub = V2 ? competeClub : multi ? spaceClub(list, modulesOf, prefs.club, "arena") : current;
  const arenaOn = !!arenaClub && !!(V2 || multi ? configOf(arenaClub) : currentConfig)?.modules.includes("arena");
  const arenaCount = useArenaCount(arenaClub ?? null, who, arenaOn, pathname.startsWith("/arena"));
  // The bar's tabs, from either navigation. The new one's are Luvallplay's, in the person's language (no club's words).
  const plain = translator(lang, null);
  const navTabs: NavTab[] = V2
    ? tabsV2.map((x) => ({ id: x.id, path: x.path, label: plain(x.label), icon: TAB_ICON_V2[x.id], symbol: TAB_SYMBOL_V2[x.id], badge: x.id === "compete" ? arenaCount : 0, picture: x.id === "me" ? session.data?.player.avatarUrl : null }))
    : tabs.map((x) => ({ id: x.id, path: x.path, label: tabLabel(x), icon: TAB_ICON[x.id], symbol: TAB_SYMBOL[x.id], badge: x.id === "arena" ? arenaCount : 0 }));
  const hereId: string | null = V2 ? (hereV2?.id ?? null) : (here?.id ?? null);
  useEffect(() => {
    if (gone) void navigate({ to: "/home", replace: true });
  }, [gone, navigate]);

  // What the first screen needs and doesn't have yet: the list of clubs, and with one club its look.
  // By whether it's there, not by "pending": a failed request with no data flips back to "pending"
  // with every refetch (each screen that mounts asks again), which kept the splash up for ever.
  const startupWaiting = !!prefs.token && (!clubsQuery.data || (!multi && !!current && !currentConfig));
  const [retried, setRetried] = useState({ attempt: 0, errors: 0 });
  const startup = useStartupView(startupWaiting, startupErrors > retried.errors, retried.attempt);
  const retryStartup = () => {
    setRetried((r) => ({ attempt: r.attempt + 1, errors: startupErrors }));
    void clubsQuery.refetch();
    void queryClient.invalidateQueries({ queryKey: ["config"] });
  };

  // Pull down from the top to refresh (components/PullToRefresh.tsx): everything on screen is asked for again,
  // what waits on this device is sent, and the screen is drawn anew, which clears any control left in a state
  // only a fresh load would (unless it holds unsent words or a chosen file: lib/pull.ts holdsInput). Pulling past the bottom only stretches the page, as every iPhone list does.
  const [fresh, setFresh] = useState(0);
  const mainRef = useRef<HTMLElement>(null);
  // The elements are there once the shell is (not while the splash is up), so these wait for that.
  const ready = !!prefs.token && !startupWaiting && startup !== "error";
  const pull = {
    shell: shellRef,
    // On the side layout the head scrolls with the page, so the shell itself is what scrolls.
    scroller: side ? shellRef : mainRef,
    head: headRef,
    side,
    // Not while a screen has the touch to itself: the camera and the labelling tool.
    enabled: ready && !pathname.startsWith("/vision/track") && !pathname.startsWith("/vision/label") && !focused,
    refresh: () =>
      Promise.allSettled([
        sendQueued(queryClient),
        // Not a query that is only there to read another's answer (skipToken), nor one switched off.
        queryClient.refetchQueries({ type: "active", predicate: (q) => q.options.queryFn !== skipToken && !q.isDisabled() }),
      ]),
    // After the refresh the screen is drawn anew, unless it holds what the person hasn't sent (a post's draft, a
    // reply, a chosen photo): the data is fresh either way, and their words stay (components/PullToRefresh.tsx).
    page: mainRef,
    redraw: () => setFresh((n) => n + 1),
  };

  // On a Duo: hand the tabs, the messages count and the picture to the native bars, and follow their taps.
  const avatar = session.data?.player;
  const navInitials = playerInitials(avatar);
  const tabKey = navTabs.map((x) => `${x.id}:${x.label}`).join("|");
  useEffect(() => {
    // Signed out: the system's bars go with the signed-in screens, so sign-in looks as it does on first launch.
    if (native && !prefs.token) void hideNav();
    if (!native || !ready) return;
    void pushNav({
      tabs: navTabs.map((x) => ({ id: x.id, label: x.label, symbol: x.symbol, ...(V2 ? { icon: bundled(x.icon) } : {}), avatar: !!x.picture, badge: x.badge })),
      selected: hereId,
      title: titleKey ? t(titleKey) : (config?.club.name ?? t("brand")),
      back: backName ? { label: backName } : null,
      focus: focusPage,
      active: /^\/inbox(\/|$)/.test(pathname) ? "messages" : (V2 ? /^\/settings(\/|$)/ : /^\/(profile|settings)(\/|$)/).test(pathname) ? "profile" : V2 && pathname === "/clubs/find" ? "search" : null,
      // The page's own colours (read after the look is applied), so the bars and what shows beside them match it.
      tint: cssToHex(getComputedStyle(document.documentElement).getPropertyValue("--primary")),
      background: cssToHex(getComputedStyle(document.body).backgroundColor),
      // The new navigation: the page's own three top buttons (search, announcements, Settings), with the same icons.
      search: V2 ? { label: t("top_search"), symbol: "magnifyingglass", icon: bundled("search") } : undefined,
      messages: V2 ? { badge: unreadAll, label: t("ann_title"), symbol: "megaphone", icon: bundled("megaphone") } : { badge: unreadAll, label: t("msg_title") },
      profile: { label: t(V2 ? "nav_settings" : "nav_profile"), initials: navInitials, avatarUrl: avatar?.avatarUrl ?? null, ...(V2 ? { symbol: "gearshape", icon: bundled("gear") } : {}) },
      visible: !focused && !pathname.startsWith("/vision/track"),
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [native, ready, tabKey, hereId, arenaCount, unreadAll, navInitials, avatar?.avatarUrl, focused, pathname, lang, titleKey, backName, config?.club.name, dark, config?.theme, focusPage, prefs.token]);
  // How tall the system's top bar is, for the page's first heading to share its row (styles/app.css data-native-top).
  useLayoutEffect(() => {
    const el = shellRef.current;
    if (!el || !native) return;
    el.style.setProperty("--native-bar-h", `${navReport.barTop}px`);
    // The new navigation floats three buttons (search, announcements, Settings) beside the clock, about 305pt in from the
    // edge on the Duo's inner display: a heading on that row stops short of them. In px: the buttons don't grow with text.
    if (V2) el.style.setProperty("--native-pill-w", "288px");
    return () => {
      el.style.removeProperty("--native-bar-h");
      el.style.removeProperty("--native-pill-w");
    };
  }, [native, navReport.barTop, ready]);
  useEffect(() => {
    if (!native) return;
    return onNavEvents({
      onTab: (id) => {
        const tab = (navV2 ? navV2.TABS_V2 : TABS).find((x) => x.id === id);
        if (tab) void navigate({ to: tab.path });
      },
      onSearch: () => void navigate({ to: "/clubs/find" }),
      onMessages: () => void navigate({ to: "/inbox" }),
      onProfile: () => void navigate({ to: V2 ? "/settings" : "/profile" }),
      // Back, as the page's own button does it: the screen the person came from, else the one this belongs under.
      onBack: () => {
        // A sheet or dialog open: it closes first, as Escape and Android's back button do.
        if (closeTopDialog() || !back) return;
        if (router.history.canGoBack()) return router.history.back();
        asBack();
        void navigate({ to: back.to as "/home", replace: true });
      },
    });
  }, [native, navigate, back, router]);

  // The side layout stacks the messages and the picture above the tabs: how tall the tabs are, as they change.
  useLayoutEffect(() => {
    const root = shellRef.current;
    const nav = navRef.current;
    if (!ready || !side || !root || !nav) return;
    const measure = () => root.style.setProperty("--side-nav-h", `${nav.offsetHeight}px`);
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(nav);
    return () => {
      watch.disconnect();
      root.style.removeProperty("--side-nav-h");
    };
  }, [side, ready]);

  if (!prefs.token) return <Splash />;
  // Wait for the list of clubs (it's saved on the device, so this is normally at once):
  // one club or several decides what Home is, and nothing should flip after it shows.
  // Never for ever (lib/startup.ts): failed, or too long, and it says so, with Try again and Sign out.
  if (startup === "error") return <StartupError onRetry={retryStartup} unavailable={serverUnavailable(clubsQuery.error)} />;
  if (startupWaiting) return <Splash />;

  // A club's space whose club isn't known yet (its config is loading): the mark, not another club's screen.
  const waiting = V2 ? onCompete && !competeClub && !known : multi && !home && !space && !known;
  const screen = waiting ? <Splash /> : <Suspense fallback={<Splash />}>{gone ? null : <Fragment key={fresh}><Outlet /></Fragment>}</Suspense>;

  return (
    <div ref={shellRef} className="shell" data-scroll-restoration-id="shell" data-tabs={noClub && !V2 ? "none" : undefined} data-window-class={cls} data-nav={native ? "bar" : nav} data-native-nav={native ? "" : undefined} data-native-top={native ? ((here || (V2 && /^\/(community|clubs)$/.test(pathname))) && !back ? "overlap" : "clear") : undefined} data-page={pathname === "/home" ? "home" : undefined} data-return={seen.current[1] ? "" : undefined} data-page-focus={focusChrome ? "" : undefined} data-bar-title={barTitle ? "" : undefined} data-enter={enter ?? undefined} data-settling={settling ? "" : undefined} data-edge={side ? edge : undefined} data-focus={focused ? "on" : undefined}>
      <a className="skip-link" href="#main">{t("skip_to_content")}</a>
      <div className="notice-area" aria-live="polite">
        <Suspense fallback={null}>
          <NoticeBanner go={(path) => router.history.push(path)} t={t} />
        </Suspense>
      </div>
      {TOUCH && (
        <Suspense fallback={null}>
          <PullToRefresh {...pull} label={t("refreshing")} />
        </Suspense>
      )}
      <header ref={headRef} className="shell-head" data-space={V2 ? "home" : multi ? (home ? "home" : "club") : undefined} data-back={back ? "" : undefined}>
        {back && <BackButton target={back} page={backName!} t={t} compact={!!barTitle} />}
        {barTitle ? (
          <p className="head-title" aria-hidden="true">{barTitle}</p>
        ) : back ? (
          <span className="head-fill" />
        ) : V2 || (multi && home) ? (
          <p className="space-title">
            <LuvallplayMark size={30} brand />
            <span className="club-name">{t("brand")}</span>
          </p>
        ) : multi && space ? (
          <SpacePicker clubs={list} current={space} configOf={configOf} module={moduleForPath(pathname)} />
        ) : (
          <>
            {config?.theme.logoUrl ? <ClubLogo config={config} /> : !config && <LuvallplayMark size={30} brand />}
            <p className="club-name">{config?.club.name ?? t("brand")}</p>
          </>
        )}
        {!native && !focusChrome && (V2 ? <TopActionsV2 clubs={clubs} t={t} /> : <TopActions clubs={clubs} t={t} />)}
      </header>
      {(V2 || !noClub) && !native && !focusChrome && (
        <nav ref={navRef} className="shell-nav" aria-label={t("nav_label")}>
          <ul>
            {navTabs.map((tab) => (
              <li key={tab.id}>
                <Link
                  to={tab.path as "/home"}
                  className="tab"
                  // The new navigation's tabs stand for a whole area (Clubs for every club page, Compete for both its views).
                  activeProps={V2 ? undefined : { "aria-current": "page" }}
                  aria-current={V2 && hereId === tab.id ? "page" : undefined}
                  data-peek={peek === tab.id ? "" : undefined}
                  {...hold(tab.id)}
                >
                  {/* Me is the person's own picture, once they've set one. */}
                  {tab.picture ? <img className="tab-picture" src={tab.picture} alt="" width={24} height={24} /> : <Icon name={tab.icon} />}
                  <span className="tab-label">{tab.label}</span>
                  {side && <span className="tab-peek" aria-hidden="true">{tab.label}</span>}
                  {tab.badge > 0 && (
                    <>
                      <span className="badge tab-badge" aria-hidden="true">{badgeText(tab.badge)}</span>
                      <span className="visually-hidden">{t("nav_arena_waiting", { n: tab.badge })}</span>
                    </>
                  )}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      )}
      <main className="shell-main" id="main" data-scroll-restoration-id="main" tabIndex={-1} ref={mainRef}>
        {arenaOn && !pathname.startsWith("/arena") && <MatchPill slug={arenaClub?.slug ?? null} who={who} t={t} />}
        {prefs.needsDetails && !onWelcome && (
          <Notice>
            {t("needs_details")} <Link to="/welcome">{t("needs_details_link")}</Link>
          </Notice>
        )}
        {scopeClub?.status === "disabled" && <Notice tone="error">{t("club_disabled", { club: scopeClub.name })}</Notice>}
        {competeClub && onCompete && <CompeteBar clubs={list} current={competeClub} configOf={configOf} t={t} pathname={pathname} />}
        {isNative() && (
          <Suspense fallback={null}>
            <UpdateNotice />
          </Suspense>
        )}
        {!connected ? <Notice>{t("offline_saved")}</Notice> : session.isError && !session.data && <Notice tone="error">{t("offline")}</Notice>}
        {scopeClub ? <ClubScopeProvider club={scopeClub}>{screen}</ClubScopeProvider> : screen}
        {/* "on Luvallplay" under a club's look; in Luvallplay's own it would say nothing. */}
        {config && (
          <footer className="shell-foot">
            <OnLuvallplay />
          </footer>
        )}
        {appOffer.offer && !focused && (
          <Suspense fallback={null}>
            <GetTheApp link={appOffer.offer.link} platform={appOffer.offer.platform} onClose={appOffer.close} />
          </Suspense>
        )}
      </main>
    </div>
  );
}

/** The splash, or "couldn't open" once it failed or waited too long (lib/startup.ts). */
function useStartupView(waiting: boolean, failed: boolean, attempt: number): StartupView {
  const [since, setSince] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!waiting) {
      setSince(null);
      return;
    }
    const start = Date.now();
    setSince(start);
    setNow(start);
    const timer = window.setTimeout(() => setNow(Date.now()), STARTUP_LIMIT_MS);
    return () => window.clearTimeout(timer);
  }, [waiting, attempt]);
  return startupView({ waiting, failed, waitedMs: since === null ? 0 : now - since });
}


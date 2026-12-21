// What screens read: the choices, who is signed in, their clubs, the current
// club and its config, the text.
import { createContext, createElement, useContext, useEffect, useMemo, useSyncExternalStore, type ReactNode } from "react";
import { useQueries, useQuery } from "@tanstack/react-query";
import { useLocation } from "@tanstack/react-router";
import type { ResponseOf } from "@luvallplay/api/contract";
import { api, apiForClub, storage, store } from "./app.ts";
import { ownerOf } from "./lib/offline.ts";
import { langs, loadLang, pickLang, translator, type Lang, type T, type UiLang } from "./lib/messages.ts";
import type { Prefs } from "./lib/store.ts";
import { resolveMode, type Mode } from "./lib/theme.ts";
import { withProductRules } from "./lib/modules.ts";
import { serverUnavailable } from "./lib/startup.ts";
import { navV2Enabled } from "./lib/nav-flag.ts";
import { navEdge, navFor, parseSeat, windowClass, type NavKind, type WindowClass } from "./lib/window-class.ts";

export type ClubConfig = ResponseOf<"clubs.config">;
export type Club = ResponseOf<"clubs.list">["clubs"][number];

export function usePrefs(): Prefs {
  return useSyncExternalStore(store.subscribe, store.get);
}

/**
 * Whose data a query holds: a fingerprint of the session, or null when signed
 * out. Query keys carry this, never the session token itself, because keys
 * are written to the saved screens (lib/offline.ts) and show up in errors
 * and dev tools.
 */
export function useWho(): string | null {
  const { token } = usePrefs();
  return useMemo(() => (token ? ownerOf(token) : null), [token]);
}

export function useSession() {
  const who = useWho();
  return useQuery({ queryKey: ["session", who], queryFn: ({ signal }) => api.auth.session({ signal }), enabled: !!who, staleTime: 5 * 60_000 });
}

export function useClubs() {
  const who = useWho();
  return useQuery({ queryKey: ["clubs", who], queryFn: ({ signal }) => api.clubs.list({ signal }), enabled: !!who, staleTime: 60_000 });
}

/** The last config seen for a club, so its look is there at once on the next start. */
function remembered(slug: string): ClubConfig | undefined {
  try {
    const raw = storage.get(`config.${slug}`);
    const parsed = raw ? (JSON.parse(raw) as ClubConfig) : undefined;
    return parsed?.club?.slug === slug && parsed.theme?.light && parsed.theme?.dark && Array.isArray(parsed.modules) ? withProductRules({ ...parsed, club: { ...parsed.club, sports: parsed.club.sports ?? [] } }) : undefined;
  } catch {
    return undefined;
  }
}

/** A club's public config (look, modules, terms, money). `apiBase` is the club's own API when known. */
export function useClubConfig(slug: string | null, apiBase?: string) {
  const query = useQuery({
    queryKey: ["config", slug],
    queryFn: async ({ signal }) => withProductRules(await apiForClub(apiBase).clubs.config({ club: slug as string }, { signal })),
    enabled: !!slug,
    staleTime: 60_000,
    initialData: () => (slug ? remembered(slug) : undefined),
    initialDataUpdatedAt: 0,
    retry: (count, err) => ![404, 503].includes((err as { status?: number }).status ?? 0) && count < 2,
  });
  useEffect(() => {
    if (slug && query.data && query.dataUpdatedAt > 0) storage.set(`config.${slug}`, JSON.stringify(query.data));
  }, [slug, query.data, query.dataUpdatedAt]);
  return query;
}

// ── Several clubs ────────────────────────────────────────────────────────
// A person in two or more clubs sees Home (Me, the inbox, Settings) for all
// of them at once, in Luvallplay's look, each item labelled with its club;
// a club's own spaces (Player, Arena, Leaderboard, Vision, Membership) show
// one club, in its look, picked in the top bar. With one club nothing of
// this shows: the app is that club's, everywhere.

/** A part of the screen that belongs to one club: everything inside it (data, words, money, actions) is that club's. */
const ClubScope = createContext<Club | null>(null);

export function ClubScopeProvider({ club, children }: { club: Club; children: ReactNode }) {
  return createElement(ClubScope.Provider, { value: club }, children);
}

/** The club of the part of the screen this is in, or null outside one. */
export function useScopeClub(): Club | null {
  return useContext(ClubScope);
}

/** Two or more clubs: Home brings them together. */
export function useMultiClub(): boolean {
  const clubs = useClubs();
  return (clubs.data?.clubs.length ?? 0) > 1;
}

/** Every club's config, in the order of the list (null while one is loading). */
export function useClubConfigs(clubs: readonly Club[] | null): (ClubConfig | null)[] {
  return useClubConfigStates(clubs).configs;
}

/**
 * Whether one of the person's clubs has `module` on (its config lists it):
 * the lazy Social pieces (Home's card, Settings' part, the Arena's line) and
 * the Marketplace's (Home's "From players", My profile's "My listings")
 * fetch their code only then, so nobody else downloads it.
 */
export function useAnyClubWith(module: "social" | "marketplace"): boolean {
  const clubs = useClubs().data?.clubs ?? null;
  return useClubConfigs(clubs).some((c) => !!c?.modules.includes(module));
}

export const useAnySocialClub = (): boolean => useAnyClubWith("social");

/** The same, and whether one of them couldn't be read (so a screen waiting on them can say so, not wait for ever). */
export function useClubConfigStates(clubs: readonly Club[] | null): { configs: (ClubConfig | null)[]; failed: boolean; retry: () => void } {
  const results = useQueries({
    queries: (clubs ?? []).map((c) => ({
      queryKey: ["config", c.slug],
      queryFn: async ({ signal }: { signal: AbortSignal }) => withProductRules(await apiForClub(c.apiBase).clubs.config({ club: c.slug }, { signal })),
      staleTime: 60_000,
      initialData: () => remembered(c.slug),
      initialDataUpdatedAt: 0,
    })),
  });
  return {
    configs: results.map((r) => r.data ?? null),
    // Failed at least once and still nothing: a refetch (another screen's observer mounting) puts a
    // query with no data back to "pending", which would read as loading again, and again.
    failed: results.some((r) => r.errorUpdateCount > 0 && !r.data),
    retry: () => results.forEach((r) => r.isError && void r.refetch()),
  };
}

/**
 * The person's clubs and the one they are looking at: the club of the part
 * of the screen this is in, else the stored choice when it is theirs, else
 * the first.
 */
export function useCurrentClub() {
  const scope = useContext(ClubScope);
  const { club: chosen } = usePrefs();
  const clubs = useClubs();
  const list = clubs.data?.clubs ?? null;
  const current = scope ?? (list ? (list.find((c) => c.slug === chosen) ?? list[0] ?? null) : null);
  // Before the list arrives, the stored choice already gives the look.
  const slug = current?.slug ?? chosen;
  const config = useClubConfig(slug, current?.apiBase);
  // How many times the clubs or the club's config failed: the splash counts the failures since the
  // last Try again (screens/Shell.tsx), since "pending" alone flips back with every refetch.
  const errors = clubs.errorUpdateCount + (slug ? config.errorUpdateCount : 0);
  // The server said "temporarily unavailable" (503): the start-up error says that, not "couldn't reach your club".
  const unavailable = serverUnavailable(clubs.error, slug ? config.error : null);
  return { clubs: list, current, slug, config: config.data ?? null, loading: clubs.isPending || (!!slug && config.isPending), errors, unavailable };
}

export function useSystemDark(): boolean {
  return useSyncExternalStore(
    (onChange) => {
      const mq = window.matchMedia("(prefers-color-scheme: dark)");
      mq.addEventListener("change", onChange);
      return () => mq.removeEventListener("change", onChange);
    },
    () => window.matchMedia("(prefers-color-scheme: dark)").matches,
  );
}

export function useMode(): Mode {
  return resolveMode(usePrefs().theme, useSystemDark());
}

export function useWindowClass(): WindowClass {
  return useSyncExternalStore(
    (onChange) => {
      window.addEventListener("resize", onChange);
      return () => window.removeEventListener("resize", onChange);
    },
    () => windowClass(window.innerWidth),
  );
}

/** Whether the phone is opened like a book: the browser's viewport segments, or the store app's fold report (<html data-fold>, lib/native/fold.ts). */
function folded(): boolean {
  return window.matchMedia?.("(horizontal-viewport-segments: 2)").matches === true || document.documentElement.getAttribute("data-fold") === "vertical";
}

/** Where the window sits on a Duo display, as the shell reported it (<html data-seat>, lib/native/status.ts); null elsewhere. */
function seat() {
  return parseSeat(document.documentElement.getAttribute("data-seat"));
}

/** The navigation for this window and screen (lib/window-class.ts navFor). */
export function useNavKind(): NavKind {
  return useSyncExternalStore(
    (onChange) => {
      window.addEventListener("resize", onChange);
      const mq = window.matchMedia?.("(horizontal-viewport-segments: 2)");
      mq?.addEventListener?.("change", onChange);
      // The store app tells the page about the fold by setting data-fold on <html>.
      const watch = new MutationObserver(onChange);
      watch.observe(document.documentElement, { attributes: true, attributeFilter: ["data-fold", "data-seat"] });
      return () => {
        window.removeEventListener("resize", onChange);
        mq?.removeEventListener?.("change", onChange);
        watch.disconnect();
      };
    },
    () => navFor(window.innerWidth, { width: window.screen?.width ?? 0, height: window.screen?.height ?? 0 }, { height: window.innerHeight, folded: folded(), seat: seat() }),
  );
}

/** The side bar's edge: leading for the leading half of a Duo's inner display, else trailing. */
export function useNavEdge(): "start" | "end" {
  return useSyncExternalStore(
    (onChange) => {
      const watch = new MutationObserver(onChange);
      watch.observe(document.documentElement, { attributes: true, attributeFilter: ["data-seat"] });
      return () => watch.disconnect();
    },
    () => navEdge(seat()),
  );
}

/** The language the words are in: en, vi, Chinese (the account's, or chosen in Settings) or (chosen in Settings, never assumed) te reo Maori. */
export function useUiLang(): UiLang {
  const { lang } = usePrefs();
  const session = useSession();
  return pickLang(lang, session.data?.player.uiLang, typeof navigator === "undefined" ? null : navigator.language);
}

/** The language of everything that isn't words (the club's own names, the account, the complete dictionaries): te reo Maori and Chinese read as English. */
export function useLang(): Lang {
  const lang = useUiLang();
  return lang === "vi" ? "vi" : "en";
}

/** The translator for the person's language. Pass the club's config to use the club's own words. */
export function useT(config?: ClubConfig | null): T {
  const lang = useUiLang();
  const terms = config?.terms ?? null;
  // The language's text may still be on its way (lib/messages.ts): asked for here, drawn again when it lands.
  const ready = useSyncExternalStore(langs.subscribe, () => langs.ready(lang));
  useEffect(() => {
    if (!ready) void loadLang(lang).catch(() => {});
  }, [lang, ready]);
  return useMemo(() => translator(lang, terms), [lang, terms, ready]); // eslint-disable-line react-hooks/exhaustive-deps
}

/** Going from Home into a club's own page: that club becomes the one shown there. */
export function useEnterClub(): () => void {
  const scope = useContext(ClubScope);
  return () => {
    if (scope) store.set({ club: scope.slug });
  };
}

/**
 * Whether this address is a club's invite on a page of its own (/c/<club>: the club's look, then sign-in), outside the
 * shell: always with today's navigation; with the new one (lib/nav-flag.ts) for someone signed out or not in the club.
 * A member with the new navigation gets the club's page instead (screens/club/ClubSpace.tsx).
 */
export function useBareInvite(): boolean {
  const pathname = useLocation({ select: (l) => l.pathname });
  const { token } = usePrefs();
  const clubs = useClubs().data?.clubs;
  const invite = /^\/c\/([^/]+)\/?$/.exec(pathname);
  if (!invite) return false;
  if (!navV2Enabled() || !token) return true;
  const slug = invite[1];
  return !!clubs && !clubs.some((c) => c.slug === slug);
}

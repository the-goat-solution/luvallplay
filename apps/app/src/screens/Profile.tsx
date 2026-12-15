// My profile (Me, with the new navigation): who the person is, everything that is theirs, in one place, laid out
// as a person's page in Community is (docs/design/app-restructure): a header, then tabs kept in the address (?tab=).
// - The header: picture, name, email; under it the way to My stats (every number is on that one page).
// - Overview: How you play (level, preferred side, style, discipline; private to the person), Memberships (each
//   club's, or the way in, with Manage), My photos, family, and "Club pages" (a club's membership, shop and polls).
// - Posts (with Social): the person's own posts. Listings (with the Marketplace): everything they sell.
// - Settings (screens/Settings.tsx): picture and details, privacy, language,
//   appearance, connected apps, install, Club admin, signing out. With the new
//   navigation the picture is changed from the pencil on the header's picture;
//   Settings is the gear's own page. (The club's website is the club page's, not here.)
// With several clubs it is Luvallplay's, like Home, each card tagged with
// its club; with one, the club's.
import { ClubSurface } from "../components/club-look.ts";
import { lazy, Suspense, useEffect, useId, useState } from "react";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { useQueries } from "@tanstack/react-query";
import { hub } from "@luvallplay/i18n/hub";
import { apiForClub, store } from "../app.ts";
import { ClubScopeProvider, useAnyClubWith, useAnySocialClub, useClubConfigs, useClubs, useCurrentClub, useSession, useT, type Club, type ClubConfig, useWho } from "../hooks.tsx";
import { Icon, type IconName } from "../components/Icon.tsx";
import { TabPanel, Tabs } from "../components/Tabs.tsx";
import { ClubTag } from "../components/ClubTag.tsx";
import { shortcutV2 } from "../lib/home.ts";
import { useNs } from "../lib/ns-words.ts";
import { tabOf } from "../lib/tabs.ts";
import { meKey, type Me } from "./me/data.ts";
import { JoinCard, MembershipCard } from "./me/Membership.tsx";
import { PhotosCard } from "./me/Photos.tsx";
import { SettingsSections } from "./Settings.tsx";
import { AvatarEdit, type AvatarNote } from "./me/AvatarEdit.tsx";
import { navV2Enabled } from "../lib/nav-flag.ts";
import { usePlace } from "./me/parts.tsx";
import { dayLabel } from "../lib/format.ts";
import { LoadError } from "../components/LoadError.tsx";
import { Bones } from "../components/Skeleton.tsx";
import { failed, type Loadable } from "../lib/load-state.ts";
import { FamilyEntry } from "./family/Entry.tsx";
import { LazyPlayingCard } from "./playing/LazyCard.tsx";
import { Picture } from "../components/Picture.tsx";

const V2 = navV2Enabled();
// Each tab's own code (Social's, the Marketplace's) is fetched when the tab opens.
const MyPosts = lazy(() => import("./social/PersonPosts.tsx"));
const MineList = lazy(() => import("./market/MineList.tsx"));
const TABS = "me";
type MeTabId = "overview" | "posts" | "listings";

type MeQuery = Loadable & { data?: Me; refetch: () => unknown };

/** The membership in one word or two: "Active · renews 18 Dec" with one club, "Member at 1 of 2 clubs" with several. */
function usePill(clubs: Club[], results: MeQuery[], multi: boolean): { text: string; active: boolean } | null {
  const { config } = useCurrentClub();
  const t = useT(multi ? null : config);
  const { locale } = usePlace();
  const loaded = results.filter((r) => r.data);
  if (loaded.length === 0) return null;
  if (multi) {
    const members = loaded.filter((r) => r.data?.membership).length;
    return members > 0 ? { text: t("home_pill_member", { n: members, total: clubs.length }), active: true } : { text: clubs.length === 1 ? t("home_pill_clubs_one") : t("home_pill_clubs", { n: clubs.length }), active: false };
  }
  const m = loaded[0].data?.membership;
  if (!m) return { text: t("me_pill_none"), active: false };
  if (m.status === "past_due") return { text: t("mem_status_past_due"), active: false };
  if (m.autoRenews && m.periodEnd) return { text: t("me_pill_renews", { date: dayLabel(m.periodEnd, locale) }), active: true };
  // A paid follow-on membership carries them on: the pill shows when that one ends (as on the website).
  const end = m.next?.periodEnd ?? m.periodEnd;
  return end ? { text: t("me_pill_ends", { date: dayLabel(end, locale) }), active: true } : { text: t("me_pill_active"), active: true };
}

function Head({ pill, waiting }: { pill: { text: string; active: boolean } | null; waiting: boolean }) {
  const session = useSession();
  const p = session.data?.player;
  const name = p ? `${p.firstName} ${p.lastName}`.trim() || p.displayName : "";
  const initials = p ? `${p.firstName.trim()[0] ?? ""}${p.lastName.trim()[0] ?? ""}`.toUpperCase() : "";
  const t = useT();
  const [note, setNote] = useState<AvatarNote | null>(null);
  return (
    <header className="profile-head">
      {/* The picture is changed or removed here, from the pencil on it (screens/me/AvatarEdit.tsx). */}
      {V2 && p ? (
        <AvatarEdit url={p.avatarUrl ?? null} initials={initials} onNote={setNote} />
      ) : (
        <Picture as="div" className="avatar avatar-large" src={p?.avatarUrl} initials={initials} />
      )}
      <div className="profile-who">
        <h1>{name || t("nav_profile")}</h1>
        {p && <p className="muted">{p.email}</p>}
        {pill ? <span className={`pill${pill.active ? " pill-active" : ""}`}>{pill.text}</span> : waiting && <span className="pill skeleton sk-pill" aria-hidden="true">&nbsp;</span>}
        {note && <p className={note.ok ? "muted small" : "small avatar-note-error"} role={note.ok ? "status" : "alert"}>{note.text}</p>}
      </div>
    </header>
  );
}

function useMeAll(clubs: Club[]): MeQuery[] {
  const who = useWho();
  return useQueries({
    queries: clubs.map((c) => ({
      queryKey: meKey(c.slug, who),
      queryFn: ({ signal }: { signal: AbortSignal }) => apiForClub(c.apiBase).me.home({ club: c.slug }, { signal }),
      enabled: !!who,
      staleTime: 30_000,
    })),
  });
}

function Memberships({ clubs, multi, results }: { clubs: Club[]; multi: boolean; results: MeQuery[] }) {
  const session = useSession();
  const { config } = useCurrentClub();
  const t = useT(multi ? null : config);
  const configs = useClubConfigs(clubs);
  const id = useId();
  const cards = clubs.flatMap((club, i) => {
    const me = results[i].data as Me | undefined;
    // A club's Me on the way: its card's blocks, so the card doesn't arrive and push Settings down.
    if (!me) {
      if (failed(results[i])) return [{ club, node: <LoadError compact onRetry={() => void results[i].refetch()} /> }];
      return configs[i]?.modules.includes("memberships") ? [{ club, node: <Bones spec="C218" /> }] : [];
    }
    const node = me.membership ? <MembershipCard m={me.membership} /> : me.join ? <JoinCard join={me.join} /> : null;
    return node ? [{ club, node }] : [];
  });
  const photos = session.data
    ? clubs.filter((_, i) => configs[i]?.modules.includes("gallery"))
    : [];
  if (cards.length === 0 && photos.length === 0) return null;
  return (
    <section className="stack profile-section" aria-labelledby={id}>
      <h2 className="section-title" id={id}>{t("profile_memberships")}</h2>
      <div className="panes">
        {cards.map(({ club, node }) => (
          <ClubScopeProvider key={club.slug} club={club}>
            <ClubSurface config={configs[clubs.indexOf(club)] ?? club}>{node}</ClubSurface>
          </ClubScopeProvider>
        ))}
        {session.data &&
          photos.map((club) => (
            <ClubScopeProvider key={`photos:${club.slug}`} club={club}>
              <PhotosCard t={t} playerId={session.data!.player.id} onlyWhenOn={multi} />
            </ClubScopeProvider>
          ))}
      </div>
    </section>
  );
}

/** A club's own pages that Home no longer lists (membership, shop, polls): one row each, named by the club with several. */
function ClubPages({ clubs, configs, multi, market }: { clubs: Club[]; configs: (ClubConfig | null)[]; multi: boolean; market: boolean }) {
  const t = useT(null);
  const w = useNs("hub", hub);
  const id = useId();
  const pages: { to: "/membership" | "/shop" | "/polls"; module: string; label: string; icon: IconName }[] = [
    { to: "/membership", module: "memberships", label: t("mem_title"), icon: "card" },
    { to: "/shop", module: "shop", label: t("shop_title"), icon: "bag" },
    { to: "/polls", module: "polls", label: t("polls_short"), icon: "calendar" },
  ];
  const rows = clubs.flatMap((club, i) => pages.filter((p) => configs[i]?.modules.includes(p.module)).map((p) => ({ club, config: configs[i], ...p })));
  // The old navigation has no Community tab: this is the Marketplace's way in when Home's highlights are hidden (nothing listed).
  const marketRow = market && !V2;
  if (rows.length === 0 && !marketRow) return null;
  return (
    <section className="stack profile-section" aria-labelledby={id}>
      <h2 className="section-title" id={id}>{w("club_links")}</h2>
      <ul className="rows club-pages">
        {rows.map((r) => (
          <li key={`${r.club.slug}:${r.to}`}>
            {/* With the new navigation the page is inside the club's own page; before it, the club is chosen on the way. */}
            <Link to={(V2 ? (shortcutV2(r.to, r.club.slug) ?? r.to) : r.to) as "/membership"} className="row" onClick={() => store.set({ club: r.club.slug })} data-entry={r.to.slice(1)}>
              <Icon name={r.icon} size={20} />
              <span className="row-text">
                <strong>{r.label}</strong>
                {multi && <span className="muted small"><ClubTag club={r.club} config={r.config} /></span>}
              </span>
              <Icon name="chevronRight" size={20} />
            </Link>
          </li>
        ))}
        {marketRow && (
          <li>
            <Link to="/market" className="row" data-entry="market">
              <Icon name="bag" size={20} />
              <span className="row-text"><strong>{w("tab_market")}</strong></span>
              <Icon name="chevronRight" size={20} />
            </Link>
          </li>
        )}
      </ul>
    </section>
  );
}

export default function ProfileScreen() {
  const clubs = useClubs().data?.clubs ?? [];
  const multi = clubs.length > 1;
  const results = useMeAll(clubs);
  const pill = usePill(clubs, results, multi);
  const configs = useClubConfigs(clubs);
  const t = useT(null);
  const w = useNs("hub", hub);
  const navigate = useNavigate();
  const social = useAnySocialClub();
  const market = useAnyClubWith("marketplace");
  const ids: MeTabId[] = ["overview", ...(social ? ["posts" as const] : []), ...(market ? ["listings" as const] : [])];
  const tab = tabOf(ids, (useSearch({ strict: false }) as { tab?: unknown }).tab);
  const base = V2 ? "/me" : "/profile";
  const label = (id: MeTabId) => w(id === "overview" ? "tab_overview" : id === "posts" ? "tab_posts" : "tab_listings");
  const waitingTab = <div className="card skeleton social-post-skeleton" aria-busy="true" />;
  // /settings lands here: open at the settings.
  useEffect(() => {
    if (window.location.hash === "#settings") document.getElementById("settings")?.scrollIntoView();
  }, []);
  return (
    <section className="screen stack profile" data-screen="nav_profile" data-split="">
      <Head pill={pill} waiting={results.some((r) => !r.data && !failed(r))} />
      {/* Every number is on one page (screens/Stats.tsx; before the new navigation, the My stats tab). */}
      {clubs.length > 0 && (
        <Link to={V2 ? "/me/stats" : "/player"} className="row me-stats-row" data-entry="stats">
          <Icon name="podium" size={22} />
          <span className="row-text">
            <strong>{t("nav_stats")}</strong>
            <span className="muted small">{w("stats_sub")}</span>
          </span>
          <Icon name="chevronRight" size={20} />
        </Link>
      )}
      {ids.length > 1 && (
        <Tabs
          base={TABS}
          label={w("me_tabs_label")}
          current={tab}
          tabs={ids.map((id) => ({ id, label: label(id), href: id === "overview" ? base : `${base}?tab=${id}` }))}
          onChoose={(id) => void navigate({ to: base, search: id === "overview" ? {} : { tab: id }, replace: true, resetScroll: false })}
        />
      )}
      <TabPanel base={TABS} id={tab} className="stack tab-panel me-panel">
        {tab === "overview" && (
          <>
            {/* How they play: level, side, style, discipline (build sheet item 1.1; screens/playing). Theirs alone. */}
            <LazyPlayingCard />
            <Memberships clubs={clubs} multi={multi} results={results} />
            {/* One row per club that has Juniors on; nothing otherwise (screens/family). */}
            {clubs.map((club) => (
              <ClubScopeProvider key={`family:${club.slug}`} club={club}>
                <FamilyEntry />
              </ClubScopeProvider>
            ))}
            <ClubPages clubs={clubs} configs={configs} multi={multi} market={Boolean(market)} />
          </>
        )}
        {tab === "posts" && <Suspense fallback={waitingTab}><MyPosts /></Suspense>}
        {/* Everything the person sells, each opening its listing, with the way to manage them (screens/market/MineList.tsx). */}
        {tab === "listings" && <Suspense fallback={waitingTab}><MineList /></Suspense>}
      </TabPanel>
      {!V2 && tab === "overview" && <SettingsSections />}
    </section>
  );
}

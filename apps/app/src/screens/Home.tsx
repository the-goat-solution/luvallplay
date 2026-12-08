// Home (the first tab): "What's next?" (docs/design/home-makeover.md). A
// greeting; one status card (the next play day, and what needs doing: a
// payment, a membership ending, the way in); then "Your club", under the
// club's mark and name: the club feed first (with Social), the Play calendar
// (a month strip or the next play days) and a strip of the club's shop (the
// full shop is /shop); the messages are
// the shortcut under the status card, and the icon in the top bar;
// then "Across Luvallplay", for what isn't one club's, only when there is
// something in it. Who the person is (picture, memberships, photos,
// settings) is My profile, their picture in the top bar.
//
// One club: that club's Home. Several: every club together (me/Home.tsx).
import { useClubs, useCurrentClub, useLang, useMode, useSession, useT, useWindowClass } from "../hooks.tsx";
import { Icon } from "../components/Icon.tsx";
import { isNative } from "../lib/native/platform.ts";
import { AreaColumns, HomeArea } from "../components/HomeArea.tsx";
import { ClubShortcuts } from "../components/ClubShortcuts.tsx";
import { navV2Enabled } from "../lib/nav-flag.ts";
import { nextUp } from "../lib/format.ts";
import { homeLimits, needsAttention } from "../lib/home.ts";
import { useMe } from "./me/data.ts";
import { JoinLine } from "./me/JoinLine.tsx";
import { MembershipAlert } from "./me/MembershipAlert.tsx";
import { NextUp } from "./me/NextUp.tsx";
import { LazyCalendarCard as CalendarCard } from "./me/LazyCalendarCard.tsx";
import { calendarRows } from "./me/calendar-data.ts";
import { AllClubsHome } from "./me/Home.tsx";
import { WelcomeNotice } from "./me/Welcome.tsx";
import { ShopStrip } from "./shop/ShopStrip.tsx";
import { LazyFeedPreview } from "./social/LazyFeedPreview.tsx";
import { LazyMarketPreview } from "./market/LazyMarketPreview.tsx";
import { LoadError } from "../components/LoadError.tsx";
import { PageSkeleton } from "../components/LazySkeleton.tsx";
import { useSkeleton } from "../lib/skeleton-timing.ts";
import { Greeting } from "../components/Greeting.tsx";
import { QuickLinks, type Shortcut } from "../components/QuickLinks.tsx";

export default function HomeScreen() {
  const clubs = useClubs().data?.clubs ?? null;
  if (clubs && clubs.length === 0) return <NoClub />;
  if (clubs && clubs.length > 1) return <AllClubsHome clubs={clubs} />;
  return <ClubHome />;
}

/** Signed in, but in no club yet (signed up without an invite): what this is, and the way to a club. */
function NoClub() {
  const session = useSession();
  const t = useT();
  const lang = useLang();
  return (
    <section className="screen stack" data-screen="nav_home" data-state="empty">
      <Greeting firstName={session.data?.player.firstName ?? ""} />
      <div className="card stack empty-state">
        <span className="empty-icon"><Icon name="rackets" size={28} /></span>
        <h2 className="title">{t("noclub_title")}</h2>
        <p className="muted">{t("noclub_body")}</p>
        {/* The store app: "Find a club" on the website isn't open yet, so no button leads there (a reviewer's fresh
            account lands here). The text above says what to do (the club's invite link); Support is the way to ask. */}
        <div>
          {isNative() ? (
            <a className="button" href={`https://luvallplay.com/${lang}/support`} target="_blank" rel="noopener noreferrer">{t("about_support")}</a>
          ) : (
            <a className="button button-primary" href={`https://luvallplay.com/${lang}/find-a-club`} target="_blank" rel="noopener noreferrer">
              {t("noclub_find")}
              <Icon name="external" size={18} />
            </a>
          )}
        </div>
      </div>
    </section>
  );
}

function ClubHome() {
  const me = useMe();
  const session = useSession();
  const { current, config } = useCurrentClub();
  const compact = useWindowClass() === "compact";
  const limits = homeLimits(compact ? "compact" : "expanded");
  const mode = useMode();
  const t = useT(config);
  // First load only (lib/skeleton-timing.ts): Home's skeleton after a moment, and kept long enough not to flash.
  const phase = useSkeleton(!me.data);
  if (me.isError && !me.data) {
    return (
      <section className="screen stack" data-screen="nav_home" data-state="error">
        <Greeting firstName={session.data?.player.firstName ?? ""} />
        <LoadError onRetry={() => void me.refetch()} />
      </section>
    );
  }
  if (!me.data || phase === 1) return <PageSkeleton />;
  const data = me.data;
  const next = nextUp(data.calendar);
  const clubs = current ? [{ club: current, config }] : [];
  // The club feed has no shortcut: its card leads the club's area.
  const shortcuts: Shortcut[] = [
    { to: "/inbox", icon: "message", label: t("msg_title"), count: data.inbox.unread },
    // Only with the club's memberships on: the screen has nothing to show otherwise.
    ...(config?.modules.includes("memberships") ? [{ to: "/membership", icon: "card", label: t("mem_title") } as Shortcut] : []),
    ...(config?.modules.includes("shop") ? [{ to: "/shop", icon: "bag", label: t("shop_title") } as Shortcut] : []),
    // Availability polls (module polls): only where the club has them on.
    ...(config?.modules.includes("polls") ? [{ to: "/polls", icon: "calendar", label: t("polls_short") } as Shortcut] : []),
  ];
  return (
    <section className="screen stack" data-screen="nav_home" data-state="ready" data-split="" data-still={phase > 1 || undefined}>
      <div className="home-lead">
        <Greeting firstName={session.data?.player.firstName ?? data.player.firstName} />
        {data.welcome && <WelcomeNotice firstName={data.player.firstName} />}
        <NextUp day={next} config={config} membership={data.membership} stats={data.stats}>
          {needsAttention(data.membership) && <MembershipAlert m={data.membership} inline />}
          {!data.membership && data.join && <JoinLine join={data.join} />}
        </NextUp>
        <QuickLinks items={shortcuts} club={current?.slug ?? null} />
        {navV2Enabled() && <ClubShortcuts clubs={clubs} />}
      </div>
      <HomeArea kind="club" clubs={clubs}>
        <AreaColumns
          compact={compact}
          days={<CalendarCard rows={current ? calendarRows([{ club: current, config, me: data }], false, mode) : []} />}
          feed={<LazyFeedPreview limit={navV2Enabled() ? 5 : limits.feed} clubs={current ? [current.slug] : undefined} />}
          shop={<ShopStrip clubs={clubs} />}
        />
      </HomeArea>
      {/* "Across Luvallplay": From players (the Marketplace), after the club area and its shop; it brings
          its own area, so without the Marketplace there is none (screens/market/LazyMarketPreview.tsx). */}
      <LazyMarketPreview />
    </section>
  );
}

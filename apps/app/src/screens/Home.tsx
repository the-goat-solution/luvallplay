// Home (the first tab): "What's next?", kept short (docs/design/app-restructure; the look is
// docs/design/home-makeover.md). A greeting; one compact status block (the next play day, what needs doing: a
// payment, a membership ending, the way in; and the Play calendar, which opens inside the same block); then what
// is going on: Community highlights (the posts people answered most) and Marketplace highlights (only when
// something is listed). The messages are the icon in the top bar. Membership, the club shop and polls are a
// club's pages: they are reached from Me ("Club pages") and from the club's own page, not from here.
//
// One club: that club's Home. Several: every club together (me/Home.tsx).
import { useClubs, useCurrentClub, useLang, useMode, useSession, useT } from "../hooks.tsx";
import { Icon } from "../components/Icon.tsx";
import { isNative } from "../lib/native/platform.ts";
import { nextUp } from "../lib/format.ts";
import { needsAttention } from "../lib/home.ts";
import { useMe } from "./me/data.ts";
import { JoinLine } from "./me/JoinLine.tsx";
import { MembershipAlert } from "./me/MembershipAlert.tsx";
import { NextUp } from "./me/NextUp.tsx";
import { LazyCalendarCard as CalendarCard } from "./me/LazyCalendarCard.tsx";
import { calendarRows } from "./me/calendar-data.ts";
import { AllClubsHome } from "./me/Home.tsx";
import { WelcomeNotice } from "./me/Welcome.tsx";
import { LazyFeedPreview } from "./social/LazyFeedPreview.tsx";
import { LazyMarketPreview } from "./market/LazyMarketPreview.tsx";
import { LoadError } from "../components/LoadError.tsx";
import { PageSkeleton } from "../components/LazySkeleton.tsx";
import { useSkeleton } from "../lib/skeleton-timing.ts";
import { Greeting } from "../components/Greeting.tsx";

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
  const mode = useMode();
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
  const rows = current ? calendarRows([{ club: current, config, me: data }], false, mode) : [];
  return (
    <section className="screen stack" data-screen="nav_home" data-state="ready" data-split="" data-still={phase > 1 || undefined}>
      <div className="home-lead">
        <Greeting firstName={session.data?.player.firstName ?? data.player.firstName} />
        {data.welcome && <WelcomeNotice firstName={data.player.firstName} />}
        <NextUp day={next} config={config} membership={data.membership} calendar={<CalendarCard rows={rows} embedded />} days={rows.length}>
          {needsAttention(data.membership) && <MembershipAlert m={data.membership} inline />}
          {!data.membership && data.join && <JoinLine join={data.join} />}
        </NextUp>
      </div>
      {/* What is going on: each brings itself, and is not there at all without its module (or, for the Marketplace,
          with nothing listed). */}
      <div className="home-area"><div className="home-highlights">
        <LazyFeedPreview clubs={current ? [current.slug] : undefined} />
        <LazyMarketPreview />
        </div>
      </div>
    </section>
  );
}

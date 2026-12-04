// A club's page in Community (the new navigation, /community/clubs/<slug>), as a group is on Facebook: the club's cover
// and name, the way to the club's own page, writing to this club, its open polls (each a row to the poll's page) and its
// posts, newest first. In the club's look, on this page only. Not one of your clubs: the club's page, which says how to
// join. Reached by tapping a club on a post.
import { useRef, useState } from "react";
import { Link, Navigate, useParams } from "@tanstack/react-router";
import { ClubBadge } from "../../components/ClubTag.tsx";
import { CourtArt } from "../../components/CourtArt.tsx";
import { Icon } from "../../components/Icon.tsx";
import { LoadError } from "../../components/LoadError.tsx";
import { Bones, PageSkeleton } from "../../components/Skeleton.tsx";
import { ClubScopeProvider, useClubConfig, useClubs, useLang, useMode, type Club, type ClubConfig } from "../../hooks.tsx";
import { useClubLook } from "../../components/club-look.ts";
import { clubSportName, coverAltOf, coverOf } from "../club/club-page.ts";
import { useClubPageT } from "../club/words.ts";
import { clubSportIcon } from "../../lib/sport.ts";
import { usePlace } from "../me/parts.tsx";
import { PollRow } from "../polls/List.tsx";
import { usePolls, usePollsApi } from "../polls/data.ts";
import { useFeed } from "./data.ts";
import { useSocialDialogs } from "./Dialogs.tsx";
import { PostList } from "./Feed.tsx";
import { SocialGate } from "./Gate.tsx";
import type { SocialMe } from "./logic.ts";
import { LazyRecapCard } from "./LazyRecapCard.tsx";
import { ShareBlock } from "./ShareBlock.tsx";
import { useSafetyT, useSocialT } from "./words.ts";
import "../../styles/club.css";

export default function ClubGroupScreen() {
  const { club = "" } = useParams({ strict: false }) as { club?: string };
  return (
    <SocialGate need="joined" skeleton={<PageSkeleton />}>
      {(me) => <ClubGroup key={club} slug={club} me={me} />}
    </SocialGate>
  );
}

function ClubGroup({ slug, me }: { slug: string; me: SocialMe }) {
  const clubs = useClubs().data?.clubs ?? null;
  const club = clubs?.find((c) => c.slug === slug) ?? null;
  const query = useClubConfig(club?.slug ?? null, club?.apiBase);
  const config = query.data ?? null;
  // Community only lists the clubs where this person has it.
  if (clubs && (!club || !me.clubs.some((c) => c.slug === slug))) return <Navigate to="/c/$club" params={{ club: slug }} replace />;
  // By "has failed", not by "failing now": see screens/club/ClubSpace.tsx.
  if (!club || !config) return club && query.errorUpdateCount > 0 ? <LoadError onRetry={() => void query.refetch()} /> : <Bones spec="C201 C201" />;
  return (
    <ClubScopeProvider club={club}>
      <Group club={club} config={config} me={me} />
    </ClubScopeProvider>
  );
}

function Group({ club, config, me }: { club: Club; config: ClubConfig; me: SocialMe }) {
  const { t } = useSocialT();
  const s = useSafetyT();
  const sport = clubSportName(config.club.sports, useLang());
  const mode = useMode();
  const look = useClubLook(config);
  const feed = useFeed({ clubs: [club.slug], scope: "club" });
  const { dialogs, element } = useSocialDialogs();
  const write = useRef<HTMLTextAreaElement>(null);
  const [writing, setWriting] = useState(false);
  const cover = coverOf(config);
  // The weekly recap is asked for by the club's number, from the clubs this person has Community in.
  const recapClub = me.clubs.find((c) => c.slug === club.slug);
  const sportIcon = clubSportIcon(config.club.sports);
  return (
    <section ref={look} className="screen stack social club-group" data-screen="club_group" data-look-scope="" data-state={feed.data ? "ready" : feed.isError ? "error" : "loading"}>
      {element}
      <header className="club-head">
        <div className="club-cover">
          {cover ? <img className="club-cover-image" src={cover} alt={coverAltOf(config)} width={1500} height={500} loading="lazy" decoding="async" /> : <CourtArt />}
          <div className="club-cover-scrim" />
          <div className="club-id">
            <ClubBadge club={club} config={config} size="head" sport={false} />
            <div className="club-id-text">
              <h1 className="club-title" tabIndex={-1}>{club.name}</h1>
              {sport && (
                <p className="club-sport">
                  {sportIcon && <Icon name={sportIcon} size={16} />}
                  {sport}
                </p>
              )}
            </div>
          </div>
        </div>
        <Link to="/c/$club" params={{ club: club.slug }} className="button club-group-open">
          <Icon name="crest" size={18} />
          {t("group_club_page")}
        </Link>
        {/* The cover is set by the club's admins: anyone who sees it can report it to Luvallplay's moderators (C7). */}
        {cover && (
          <button type="button" className="button button-quiet button-small" onClick={() => dialogs.report({ type: "club_cover", id: club.slug, title: s("cover_report_title"), author: null })}>
            {s("cover_report")}
          </button>
        )}
      </header>
      <ShareBlock me={me} inputRef={write} open={writing} onOpen={setWriting} club={club.slug} />
      <Polls club={club.slug} />
      {recapClub && <LazyRecapCard clubId={recapClub.id} slug={club.slug} />}
      {!feed.data ? (
        feed.isError ? <LoadError onRetry={() => void feed.refetch()} /> : <Bones spec="C201 C201" />
      ) : (
        <PostList
          data={feed.data}
          me={me}
          more={feed}
          dialogs={dialogs}
          inClub
          empty={
            <div className="card stack empty-state">
              <span className="empty-icon"><Icon name="rackets" size={28} /></span>
              <h2>{t("feed_empty")}</h2>
              <p className="muted">{t("feed_empty_club_hint")}</p>
              <div>
                <button type="button" className="button button-primary" onClick={() => (setWriting(true), write.current?.focus())}>{t("feed_empty_button")}</button>
              </div>
            </div>
          }
        />
      )}
    </section>
  );
}

/** The club's open polls (module polls), and a club admin's "New poll". Nothing at all without either. */
function Polls({ club }: { club: string }) {
  const { on } = usePollsApi();
  const { t } = usePlace();
  const polls = usePolls();
  const w = useClubPageT();
  if (!on) return null;
  if (polls.isError && !polls.data) return <LoadError compact onRetry={() => void polls.refetch()} />;
  const open = polls.data?.polls.filter((p) => p.open) ?? [];
  const canManage = !!polls.data?.canManage;
  if (open.length === 0 && !canManage) return null;
  return (
    <section className="card stack" aria-labelledby="group-polls">
      <div className="card-head">
        <h2 id="group-polls">{t("polls_title")}</h2>
        <Link to="/c/$club/polls" params={{ club }} className="button button-quiet button-small">
          {w("clubs_see_more")}
          <Icon name="chevronRight" size={18} />
        </Link>
      </div>
      {open.length > 0 && (
        <ul className="rows">
          {open.map((p) => <PollRow key={p.id} poll={p} club={club} />)}
        </ul>
      )}
      {canManage && (
        <div>
          <Link to="/c/$club/polls/new" params={{ club }} className="button button-small">{t("polls_new")}</Link>
        </div>
      )}
    </section>
  );
}

// The Clubs tab (the new navigation, lib/nav-flag.ts): a search field on top, and under it the clubs as highlights,
// each with "See more" to its page (/c/<club>): yours (in each club's look, with its next play day), then ones to
// discover (GET /api/v1/app/clubs/directory: only clubs that chose to be listed, never a member list), in their own
// looks too (they come with the list). A club you aren't in opens with how to join. The field searches the clubs you're in; every listed club is searched
// on the page the top bar's search opens (/clubs/find, FindClubs.tsx), which typing here offers too.
import { useId, useState, type ReactNode } from "react";
import { useInfiniteQuery, useQueries } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { api, apiForClub } from "../../app.ts";
import { withClubApis } from "../../lib/club-apis.ts";
import { useClubConfigs, useClubs, useLang, useUiLang, useT, useWho, type Club, type ClubConfig } from "../../hooks.tsx";
import { useClubLook, type LookSource } from "../../components/club-look.ts";
import { ClubBadge } from "../../components/ClubTag.tsx";
import { CourtArt } from "../../components/CourtArt.tsx";
import { Icon } from "../../components/Icon.tsx";
import { LoadError } from "../../components/LoadError.tsx";
import { Bones } from "../../components/Skeleton.tsx";
import { dayLabel, localeOf } from "../../lib/format.ts";
import { matchesClub } from "../../lib/club-search.ts";
import { initials } from "../../lib/home.ts";
import { meKey, type Me } from "../me/data.ts";
import { clubSportName, coverOf } from "./club-page.ts";
import { useClubPageT } from "./words.ts";
import { useEveryClub } from "./directory.ts";
import { useWordsInAddress } from "./words-in-address.ts";
import "../../styles/club.css";

const PAGE = 20;

type Listed = { slug: string; name: string; logoUrl: string | null; sports: readonly string[]; city?: string | null; memberCount?: number | null; theme?: ClubConfig["theme"] };

/** One club's highlight: its picture (or the court lines), mark, name, a line about it, and "See more" (the whole card opens it). */
function Highlight({ slug, name, cover, mark, line, config }: { slug: string; name: string; cover: string | null; mark: ReactNode; line: string; config?: LookSource }) {
  const w = useClubPageT();
  // Each club's card wears its club's look.
  const look = useClubLook(config);
  const nameId = useId();
  return (
    <li ref={look} className="card club-card">
      <div className="club-card-cover">
        {cover ? <img className="club-cover-image" src={cover} alt="" loading="lazy" /> : <CourtArt />}
      </div>
      <div className="club-card-body">
        <span className="club-card-mark">{mark}</span>
        <h3 id={nameId}>{name}</h3>
        {line && <p className="muted small">{line}</p>}
        <Link to="/c/$club" params={{ club: slug }} className="button button-small club-card-more" aria-describedby={nameId}>
          {w("clubs_see_more")}
          <Icon name="chevronRight" size={18} />
        </Link>
      </div>
    </li>
  );
}

function MyHighlight({ club, config, me }: { club: Club; config: ClubConfig | null; me: Me | undefined }) {
  const w = useClubPageT();
  const lang = useLang();
  const dateLang = useUiLang();
  const next = me?.calendar.find((d) => !d.paused)?.date ?? null;
  const sport = config ? clubSportName(config.club.sports, lang) : null;
  const when = me ? (next ? w("club_next_day", { date: dayLabel(next, localeOf(dateLang, config?.club.country ?? "")) }) : w("club_no_next")) : null;
  return <Highlight slug={club.slug} name={club.name} cover={coverOf(config)} config={config ?? club} mark={<ClubBadge club={club} config={config} sport={false} />} line={[sport, when].filter(Boolean).join(" · ")} />;
}

function ListedHighlight({ club }: { club: Listed }) {
  const w = useClubPageT();
  const lang = useLang();
  const logo = club.logoUrl ?? club.theme?.logoUrl;
  const line = [clubSportName(club.sports, lang), club.city, club.memberCount ? w("clubs_find_members", { n: String(club.memberCount) }) : null].filter(Boolean).join(" · ");
  const mark = (
    <span className="club-card-logo" aria-hidden="true">
      {logo ? <img src={logo} alt="" width={48} height={48} loading="lazy" /> : initials(club.name)}
    </span>
  );
  return <Highlight slug={club.slug} name={club.name} cover={coverOf(club.theme ? { theme: club.theme, club } : null)} mark={mark} line={line} config={club} />;
}

export default function ClubsScreen() {
  const who = useWho();
  const t = useT();
  const w = useClubPageT();
  const id = useId();
  const clubsData = useClubs().data;
  const clubs = clubsData?.clubs ?? [];
  const configs = useClubConfigs(clubs);
  const homes = useQueries({
    queries: clubs.map((c) => ({
      queryKey: meKey(c.slug, who),
      queryFn: ({ signal }: { signal: AbortSignal }) => apiForClub(c.apiBase).me.home({ club: c.slug }, { signal }),
      enabled: !!who,
      staleTime: 30_000,
    })),
  });
  const { q, setQ, typed } = useWordsInAddress("/clubs");
  // Cities come from the listings: all of them are read once something is typed.
  const every = useEveryClub(typed !== "" && clubs.length > 0);
  const directory = useInfiniteQuery({
    queryKey: ["club-directory", who, "discover"],
    enabled: !!who,
    initialPageParam: undefined as string | undefined,
    queryFn: async ({ pageParam, signal }) => withClubApis(await api.clubs.directory({ limit: PAGE, cursor: pageParam }, { signal })),
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    staleTime: 60_000,
  });
  const listed: Listed[] = directory.data?.pages.flatMap((p) => p.clubs) ?? [];
  const mine = new Set(clubs.map((c) => c.slug));
  // The ones that aren't already yours, above.
  const others = listed.filter((c) => !mine.has(c.slug));
  const state = typed ? "ready" : directory.isError && !directory.data ? "error" : directory.isPending ? "loading" : "ready";
  // Yours that match: by name or sport, and by city where the listing says one.
  const matching = clubs
    .map((club, i) => ({ club, i }))
    .filter(({ club, i }) => matchesClub({ name: club.name, sports: configs[i]?.club.sports ?? [], city: [...every.clubs, ...listed].find((c) => c.slug === club.slug)?.city ?? null }, typed));
  const yours = (club: Club, i: number) => <MyHighlight key={club.slug} club={club} config={configs[i]} me={homes[i]?.data as Me | undefined} />;
  return (
    <section className="screen stack clubs-screen" data-screen="nav_clubs" data-state={state}>
      <h1 className="page-title">{t("nav_clubs")}</h1>
      <form role="search" className="find-field" onSubmit={(e) => e.preventDefault()}>
        <label htmlFor={id} className="visually-hidden">{w("clubs_mine_field")}</label>
        <Icon name="search" size={20} />
        <input id={id} type="search" enterKeyHint="search" autoComplete="off" maxLength={80} placeholder={w("clubs_mine_field")} value={q} onChange={(e) => setQ(e.target.value)} />
      </form>
      {typed ? (
        <>
          {matching.length > 0 ? (
            <ul className="club-cards" aria-label={t("your_clubs")}>{matching.map(({ club, i }) => yours(club, i))}</ul>
          ) : every.reading || (clubs.length > 0 && !every.loaded && !every.failed) ? (
            <Bones spec="C201" />
          ) : (
            <p className="muted" role="status">{w("clubs_mine_none")}</p>
          )}
          <div>
            <Link to="/clubs/find" search={{ q: typed } as never} className="button">
              <Icon name="search" size={18} />
              {w("clubs_search_all", { q: typed })}
            </Link>
          </div>
        </>
      ) : (
        <>
          {clubs.length > 0 && (
            <section className="stack" aria-labelledby="your-clubs">
              <h2 className="section-title" id="your-clubs">{t("your_clubs")}</h2>
              <ul className="club-cards">{clubs.map(yours)}</ul>
            </section>
          )}
          {clubsData && clubs.length === 0 && (
            <div className="card stack empty-state">
              <span className="empty-icon"><Icon name="crest" size={28} /></span>
              <h2 className="title">{t("noclub_title")}</h2>
              <p className="muted">{t("noclub_body")}</p>
            </div>
          )}
          {state === "error" && <LoadError onRetry={() => void directory.refetch()} />}
          {state === "loading" && <Bones spec="C201" />}
          {state === "ready" && others.length > 0 && (
            <section className="stack" aria-labelledby="discover-clubs">
              <h2 className="section-title" id="discover-clubs">{w("clubs_discover")}</h2>
              <ul className="club-cards">{others.map((c) => <ListedHighlight key={c.slug} club={c} />)}</ul>
            </section>
          )}
          {state === "ready" && directory.hasNextPage && (
            <div>
              <button type="button" className="button" disabled={directory.isFetchingNextPage} onClick={() => void directory.fetchNextPage()}>{w("clubs_find_more")}</button>
            </div>
          )}
        </>
      )}
    </section>
  );
}

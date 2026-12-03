// The Clubs tab (the new navigation, lib/nav-flag.ts): a search field on top, and under it the clubs as highlights,
// each with "See more" to its page (/c/<club>): yours (in each club's look, with its next play day), then the ones to
// discover. Typing searches the club directory (GET /api/v1/app/clubs/directory?q=&limit=&cursor= -> { clubs: [{ slug,
// name, logoUrl, sports, city, memberCount }], nextCursor }): only clubs that chose to be listed, never a member list.
// A club you aren't in opens with its look and how to join. The top bar's search is this screen with the field focused
// (/clubs/find, screens/club/FindClubs.tsx).
import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { useInfiniteQuery, useQueries } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { api, apiForClub } from "../../app.ts";
import { useClubConfigs, useClubs, useLang, useMode, useT, useWho, type Club, type ClubConfig } from "../../hooks.tsx";
import { ClubBadge } from "../../components/ClubTag.tsx";
import { CourtArt } from "../../components/CourtArt.tsx";
import { Icon } from "../../components/Icon.tsx";
import { dayLabel, localeOf } from "../../lib/format.ts";
import { initials } from "../../lib/home.ts";
import { applyTheme } from "../../lib/theme.ts";
import { meKey, type Me } from "../me/data.ts";
import { clubSportName, coverOf } from "./club-page.ts";
import { useClubPageT } from "./words.ts";
import "../../styles/club.css";

const PAGE = 20;

/** The query text, settled: a request per keystroke would hammer the directory. */
function useSettled(value: string, ms: number): string {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setSettled(value), ms);
    return () => clearTimeout(id);
  }, [value, ms]);
  return settled;
}

type Listed = { slug: string; name: string; logoUrl: string | null; sports: readonly string[]; city?: string | null; memberCount?: number | null };

/** One club's highlight: its picture (or the court lines), mark, name, a line about it, and "See more" (the whole card opens it). */
function Highlight({ slug, name, cover, mark, line, config }: { slug: string; name: string; cover: string | null; mark: ReactNode; line: string; config?: ClubConfig | null }) {
  const w = useClubPageT();
  const mode = useMode();
  const ref = useRef<HTMLLIElement>(null);
  // Your own clubs wear their look; the others Luvallplay's.
  useLayoutEffect(() => {
    if (ref.current && config) applyTheme(ref.current, config.theme, mode);
  }, [config, mode]);
  const nameId = useId();
  return (
    <li ref={ref} className="card club-card" data-look-scope={config ? "" : undefined}>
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
  const next = me?.calendar.find((d) => !d.paused)?.date ?? null;
  const sport = config ? clubSportName(config.club.sports, lang) : null;
  const when = me ? (next ? w("club_next_day", { date: dayLabel(next, localeOf(lang, config?.club.country ?? "")) }) : w("club_no_next")) : null;
  return <Highlight slug={club.slug} name={club.name} cover={coverOf(config)} config={config} mark={<ClubBadge club={club} config={config} sport={false} />} line={[sport, when].filter(Boolean).join(" · ")} />;
}

function ListedHighlight({ club }: { club: Listed }) {
  const w = useClubPageT();
  const lang = useLang();
  const line = [clubSportName(club.sports, lang), club.city, club.memberCount ? w("clubs_find_members", { n: String(club.memberCount) }) : null].filter(Boolean).join(" · ");
  const mark = (
    <span className="club-card-logo" aria-hidden="true">
      {club.logoUrl ? <img src={club.logoUrl} alt="" width={48} height={48} loading="lazy" /> : initials(club.name)}
    </span>
  );
  return <Highlight slug={club.slug} name={club.name} cover={null} mark={mark} line={line} />;
}

export default function ClubsScreen({ focus = false }: { focus?: boolean }) {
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
  const [q, setQ] = useState("");
  const settled = useSettled(q.trim(), 250);
  const searching = settled !== "";
  const directory = useInfiniteQuery({
    queryKey: ["club-directory", who, settled],
    enabled: !!who,
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam, signal }) => api.clubs.directory({ q: settled || undefined, limit: PAGE, cursor: pageParam }, { signal }),
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    staleTime: 60_000,
  });
  const listed: Listed[] = directory.data?.pages.flatMap((p) => p.clubs) ?? [];
  const mine = new Set(clubs.map((c) => c.slug));
  // Nothing typed: the ones that aren't already yours, above.
  const others = searching ? listed : listed.filter((c) => !mine.has(c.slug));
  const state = directory.isError ? "error" : directory.isPending ? "loading" : searching && others.length === 0 ? "empty" : "ready";
  const found = (c: Listed) => {
    const i = clubs.findIndex((m) => m.slug === c.slug);
    return i >= 0 ? <MyHighlight key={c.slug} club={clubs[i]} config={configs[i]} me={homes[i]?.data as Me | undefined} /> : <ListedHighlight key={c.slug} club={c} />;
  };
  return (
    <section className="screen stack clubs-screen" data-screen={focus ? "clubs_find" : "nav_clubs"} data-state={state}>
      <h1 className="page-title">{t(focus ? "clubs_find" : "nav_clubs")}</h1>
      <form role="search" className="find-field" onSubmit={(e) => e.preventDefault()}>
        <label htmlFor={id} className="visually-hidden">{w("clubs_find_field")}</label>
        <Icon name="search" size={20} />
        {/* Opened from the top bar's search to type at once. */}
        {/* eslint-disable-next-line jsx-a11y/no-autofocus */}
        <input id={id} type="search" enterKeyHint="search" autoComplete="off" autoFocus={focus} maxLength={80} placeholder={w("clubs_find_field")} value={q} onChange={(e) => setQ(e.target.value)} />
      </form>
      {!searching && clubs.length > 0 && (
        <section className="stack" aria-labelledby="your-clubs">
          <h2 className="section-title" id="your-clubs">{t("your_clubs")}</h2>
          <ul className="club-cards">
            {clubs.map((c, i) => <MyHighlight key={c.slug} club={c} config={configs[i]} me={homes[i]?.data as Me | undefined} />)}
          </ul>
        </section>
      )}
      {!searching && clubsData && clubs.length === 0 && (
        <div className="card stack empty-state">
          <span className="empty-icon"><Icon name="crest" size={28} /></span>
          <h2 className="title">{t("noclub_title")}</h2>
          <p className="muted">{t("noclub_body")}</p>
        </div>
      )}
      {state === "error" && (
        <div className="card stack" role="alert">
          <p className="muted">{w("clubs_find_error")}</p>
          <div>
            <button type="button" className="button" onClick={() => void directory.refetch()}>{w("clubs_find_retry")}</button>
          </div>
        </div>
      )}
      {state === "loading" && <div className="card skeleton" aria-busy="true" style={{ minHeight: "7rem" }} />}
      {state === "empty" && (
        <div className="card stack empty-state" role="status">
          <span className="empty-icon"><Icon name="search" size={28} /></span>
          <h2 className="title">{w("clubs_find_none_title")}</h2>
          <p className="muted">{w("clubs_find_none_body")}</p>
        </div>
      )}
      {state === "ready" && others.length > 0 && (
        <section className="stack" aria-label={searching ? t("clubs_find") : undefined} aria-labelledby={searching ? undefined : "discover-clubs"}>
          {!searching && <h2 className="section-title" id="discover-clubs">{w("clubs_discover")}</h2>}
          <ul className="club-cards">{others.map(found)}</ul>
        </section>
      )}
      {state === "ready" && directory.hasNextPage && (
        <div>
          <button type="button" className="button" disabled={directory.isFetchingNextPage} onClick={() => void directory.fetchNextPage()}>{w("clubs_find_more")}</button>
        </div>
      )}
    </section>
  );
}

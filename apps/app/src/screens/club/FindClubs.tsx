// Find a club (the new navigation): the top bar's search opens it, its field focused. It asks the club directory
// (GET /api/v1/app/clubs/directory?q=&limit=&cursor= -> { clubs: [{ slug, name, logoUrl, sports, city, memberCount }],
// nextCursor }): only clubs that chose to be listed, never a member list. A result opens the club's page (/c/$club),
// where a non-member sees the club's look and how to join.
import { useEffect, useId, useState } from "react";
import { useInfiniteQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { api } from "../../app.ts";
import { useT, useWho } from "../../hooks.tsx";
import { Icon } from "../../components/Icon.tsx";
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

export default function FindClubsScreen() {
  const t = useT();
  const w = useClubPageT();
  const who = useWho();
  const id = useId();
  const [q, setQ] = useState("");
  const settled = useSettled(q.trim(), 250);
  const directory = useInfiniteQuery({
    queryKey: ["club-directory", who, settled],
    enabled: !!who,
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam, signal }) => api.clubs.directory({ q: settled || undefined, limit: PAGE, cursor: pageParam }, { signal }),
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    staleTime: 60_000,
  });
  const clubs = directory.data?.pages.flatMap((p) => p.clubs) ?? [];
  const state = directory.isError ? "error" : directory.isPending ? "loading" : clubs.length === 0 ? "empty" : "ready";
  return (
    <section className="screen stack" data-screen="clubs_find" data-state={state}>
      <h1 className="page-title">{t("clubs_find")}</h1>
      <p className="muted small">{w("clubs_find_sub")}</p>
      <form role="search" className="find-field" onSubmit={(e) => e.preventDefault()}>
        <label htmlFor={id}>{w("clubs_find_field")}</label>
        {/* Opened from the top bar's search to type at once. */}
        {/* eslint-disable-next-line jsx-a11y/no-autofocus */}
        <input id={id} type="search" enterKeyHint="search" autoComplete="off" autoFocus maxLength={80} value={q} onChange={(e) => setQ(e.target.value)} />
      </form>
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
          <h2 className="title">{w(settled ? "clubs_find_none_title" : "clubs_find_start_title")}</h2>
          <p className="muted">{w(settled ? "clubs_find_none_body" : "clubs_find_start_body")}</p>
        </div>
      )}
      {state === "ready" && (
        <ul className="list" aria-label={t("clubs_find")}>
          {clubs.map((c) => (
            <li className="row" key={c.slug}>
              <Link to="/c/$club" params={{ club: c.slug }} className="club-row">
                {c.logoUrl ? <img className="club-logo" src={c.logoUrl} alt="" width={40} height={40} loading="lazy" /> : <span className="club-logo club-logo-blank" aria-hidden="true" />}
                <span className="row-text">
                  <strong>{c.name}</strong>
                  <span className="muted small">{[c.city, c.sports.join(", "), c.memberCount ? w("clubs_find_members", { n: String(c.memberCount) }) : null].filter(Boolean).join(" · ")}</span>
                </span>
                <Icon name="chevronRight" size={20} />
              </Link>
            </li>
          ))}
        </ul>
      )}
      {state === "ready" && directory.hasNextPage && (
        <div>
          <button type="button" className="button" disabled={directory.isFetchingNextPage} onClick={() => void directory.fetchNextPage()}>{w("clubs_find_more")}</button>
        </div>
      )}
    </section>
  );
}

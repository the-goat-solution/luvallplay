// Find a club (the new navigation; the top bar's search): every listed club, not only the person's own (the Clubs tab
// searches those: Clubs.tsx). Before anything is typed, clubs suggested for them, then all of them; typing offers ways
// to finish the word and narrows to what matches. Closest first once they let the app know where they are (where.ts),
// else by name; as a list or on a map (ClubMap.tsx). The words and the view are in the address (?q=, ?view=map), so
// Back from a club comes back to the same search. Only clubs that chose to be listed, never a member list.
import { lazy, Suspense, useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { api } from "../../app.ts";
import { useClubConfigs, useClubs, useLang, useT, useWho, type ClubConfig } from "../../hooks.tsx";
import { useClubLook } from "../../components/club-look.ts";
import { useListedClubConfigs } from "../../components/club-look-listed.ts";
import { ClubBadge } from "../../components/ClubTag.tsx";
import { Icon } from "../../components/Icon.tsx";
import { LoadError } from "../../components/LoadError.tsx";
import { Bones } from "../../components/Skeleton.tsx";
import { completions, kmTo, matchesClub, nearestFirst, positionOf, suggestClubs, type FoundClub, type Reason } from "../../lib/club-search.ts";
import { initials } from "../../lib/home.ts";
import { MAP_ON } from "../../lib/map-flag.ts";
import { usePlaying } from "../playing/data.ts";
import { clubSportName } from "./club-page.ts";
import { DIRECTORY_PAGE, useEveryClub } from "./directory.ts";
import { useWhere } from "./where.ts";
import { useClubPageT } from "./words.ts";
import { useWordsInAddress } from "./words-in-address.ts";
import "../../styles/club.css";

const SHOWN = 20;
/** The most clubs that aren't theirs whose look is read at once (their public config, one request each). */
const LOOKS = 30;

/** Where the person had got to, for coming back from a club: the rows opened up, the pin picked, and that they left by one. */
const left = { words: "", shown: SHOWN, selected: null as string | null, byRow: false };

function MapFailed() {
  const w = useClubPageT();
  return <p className="notice" role="alert">{w("find_map_error")}</p>;
}
// Not in a build without the map: the import goes too, and the map library with it.
const ClubMap = MAP_ON ? lazy(() => import("./ClubMap.tsx").catch(() => ({ default: MapFailed }))) : null;

type Search = { q?: string; view?: "map" };

/** A row in its club's look. */
function ClubRow({ config, children }: { config: ClubConfig | null | undefined; children: ReactNode }) {
  return <li ref={useClubLook(config)}>{children}</li>;
}

export default function FindClubs() {
  const who = useWho();
  const t = useT();
  const w = useClubPageT();
  const lang = useLang();
  const id = useId();

  const { q, setQ, typed, settled, inAddress, view: inView, write } = useWordsInAddress("/clubs/find");
  const view = MAP_ON ? inView : "list";
  const field = useRef<HTMLInputElement>(null);
  // Back from a club finds the page as it was left.
  const [back] = useState(() => {
    const was = left.words === inAddress ? { shown: left.shown, selected: left.selected, byRow: left.byRow } : { shown: SHOWN, selected: null, byRow: false };
    left.byRow = false;
    return was;
  });

  // ── The clubs ──
  const directory = useEveryClub();
  const asked = useQuery({
    queryKey: ["club-directory", who, "words", settled],
    enabled: !!who && directory.capped && settled !== "",
    queryFn: ({ signal }) => api.clubs.directory({ q: settled, limit: DIRECTORY_PAGE }, { signal }),
    staleTime: 60_000,
  });

  const clubs = useClubs().data?.clubs ?? [];
  const configs = useClubConfigs(clubs);
  const listed = new Map<string, FoundClub>(
    [...directory.clubs, ...(asked.data?.clubs ?? [])].map((c) => [
      c.slug,
      { slug: c.slug, name: c.name, logoUrl: c.logoUrl, sports: c.sports, city: c.city, memberCount: c.memberCount, position: positionOf(c) },
    ]),
  );
  // Their own clubs are found too, listed or not.
  const mine: FoundClub[] = clubs.map((c, i) => listed.get(c.slug) ?? { slug: c.slug, name: c.name, logoUrl: null, sports: configs[i]?.club.sports ?? [], city: null, memberCount: null, position: null });
  const every = [...listed.values(), ...mine.filter((c) => !listed.has(c.slug))];
  const joined = new Set(clubs.map((c) => c.slug));

  const playing = usePlaying().data?.profiles;
  const where = useWhere();
  const plays = useMemo(() => (playing ?? []).map((p) => p.sport), [playing]);

  const results = typed ? nearestFirst(every.filter((c) => matchesClub(c, typed)), where.position, lang) : [];
  const suggested = typed ? [] : suggestClubs(every, { plays, clubs: mine }, where.position, lang);
  // The rest, below the suggested ones: none is listed twice.
  const first = new Set(suggested.map((s) => s.club.slug));
  const all = typed ? [] : nearestFirst(every.filter((c) => !first.has(c.slug)), where.position, lang);
  const offers = typed ? completions(every, typed, lang) : [];
  const [shown, setShown] = useState(back.shown);

  // A read that failed part way is said, with a way to try again, never left as loading or as "none found".
  const cut = directory.cut || (typed !== "" && asked.isError);
  const stillReading = directory.reading || asked.isLoading;
  const none = (typed ? results.length : every.length) === 0;
  const state = directory.failed || (none && cut) ? "error" : !directory.loaded || (none && stillReading) ? "loading" : none ? "empty" : "ready";
  const retry = () => (directory.failed || directory.cut ? directory.retry() : void asked.refetch());

  // ── The map ──
  const onMap = typed ? results : every;
  const placed = onMap.filter((c) => c.position).length;
  const [selected, setSelected] = useState<string | null>(back.selected);
  const picked = onMap.find((c) => c.slug === selected && c.position) ?? null;

  // ── Their looks ── yours are at hand; the others on screen are read as they show.
  const onScreen = view === "map" ? [...(picked ? [picked] : []), ...onMap.filter((c) => c.position)] : typed ? results : [...suggested.map((s) => s.club), ...all.slice(0, shown)];
  const listedLooks = useListedClubConfigs([...new Set(onScreen.filter((c) => !joined.has(c.slug)).map((c) => c.slug))].slice(0, LOOKS));
  const lookOf = (slug: string): ClubConfig | null => {
    const i = clubs.findIndex((m) => m.slug === slug);
    return i >= 0 ? configs[i] : (listedLooks.get(slug) ?? null);
  };

  useEffect(() => {
    Object.assign(left, { words: typed, shown, selected });
  }, [typed, shown, selected]);

  const why = (r: Reason) => {
    if (r.kind === "city") return w("find_reason_city", { city: r.city });
    const sport = clubSportName([r.sport], lang) ?? r.sport;
    return w(r.kind === "play" ? "find_reason_play" : "find_reason_like", { sport });
  };

  const row = (c: FoundClub, reasons?: Reason[]) => {
    const i = clubs.findIndex((m) => m.slug === c.slug);
    const km = kmTo(c, where.position);
    const sports = c.sports.map((s) => clubSportName([s], lang)).filter(Boolean).join(", ");
    const line = [sports, c.city, c.memberCount ? w("clubs_find_members", { n: String(c.memberCount) }) : null].filter(Boolean).join(" · ");
    const config = lookOf(c.slug);
    const logo = c.logoUrl ?? config?.theme.logoUrl;
    const mark: ReactNode =
      i >= 0 ? (
        <ClubBadge club={clubs[i]} config={configs[i]} sport={false} />
      ) : (
        <span className="club-card-logo" aria-hidden="true">
          {logo ? <img src={logo} alt="" width={44} height={44} loading="lazy" /> : initials(c.name)}
        </span>
      );
    return (
      <ClubRow key={c.slug} config={config}>
        <Link to="/c/$club" params={{ club: c.slug }} className="club-row" onClick={() => (left.byRow = true)}>
          <span className="club-row-mark">{mark}</span>
          <span className="row-text">
            <strong>{c.name}</strong>
            {line && <span className="muted small">{line}</span>}
            {reasons && <span className="small club-row-why">{reasons.map(why).join(" · ")}</span>}
            {joined.has(c.slug) && <span><span className="tag">{w("find_yours")}</span></span>}
          </span>
          {km !== null && <span className="muted small club-row-km">{km < 1 ? w("find_under_km") : w("find_km", { n: String(Math.round(km)) })}</span>}
          <Icon name="chevronRight" size={18} />
        </Link>
      </ClubRow>
    );
  };

  return (
    <section className="screen stack clubs-screen" data-screen="clubs_find" data-state={state}>
      <h1 className="page-title">{t("clubs_find")}</h1>
      <form role="search" className="find-field" onSubmit={(e) => e.preventDefault()}>
        <label htmlFor={id} className="visually-hidden">{w("clubs_find_field")}</label>
        <Icon name="search" size={20} />
        {/* Ready to type where there is a keyboard to type on. On a phone the keyboard would cover the suggestions, so
            it waits for a tap; and never when coming back from a club or to a search already made. */}
        {/* eslint-disable-next-line jsx-a11y/no-autofocus */}
        <input id={id} type="search" enterKeyHint="search" autoComplete="off" autoFocus={!inAddress && !back.byRow && view === "list" && window.matchMedia("(pointer: fine)").matches} maxLength={80} placeholder={w("clubs_find_field")} value={q} onChange={(e) => setQ(e.target.value)} ref={field} />
      </form>
      {offers.length > 0 && (
        <div className="chips" role="group" aria-label={w("find_try")}>
          {offers.map((word) => (
            <button key={word} type="button" className="chip-button" onClick={() => {
              setQ(word);
              // The chip goes once it is typed: the field keeps the place.
              field.current?.focus();
            }}>{word}</button>
          ))}
        </div>
      )}
      <div className="find-tools">
        {MAP_ON && (
          <div className="segmented find-view" role="group" aria-label={w("find_view")}>
            {(["list", "map"] as const).map((v) => (
              <button key={v} type="button" aria-pressed={view === v} onClick={() => write(typed, v)}>{w(v === "list" ? "find_list" : "find_map")}</button>
            ))}
          </div>
        )}
        {where.supported && (
          <button type="button" className="chip-button find-where" aria-pressed={where.state === "on"} aria-busy={where.state === "finding"} onClick={where.state === "on" ? where.stop : where.state === "finding" ? undefined : where.find}>
            <Icon name="pin" size={18} />
            {w(where.state === "finding" ? "find_locating" : "find_use_location")}
          </button>
        )}
      </div>
      {where.supported && (
        <p className={where.state === "denied" || where.state === "failed" ? "notice" : "muted small"} role="status">
          {w(where.state === "denied" ? "find_location_denied" : where.state === "failed" ? "find_location_failed" : where.state === "on" ? "find_sorted_near" : "find_location_note")}
        </p>
      )}

      {state === "error" && <LoadError onRetry={retry} />}
      {state === "ready" && cut && <LoadError compact onRetry={retry} />}
      {state === "loading" && <Bones spec="C80 C80 C80" />}
      {state === "empty" && (
        <div className="card stack empty-state" role="status">
          <span className="empty-icon"><Icon name="search" size={28} /></span>
          <h2 className="title">{w("clubs_find_none_title")}</h2>
          <p className="muted">{w(typed ? "clubs_find_none_body" : "find_nothing")}</p>
        </div>
      )}

      {state === "ready" && view === "map" && ClubMap && (
        <>
          {placed === 0 ? (
            <p className="notice" role="status">{w("find_map_none")}</p>
          ) : (
            <>
              <div className="club-map-frame">
                <Suspense fallback={<div className="club-map skeleton" aria-busy="true" />}>
                  <ClubMap clubs={onMap} lookOf={lookOf} selected={selected} onSelect={setSelected} />
                </Suspense>
                {/* Over the foot of the map, where it is seen without scrolling. */}
                <div className="club-map-picked" aria-live="polite">{picked && <ul className="card club-rows">{row(picked)}</ul>}</div>
              </div>
              {placed < onMap.length && <p className="muted small">{w("find_map_missing", { n: String(onMap.length - placed) })}</p>}
            </>
          )}
        </>
      )}

      {state === "ready" && view === "list" && typed && (
        <section aria-label={w("find_results")}>
          <ul className="card club-rows">{results.map((c) => row(c))}</ul>
        </section>
      )}
      {state === "ready" && view === "list" && !typed && (
        <>
          {suggested.length > 0 && (
            <section className="stack" aria-labelledby="clubs-suggested">
              <h2 className="section-title" id="clubs-suggested">{w("find_suggested")}</h2>
              <ul className="card club-rows">{suggested.map((s) => row(s.club, s.reasons))}</ul>
            </section>
          )}
          {all.length > 0 && (
            <section className="stack" aria-labelledby="clubs-all">
              <h2 className="section-title" id="clubs-all">{w(suggested.length > 0 ? "find_other" : "find_all")}</h2>
              <ul className="card club-rows">{all.slice(0, shown).map((c) => row(c))}</ul>
              {all.length > shown && (
                <div>
                  <button type="button" className="button" onClick={() => setShown(shown + SHOWN)}>{w("clubs_find_more")}</button>
                </div>
              )}
            </section>
          )}
        </>
      )}
    </section>
  );
}

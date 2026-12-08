// A player's skill rating (module `ratings`, build sheet item 2.2). Yours
// (/ratings/me): the rating with its reliability, the trend, recent form, how
// you fare with each partner and against each opponent, and every week's
// change with its games. Another member's (/ratings/<id>): their rating and
// reliability only (the server shows their trend, partners and opponents to
// them alone). Format (doubles, singles) is switched here when there is more
// than one. Reads only; without the module, Home. Nothing is announced.
import { useEffect, useMemo, useState } from "react";
import { Link, Navigate, useParams } from "@tanstack/react-router";
import { useCurrentClub, useLang, useUiLang } from "../../hooks.tsx";
import { dayLabel, localeOf } from "../../lib/format.ts";
import { Icon } from "../../components/Icon.tsx";
import { LoadError } from "../../components/LoadError.tsx";
import { Bones } from "../../components/Skeleton.tsx";
import { useSkeleton } from "../../lib/skeleton-timing.ts";
import { useMyHistory, useMyRatings, usePlayerRating, useRatingsApi, useRatingsT, type RatingsT } from "./data.ts";
import { FormChips, OutcomeChip, RatingHero, RatingStats, Records, TrendChart } from "./parts.tsx";
import {
  DISCIPLINE_KEY, addWeeks, changeKey, expectedPct, formOf, gamesNewestFirst, idleKey, offeredDisciplines, openDiscipline, ratingOf, ratingsErrorKey, recordsOf,
  type Discipline, type HistoryWeek, type Rating,
} from "./logic.ts";
import "../../styles/ratings.css";

/** Most pages of older weeks read for the records (20 weeks a page: about two years). */
const MAX_PAGES = 5;
/** Weeks listed before "Show older weeks". */
const WEEKS_SHOWN = 8;

export default function RatingsProfileScreen() {
  const { on, known } = useRatingsApi();
  const { id: raw } = useParams({ strict: false }) as { id?: string };
  if (known && !on) return <Navigate to="/home" replace />;
  if (raw === undefined || raw === "me") return <OwnProfile />;
  const id = /^\d+$/.test(raw) ? Number(raw) : null;
  return <OtherProfile id={id} />;
}

function useDayText(): (day: string) => string {
  const { config } = useCurrentClub();
  const lang = useLang();
  const dateLang = useUiLang();
  const locale = localeOf(dateLang, config?.club.country ?? "");
  return (day) => dayLabel(day, locale, true);
}

function Shell({ state, children, title }: { state: "ready" | "error" | "loading"; children: React.ReactNode; title: string }) {
  const t = useRatingsT();
  return (
    <div className="screen stack" data-screen="ratings-profile" data-state={state}>
      <div>
        <Link to="/ratings" className="button button-quiet button-small">
          <Icon name="chevronLeft" size={18} />
          {t("back_to_board")}
        </Link>
      </div>
      <h1 className="page-title">{title}</h1>
      {children}
    </div>
  );
}

function Failed({ error, t, onRetry }: { error: unknown; t: RatingsT; onRetry: () => void }) {
  const key = ratingsErrorKey(error);
  if (key !== "err_failed") return <p className="notice notice-error" role="alert">{t(key)}</p>;
  return <LoadError onRetry={onRetry} />;
}

function FormatSwitch({ offered, active, onPick, t }: { offered: readonly Discipline[]; active: Discipline; onPick: (d: Discipline) => void; t: RatingsT }) {
  if (offered.length < 2) return null;
  return (
    <div className="ratings-switch">
      <span className="visually-hidden" id="ratings-format">{t("discipline_label")}</span>
      <div className="segmented" role="group" aria-labelledby="ratings-format">
        {offered.map((d) => (
          <button key={d} type="button" aria-pressed={active === d} onClick={() => onPick(d)}>{t(DISCIPLINE_KEY[d])}</button>
        ))}
      </div>
    </div>
  );
}

// ── Yours ────────────────────────────────────────────────────────────────

function OwnProfile() {
  const t = useRatingsT();
  const dayText = useDayText();
  const me = useMyRatings();
  const [picked, setPicked] = useState<Discipline | null>(null);
  const list = me.data?.ratings ?? [];
  const offered = offeredDisciplines(list);
  const active = openDiscipline(offered, picked);
  const mine = ratingOf(list, active);
  const phase = useSkeleton(!me.data && !me.isError);

  return (
    <Shell title={t("your_rating")} state={me.data ? "ready" : me.isError ? "error" : "loading"}>
      {me.isError && !me.data ? (
        <Failed error={me.error} t={t} onRetry={() => void me.refetch()} />
      ) : !me.data || phase === 1 ? (
        <Bones page="player" />
      ) : me.data.sport === null ? (
        <div className="card stack empty-state"><p className="muted">{t("sport_none")}</p></div>
      ) : (
        <>
          <FormatSwitch offered={offered} active={active} onPick={setPicked} t={t} />
          {mine ? (
            <>
              <RatingHero rating={mine} t={t} heading={t(DISCIPLINE_KEY[active])} />
              {mine.thisWeek > 0 && <p className="muted small">{mine.thisWeek === 1 ? t("this_week_one") : t("this_week", { n: mine.thisWeek })}</p>}
              <RatingStats rating={mine} t={t} dayText={dayText} />
              <section className="card stack" aria-labelledby="ratings-trend">
                <h2 id="ratings-trend">{t("trend_title")}</h2>
                <TrendChart trend={mine.trend} t={t} dayText={dayText} />
              </section>
              <OwnHistory discipline={active} t={t} dayText={dayText} />
            </>
          ) : (
            <section className="card stack empty-state" aria-labelledby="ratings-unrated">
              <span className="empty-icon"><Icon name="trophy" size={28} /></span>
              <h2 id="ratings-unrated">{t("unrated_title")}</h2>
              <p className="muted">{t("unrated_body")}</p>
            </section>
          )}
        </>
      )}
    </Shell>
  );
}

/** Recent form, partner and opponent records and the weeks, from your history of one format. All the pages (up to a cap) are read, so the records cover your games, not a first screenful. */
function OwnHistory({ discipline, t, dayText }: { discipline: Discipline; t: RatingsT; dayText: (day: string) => string }) {
  const history = useMyHistory(discipline);
  const { data, hasNextPage, isFetchingNextPage, fetchNextPage, isError, error, refetch } = history;
  const pages = data?.pages.length ?? 0;
  useEffect(() => {
    if (hasNextPage && !isFetchingNextPage && pages < MAX_PAGES) void fetchNextPage();
  }, [hasNextPage, isFetchingNextPage, pages, fetchNextPage]);
  const [shown, setShown] = useState(WEEKS_SHOWN);

  const { pending, weeks, games } = useMemo(() => {
    const first = data?.pages[0];
    const pending: HistoryWeek[] = first?.pending ?? [];
    const weeks = (data?.pages ?? []).reduce<HistoryWeek[]>((all, p) => addWeeks(all, p.weeks), []);
    return { pending, weeks, games: gamesNewestFirst(pending, weeks) };
  }, [data]);

  if (isError && !data) return <Failed error={error} t={t} onRetry={() => void refetch()} />;
  if (!data) return <p className="muted" role="status">{t("loading")}</p>;
  const loadingMore = hasNextPage && pages < MAX_PAGES;
  const form = formOf(games);
  const all = [...pending, ...weeks];
  return (
    <>
      <section className="card stack" aria-labelledby="ratings-form" aria-busy={loadingMore}>
        <h2 id="ratings-form">{t("form_title")}</h2>
        <FormChips form={form} t={t} />
      </section>
      <section className="card stack" aria-labelledby="ratings-partners" aria-busy={loadingMore}>
        <h2 id="ratings-partners">{t("partners_title")}</h2>
        <Records rows={recordsOf(games, "partners")} t={t} />
      </section>
      <section className="card stack" aria-labelledby="ratings-opponents" aria-busy={loadingMore}>
        <h2 id="ratings-opponents">{t("opponents_title")}</h2>
        <Records rows={recordsOf(games, "opponents")} t={t} />
      </section>
      <section className="stack" aria-labelledby="ratings-weeks" aria-busy={loadingMore}>
        <h2 id="ratings-weeks">{t("history_title")}</h2>
        {all.length === 0 ? (
          <p className="muted">{t("history_empty")}</p>
        ) : (
          <div className="weeks">
            {all.slice(0, shown).map((w, i) => <Week key={`${w.periodStart}-${i < pending.length ? "open" : "done"}`} w={w} open={i < pending.length} t={t} dayText={dayText} />)}
          </div>
        )}
        {all.length > shown && <button type="button" className="button" onClick={() => setShown((n) => n + WEEKS_SHOWN)}>{t("load_older")}</button>}
        {loadingMore && <p className="muted small" role="status">{t("loading_older")}</p>}
      </section>
    </>
  );
}

/** One week: the rating before and after with the change; its games underneath, this week's open ones already unfolded. */
function Week({ w, open, t, dayText }: { w: HistoryWeek; open: boolean; t: RatingsT; dayText: (day: string) => string }) {
  const c = changeKey(w.change);
  const idle = idleKey(w.idleWeeks);
  const names = (people: HistoryWeek["games"][number]["partners"]) => people.map((p) => p.name ?? t("former_player")).join(", ");
  return (
    <details className="week" open={open || undefined}>
      <summary>
        <span className="week-title">
          <strong>{open ? t("history_pending") : t("week_of", { date: dayText(w.periodStart) })}</strong>
          <span className="muted small">{[t("from_to", { before: w.before, after: w.after }), idle ? t(idle.key, { n: idle.n }) : null].filter(Boolean).join(" · ")}</span>
        </span>
        <span className={`week-change${w.change >= 0.05 ? " change-up" : w.change <= -0.05 ? " change-down" : ""}`}>{t(c.key, { n: c.n })}</span>
      </summary>
      <ul className="week-games">
        {w.games.map((g, i) => (
          <li key={i}>
            <OutcomeChip result={g.result} t={t} />
            <span className="row-text">
              <strong>{dayText(g.date)}</strong>
              <span className="muted small">
                {[g.partners.length > 0 ? t("with_partner", { names: names(g.partners) }) : t("alone"), g.opponents.length > 0 ? t("against", { names: names(g.opponents) }) : null].filter(Boolean).join(" · ")}
              </span>
              <span className="muted small">{t("expected", { pct: expectedPct(g.expected) })}</span>
            </span>
          </li>
        ))}
      </ul>
    </details>
  );
}

// ── Someone else's ───────────────────────────────────────────────────────

function OtherProfile({ id }: { id: number | null }) {
  const t = useRatingsT();
  const dayText = useDayText();
  const player = usePlayerRating(id);
  const [picked, setPicked] = useState<Discipline | null>(null);
  const list = player.data?.ratings ?? [];
  const offered = offeredDisciplines(list);
  const active = openDiscipline(offered, picked);
  const r: Rating | null = ratingOf(list, active);
  const phase = useSkeleton(id !== null && !player.data && !player.isError);
  const title = player.data ? t("profile_of", { name: player.data.name }) : t("title");

  return (
    <Shell title={title} state={player.data ? "ready" : player.isError || id === null ? "error" : "loading"}>
      {id === null ? (
        <p className="notice notice-error" role="alert">{t("err_not_found")}</p>
      ) : player.isError && !player.data ? (
        <Failed error={player.error} t={t} onRetry={() => void player.refetch()} />
      ) : !player.data || phase === 1 ? (
        <Bones page="player" />
      ) : (
        <>
          <FormatSwitch offered={offered} active={active} onPick={setPicked} t={t} />
          {r ? (
            <>
              <RatingHero rating={r} t={t} heading={t(DISCIPLINE_KEY[active])} />
              <RatingStats rating={r} t={t} dayText={dayText} />
            </>
          ) : (
            <section className="card stack empty-state" aria-labelledby="ratings-unrated">
              <span className="empty-icon"><Icon name="trophy" size={28} /></span>
              <h2 id="ratings-unrated">{t("unrated_title")}</h2>
            </section>
          )}
          <p className="muted small">{t("others_note")}</p>
        </>
      )}
    </Shell>
  );
}

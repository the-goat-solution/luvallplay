// Availability polls (module `polls`, build sheet item 1.3): the club's polls,
// open ones first, each a row to its own page. A club admin also has "New
// poll". Reached from Home's shortcut; without the module, Home.
import { lazy, Suspense } from "react";
import { Link, Navigate } from "@tanstack/react-router";
import { Bones } from "../../components/Skeleton.tsx";
import { LoadError } from "../../components/LoadError.tsx";
import { useSkeleton } from "../../lib/skeleton-timing.ts";
import { instantDay, instantDayTime } from "../../lib/format.ts";
import { usePlace } from "../me/parts.tsx";
import { usePolls, usePollsApi, type PollSummary } from "./data.ts";

// Open matches (item 1.6): the games that need players, opened from here with the polls.
const OpenMatchesCard = lazy(() => import("../open-matches/ClubCard.tsx"));

export default function PollsScreen() {
  const { on, known } = usePollsApi();
  const { t } = usePlace();
  const polls = usePolls();
  const phase = useSkeleton(!polls.data && !polls.isError);
  if (known && !on) return <Navigate to="/home" replace />;
  const data = polls.data;
  const open = data?.polls.filter((p) => p.open) ?? [];
  const closed = data?.polls.filter((p) => !p.open) ?? [];
  return (
    <div className="screen stack" data-screen="polls" data-state={data ? "ready" : polls.isError ? "error" : "loading"}>
      <h1 className="page-title">{t("polls_title")}</h1>
      <p className="muted small">{t("polls_sub")}</p>
      <Suspense fallback={null}>
        <OpenMatchesCard />
      </Suspense>
      {data?.canManage && (
        <div className="actions">
          <Link to="/polls/new" className="button button-primary">{t("polls_new")}</Link>
        </div>
      )}
      {polls.isError && !data ? (
        <LoadError onRetry={() => void polls.refetch()} />
      ) : !data || phase === 1 ? (
        <Bones page="polls" />
      ) : data.polls.length === 0 ? (
        <div className="card stack empty-state">
          <h2>{t("polls_empty_title")}</h2>
          <p className="muted">{t(data.canManage ? "polls_empty_admin" : "polls_empty_member")}</p>
        </div>
      ) : (
        <>
          {open.length > 0 && <Section title={t("polls_section_open")} polls={open} />}
          {closed.length > 0 && <Section title={t("polls_section_closed")} polls={closed} />}
        </>
      )}
    </div>
  );
}

function Section({ title, polls }: { title: string; polls: PollSummary[] }) {
  return (
    <section className="card stack" aria-label={title}>
      <h2>{title}</h2>
      <ul className="rows">
        {polls.map((p) => <PollRow key={p.id} poll={p} />)}
      </ul>
    </section>
  );
}

/** One poll, a row to its page. `club`: to its page inside that club (the new navigation). */
export function PollRow({ poll, club }: { poll: PollSummary; club?: string }) {
  const { t, locale, timezone } = usePlace();
  const from = instantDay(poll.firstStartsAt, locale, timezone);
  const to = instantDay(poll.lastStartsAt, locale, timezone);
  const people = poll.responders === 0 ? t("polls_responders_none") : poll.responders === 1 ? t("polls_responders_one") : t("polls_responders", { n: poll.responders });
  const link = club ? ({ to: "/c/$club/polls/$id", params: { club, id: String(poll.id) } } as const) : ({ to: "/polls/$id", params: { id: String(poll.id) } } as const);
  return (
    <li className="row">
      <Link {...link} className="row-text">
        <strong>{poll.title}</strong>
        <span className="muted small">{from === to ? from : t("polls_times_range", { from, to })}</span>
        <span className="muted small">
          {people}
          {poll.open && poll.closesAt ? ` · ${t("polls_closes", { date: instantDayTime(poll.closesAt, locale, timezone) })}` : ""}
        </span>
      </Link>
      {poll.open ? (
        <span className={poll.answered ? "tag" : "pill pill-active"}>{t(poll.answered ? "polls_answered" : "polls_waiting")}</span>
      ) : (
        <span className="tag tag-quiet">{t("polls_closed")}</span>
      )}
    </li>
  );
}

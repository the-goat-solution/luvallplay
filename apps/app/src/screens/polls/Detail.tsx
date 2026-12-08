// One availability poll: each time with yes, maybe or no (saved on tap,
// changeable until the poll closes), the counts and the names the server lets
// this person see, and "Who can come" in the overlap order. A club admin can
// close it early. Once closed, the lineup and waiting list (Lineup.tsx, item
// 1.4). Without the module, Home.
import { lazy, Suspense, useState } from "react";
import { Link, Navigate, useParams } from "@tanstack/react-router";
import { Bones } from "../../components/Skeleton.tsx";
import { Dialog } from "../../components/Dialog.tsx";
import { LoadError } from "../../components/LoadError.tsx";
import { useSkeleton } from "../../lib/skeleton-timing.ts";
import { instantDayTime, timeRange, instantDay } from "../../lib/format.ts";
import type { T } from "../../lib/messages.ts";
import { usePlace } from "../me/parts.tsx";
import { ANSWERS, ANSWER_KEY, errorKey, usePoll, usePollActions, usePollsApi, type Answer, type Poll, type PollOption } from "./data.ts";

const NAMES_SHOWN = 8;

// The lineup (item 1.4): only on a closed poll, and its own chunk, loaded when one is shown.
const LineupSection = lazy(() => import("./Lineup.tsx"));

export default function PollScreen() {
  const { id: raw } = useParams({ strict: false }) as { id?: string };
  const id = raw && /^\d{1,9}$/.test(raw) ? Number(raw) : null;
  const { on, known } = usePollsApi();
  const { t } = usePlace();
  const poll = usePoll(id);
  const phase = useSkeleton(!poll.data && !poll.isError && id !== null);
  if (known && !on) return <Navigate to="/home" replace />;
  const missing = id === null || (poll.isError && (poll.error as { status?: number } | null)?.status === 404);
  const p = poll.data?.poll;
  return (
    <div className="screen stack" data-screen="poll" data-state={p ? "ready" : missing || poll.isError ? "error" : "loading"}>
      {missing ? (
        <div className="card stack empty-state">
          <p>{t("polls_missing")}</p>
          <Link to="/polls" className="button button-small">{t("polls_back")}</Link>
        </div>
      ) : poll.isError && !p ? (
        <LoadError onRetry={() => void poll.refetch()} />
      ) : !p || phase === 1 ? (
        <Bones page="poll" />
      ) : (
        <PollBody poll={p} canManage={poll.data!.canManage} />
      )}
    </div>
  );
}

function PollBody({ poll, canManage }: { poll: Poll; canManage: boolean }) {
  const { t, locale, timezone } = usePlace();
  const { vote, close } = usePollActions(poll.id);
  const [closing, setClosing] = useState(false);
  const [pending, setPending] = useState<number | null>(null);
  const byId = new Map(poll.options.map((o) => [o.id, o]));
  const ranked = poll.ranking.map((id) => byId.get(id)).filter((o): o is PollOption => !!o);
  const answer = (optionId: number, a: Answer) => {
    setPending(optionId);
    vote.mutate({ optionId, answer: a }, { onSettled: () => setPending(null) });
  };
  return (
    <>
      <header className="stack">
        <h1 className="page-title">{poll.title}</h1>
        <p className="muted small">
          {poll.open
            ? poll.closesAt
              ? t("polls_closes", { date: instantDayTime(poll.closesAt, locale, timezone) })
              : t("polls_open")
            : t("polls_closed")}
        </p>
      </header>
      {!poll.open && <p className="notice">{t("polls_is_closed")}</p>}
      {vote.isError && <p className="notice notice-error" role="alert">{t(errorKey(vote.error))}</p>}
      {close.isError && <p className="notice notice-error" role="alert">{t(errorKey(close.error))}</p>}

      {poll.open && (
        <section className="card stack" aria-labelledby="poll-yours">
          <h2 id="poll-yours">{t("polls_your_answers")}</h2>
          <p className="muted small">{t("polls_your_answers_hint")}</p>
          <ul className="rows">
            {poll.options.map((o) => {
              const when = whenLabel(o, locale, timezone);
              const started = Date.parse(o.startsAt) <= Date.now();
              return (
                <li key={o.id} className="row">
                  <span className="row-text">
                    <strong>{when}</strong>
                    <span className="muted small">{started ? t("polls_started") : spots(o, t)}</span>
                  </span>
                  <div className="segmented" role="group" aria-label={t("polls_answer_label", { time: when })} aria-busy={pending === o.id}>
                    {ANSWERS.map((a) => (
                      <button key={a} type="button" aria-pressed={o.myAnswer === a} disabled={started || pending === o.id} onClick={() => o.myAnswer !== a && answer(o.id, a)}>
                        {t(ANSWER_KEY[a])}
                      </button>
                    ))}
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      <section className="card stack" aria-labelledby="poll-summary">
        <h2 id="poll-summary">{t("polls_summary")}</h2>
        <p className="muted small">
          {t("polls_summary_sub")} {poll.responders === 0 ? t("polls_responders_none") : poll.responders === 1 ? t("polls_responders_one") : t("polls_responders", { n: poll.responders })}
        </p>
        <ol className="rows">
          {ranked.map((o) => (
            <li key={o.id} className="row">
              <span className="row-text">
                <strong>{whenLabel(o, locale, timezone)}</strong>
                <span className="muted small">
                  {t("polls_counts", { yes: o.yes, maybe: o.maybe, no: o.no })}
                  {o.capacity !== null ? ` · ${spots(o, t)}` : ""}
                  {!poll.open && o.myAnswer ? ` · ${t("polls_your_answers")}: ${t(ANSWER_KEY[o.myAnswer])}` : ""}
                </span>
                {ANSWERS.map((a) => {
                  const names = o.voters[a];
                  if (names.length === 0) return null;
                  const key = a === "yes" ? "polls_names_yes" : a === "maybe" ? "polls_names_maybe" : "polls_names_no";
                  return <span key={a} className="small">{t(key, { names: nameList(names.map((n) => n.name), locale, t) })}</span>;
                })}
              </span>
              {o.best && <span className="pill pill-active">{t("polls_best")}</span>}
            </li>
          ))}
        </ol>
      </section>

      {!poll.open && (
        <Suspense fallback={null}>
          <LineupSection poll={poll} canManage={canManage} />
        </Suspense>
      )}

      {canManage && poll.open && (
        <div className="actions">
          <button type="button" className="button" disabled={close.isPending} onClick={() => setClosing(true)}>{t("polls_close")}</button>
        </div>
      )}
      {closing && (
        <Dialog label={t("polls_close_title")} onClose={() => setClosing(false)}>
          <h2>{t("polls_close_title")}</h2>
          <p>{t("polls_close_text")}</p>
          <div className="actions">
            <button type="button" className="button button-primary" disabled={close.isPending} onClick={() => close.mutate(undefined, { onSettled: () => setClosing(false) })}>
              {t("polls_close")}
            </button>
            <button type="button" className="button" onClick={() => setClosing(false)}>{t("cancel")}</button>
          </div>
        </Dialog>
      )}
    </>
  );
}

/** "Fri 12 Dec, 7:00 pm – 9:00 pm" in the club's time zone. */
function whenLabel(o: PollOption, locale: string, timeZone: string): string {
  return `${instantDay(o.startsAt, locale, timeZone)}, ${timeRange(o.startsAt, o.endsAt, locale, timeZone)}`;
}

function spots(o: PollOption, t: T): string {
  if (o.capacity === null || o.spotsLeft === null) return "";
  if (o.spotsLeft > 1) return t("polls_spots_left", { n: o.spotsLeft });
  if (o.spotsLeft === 1) return t("polls_spots_left_one");
  if (o.spotsLeft === 0) return t("polls_spots_full");
  return t("polls_spots_over", { n: -o.spotsLeft });
}

/** "Ana, Bao and Chi", or the first few and "3 more" (the list format adds the "and"). */
function nameList(names: string[], locale: string, t: T): string {
  const shown = names.slice(0, NAMES_SHOWN);
  const rest = names.length - shown.length;
  const list = rest > 0 ? [...shown, rest === 1 ? t("polls_names_more_one") : t("polls_names_more", { n: rest })] : shown;
  try {
    return new Intl.ListFormat(locale, { type: "conjunction" }).format(list);
  } catch {
    return list.join(", ");
  }
}

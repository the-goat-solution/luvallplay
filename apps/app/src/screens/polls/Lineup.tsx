// A closed poll's lineup (build sheet item 1.4), a section of the poll's page,
// loaded on its own (React.lazy in Detail.tsx) so neither the first screen nor
// an open poll carries it. A club admin builds the courts from the answers
// for one time (yes first, then maybe; first come, first served), builds it
// again while it is a draft, publishes it, and takes people off; whoever
// waits moves up in order. A member sees the published lineup and their own
// place, gives it up, or joins late at the back of the waiting list. The
// order and who moves up are the server's; this only shows what comes back.
import { useState, type FormEvent } from "react";
import { Dialog } from "../../components/Dialog.tsx";
import { LoadError } from "../../components/LoadError.tsx";
import { instantDay, instantDayTime, timeRange } from "../../lib/format.ts";
import { usePlace } from "../me/parts.tsx";
import type { Poll } from "./data.ts";
import {
  DEFAULT_PER_COURT,
  defaultCourts,
  lineupErrorKey,
  useLineupActions,
  useLineupT,
  usePollLineup,
  type LineupPerson,
  type LineupT,
  type PollLineup,
} from "./lineup-data.ts";

export default function LineupSection({ poll, canManage }: { poll: Poll; canManage: boolean }) {
  const t = useLineupT();
  const data = usePollLineup(poll.id);
  const l = data.data?.lineup ?? null;
  return (
    <section className="card stack" aria-labelledby="poll-lineup" aria-busy={data.isPending} data-section="lineup">
      <h2 id="poll-lineup">{t("title")}</h2>
      <p className="muted small">{t("sub")}</p>
      {data.isPending ? (
        <p className="muted">{t("loading")}</p>
      ) : data.isError && !data.data ? (
        <LoadError onRetry={() => void data.refetch()} />
      ) : l ? (
        <LineupBody poll={poll} lineup={l} canManage={canManage} t={t} />
      ) : canManage ? (
        <BuildForm poll={poll} t={t} />
      ) : (
        <p className="muted">{t("not_yet")}</p>
      )}
    </section>
  );
}

function BuildForm({ poll, t, current }: { poll: Poll; t: LineupT; current?: PollLineup }) {
  const { locale, timezone, t: pt } = usePlace();
  const { build } = useLineupActions(poll.id);
  const first = current?.optionId ?? poll.ranking[0] ?? poll.options[0]?.id;
  const [optionId, setOptionId] = useState<number>(first);
  const capacityOf = (id: number) => poll.options.find((o) => o.id === id)?.capacity ?? null;
  const [perCourt, setPerCourt] = useState(String(current?.perCourt ?? DEFAULT_PER_COURT));
  const [courts, setCourts] = useState(String(current?.courts ?? defaultCourts(capacityOf(first), DEFAULT_PER_COURT)));
  const places = Number(courts) * Number(perCourt);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    build.mutate({ optionId, courts: Number(courts), perCourt: Number(perCourt) });
  };
  return (
    <form className="stack" onSubmit={submit} noValidate>
      <p className="muted small">{current ? t("build_again_hint") : t("build_intro")}</p>
      <label className="field">
        {t("build_time")}
        <select value={optionId} onChange={(e) => setOptionId(Number(e.target.value))}>
          {poll.options.map((o) => (
            <option key={o.id} value={o.id}>
              {`${instantDay(o.startsAt, locale, timezone)}, ${timeRange(o.startsAt, o.endsAt, locale, timezone)} · ${pt("polls_counts", { yes: o.yes, maybe: o.maybe, no: o.no })}`}
            </option>
          ))}
        </select>
      </label>
      <label className="field">
        {t("build_courts")}
        <input type="number" inputMode="numeric" min={1} max={20} step={1} value={courts} required onChange={(e) => setCourts(e.target.value)} />
      </label>
      <label className="field">
        {t("build_per_court")}
        <input type="number" inputMode="numeric" min={1} max={8} step={1} value={perCourt} required onChange={(e) => setPerCourt(e.target.value)} />
      </label>
      {Number.isInteger(places) && places > 0 && <p className="muted small" aria-live="polite">{t("build_places", { n: places })}</p>}
      {build.isError && <p className="notice notice-error" role="alert">{t(lineupErrorKey(build.error))}</p>}
      <div className="actions">
        <button type="submit" className={current ? "button" : "button button-primary"} disabled={build.isPending}>
          {build.isPending ? t("building") : current ? t("build_again") : t("build_submit")}
        </button>
      </div>
    </form>
  );
}

/** A person's name as this viewer may see it. */
const nameOf = (p: LineupPerson, t: LineupT) => (p.me ? t("you") : p.name ?? t("someone"));

function LineupBody({ poll, lineup, canManage, t }: { poll: Poll; lineup: PollLineup; canManage: boolean; t: LineupT }) {
  const place = usePlace();
  const { locale, timezone } = place;
  const { publish, withdraw, join } = useLineupActions(poll.id);
  const [publishing, setPublishing] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [takingOff, setTakingOff] = useState<LineupPerson | null>(null);
  const [rebuild, setRebuild] = useState(false);
  const [movedUp, setMovedUp] = useState<string | null>(null);
  const editable = !lineup.started;
  const takeOff = canManage && editable;
  const promotedName = (id: number | null, next: PollLineup) => {
    const p = id === null ? null : next.courtList.flatMap((c) => c.players).find((x) => x.id === id);
    return p ? nameOf(p, t) : null;
  };
  const failure = [publish, withdraw, join].find((m) => m.isError);

  const row = (p: LineupPerson, lead: string | null) => (
    <li key={p.id} className="row">
      <span className="row-text">
        <strong>{lead ? `${lead} ${nameOf(p, t)}` : nameOf(p, t)}</strong>
        {(p.source !== "yes" || p.promotedAt) && (
          <span className="muted small">
            {[p.source === "maybe" ? t("tag_maybe") : null, p.source === "late" ? t("tag_late") : null, p.promotedAt && p.status === "playing" ? t("tag_moved_up") : null]
              .filter(Boolean)
              .join(" · ")}
          </span>
        )}
      </span>
      {takeOff && p.status !== "withdrawn" && (
        <button type="button" className="button button-small button-quiet button-danger" aria-label={t("take_off_label", { name: nameOf(p, t) })} onClick={() => setTakingOff(p)}>
          {t("take_off")}
        </button>
      )}
    </li>
  );

  return (
    <>
      <p>
        <strong>{`${instantDay(lineup.startsAt, locale, timezone)}, ${timeRange(lineup.startsAt, lineup.endsAt, locale, timezone)}`}</strong>
      </p>
      {lineup.published ? (
        lineup.publishedAt && <p className="muted small">{t("published_on", { date: instantDayTime(lineup.publishedAt, locale, timezone) })}</p>
      ) : (
        <p className="notice">{t("draft")}</p>
      )}
      {lineup.started && <p className="notice">{t("started")}</p>}
      {!canManage || lineup.mine ? <Mine lineup={lineup} t={t} /> : null}
      {movedUp && <p className="notice" role="status">{movedUp}</p>}
      {failure && <p className="notice notice-error" role="alert">{t(lineupErrorKey(failure.error))}</p>}

      {(lineup.canJoin || lineup.canLeave) && (
        <div className="actions">
          {lineup.canJoin && (
            <button type="button" className="button button-primary" disabled={join.isPending} onClick={() => join.mutate()}>
              {lineup.openSpots > 0 ? t("join") : t("join_waiting")}
            </button>
          )}
          {lineup.canLeave && (
            <button type="button" className="button" disabled={withdraw.isPending} onClick={() => setLeaving(true)}>
              {t("leave")}
            </button>
          )}
        </div>
      )}

      {lineup.courtList.map((c) => (
        <div key={c.court} className="stack" role="group" aria-labelledby={`lineup-court-${c.court}`}>
          <h3 id={`lineup-court-${c.court}`}>{t("court_n", { n: c.court })}</h3>
          {c.players.length === 0 ? <p className="muted small">{t("court_empty")}</p> : <ul className="rows">{c.players.map((p) => row(p, null))}</ul>}
        </div>
      ))}
      {lineup.openSpots > 0 && <p className="muted small">{lineup.openSpots === 1 ? t("open_one") : t("open_n", { n: lineup.openSpots })}</p>}

      <div className="stack" role="group" aria-labelledby="lineup-waiting">
        <h3 id="lineup-waiting">{t("waiting_title")}</h3>
        {lineup.waiting.length === 0 ? (
          <p className="muted small">{t("waiting_empty")}</p>
        ) : (
          <>
            <p className="muted small">{t("waiting_sub")}</p>
            <ol className="rows">{lineup.waiting.map((p) => row(p, `${p.waitPosition}.`))}</ol>
          </>
        )}
      </div>

      {canManage && lineup.withdrawn.length > 0 && (
        <div className="stack" role="group" aria-labelledby="lineup-withdrawn">
          <h3 id="lineup-withdrawn">{t("withdrawn_title")}</h3>
          <ul className="rows">{lineup.withdrawn.map((p) => row(p, null))}</ul>
        </div>
      )}

      {canManage && !lineup.published && (
        <>
          <div className="actions">
            <button type="button" className="button button-primary" disabled={publish.isPending} onClick={() => setPublishing(true)}>{t("publish")}</button>
            {!rebuild && <button type="button" className="button" onClick={() => setRebuild(true)}>{t("build_again")}</button>}
          </div>
          {rebuild && <BuildForm poll={poll} t={t} current={lineup} />}
        </>
      )}

      {publishing && (
        <Dialog label={t("publish_title")} onClose={() => setPublishing(false)}>
          <h2>{t("publish_title")}</h2>
          <p>{t("publish_text")}</p>
          <div className="actions">
            <button type="button" className="button button-primary" disabled={publish.isPending} onClick={() => publish.mutate(undefined, { onSettled: () => setPublishing(false) })}>
              {t("publish")}
            </button>
            <button type="button" className="button" onClick={() => setPublishing(false)}>{place.t("cancel")}</button>
          </div>
        </Dialog>
      )}
      {leaving && (
        <Dialog label={t("leave_title")} onClose={() => setLeaving(false)}>
          <h2>{t("leave_title")}</h2>
          <p>{t("leave_text")}</p>
          <div className="actions">
            <button
              type="button"
              className="button button-danger"
              disabled={withdraw.isPending}
              onClick={() => withdraw.mutate(lineup.courtList.flatMap((c) => c.players).concat(lineup.waiting).find((p) => p.me)!.id, { onSettled: () => setLeaving(false) })}
            >
              {t("leave")}
            </button>
            <button type="button" className="button" onClick={() => setLeaving(false)}>{place.t("cancel")}</button>
          </div>
        </Dialog>
      )}
      {takingOff && (
        <Dialog label={t("take_off_title", { name: nameOf(takingOff, t) })} onClose={() => setTakingOff(null)}>
          <h2>{t("take_off_title", { name: nameOf(takingOff, t) })}</h2>
          <p>{t("take_off_text")}</p>
          <div className="actions">
            <button
              type="button"
              className="button button-danger"
              disabled={withdraw.isPending}
              onClick={() =>
                withdraw.mutate(takingOff.id, {
                  onSuccess: (data) => {
                    const name = data.lineup ? promotedName(data.promoted, data.lineup) : null;
                    setMovedUp(name ? t("moved_up_done", { name }) : null);
                  },
                  onSettled: () => setTakingOff(null),
                })
              }
            >
              {t("take_off")}
            </button>
            <button type="button" className="button" onClick={() => setTakingOff(null)}>{place.t("cancel")}</button>
          </div>
        </Dialog>
      )}
    </>
  );
}

/** The person's own place, in words. */
function Mine({ lineup, t }: { lineup: PollLineup; t: LineupT }) {
  const m = lineup.mine;
  const text = !m
    ? t("mine_none")
    : m.status === "playing"
      ? t("mine_playing", { n: m.court ?? 0 })
      : m.status === "waiting"
        ? t("mine_waiting", { n: m.waitPosition ?? 0 })
        : t("mine_withdrawn");
  return (
    <p className="notice" role="status">
      <strong>{text}</strong>
    </p>
  );
}

// One open match (module `polls`, build sheet item 1.6): when and where, who is
// in, how many slots are free, and ONE prominent Join button. This is where a
// notification opens: opening the page never joins; the person's own tap on
// "Join this match" does, and the page then says plainly that they are in (a
// full game, a cancelled one or one that has begun says so instead). A joiner
// can leave, the poster can cancel (each asks first). Whether a slot is free is
// the server's: if someone took the last one a moment earlier, the tap answers
// "full" and nothing changes.
import { lazy, Suspense, useState } from "react";
import { Link, Navigate, useParams } from "@tanstack/react-router";
import { Bones } from "../../components/Skeleton.tsx";
import { Dialog } from "../../components/Dialog.tsx";
import { LoadError } from "../../components/LoadError.tsx";
import { useSkeleton } from "../../lib/skeleton-timing.ts";
import { usePollsApi } from "../polls/data.ts";
import { useSafety } from "../safety/Safety.tsx";
import { useCurrentClub, useT } from "../../hooks.tsx";
import { useOpenMatch, useOpenMatchActions, useOpenT, type OpenMatch, type OpenT } from "./data.ts";
import { StateTag, hintsOf, peopleNames, useWhen } from "./parts.tsx";
import { openMatchErrorKey, reportGameHref } from "./logic.ts";
import "../../styles/open-matches.css";

// The score entry and result card: its own chunk, fetched only when a started game's page opens.
const ResultCard = lazy(() => import("./ResultCard.tsx"));

export default function OpenMatchScreen() {
  const { id: raw } = useParams({ strict: false }) as { id?: string };
  const id = raw && /^\d{1,9}$/.test(raw) ? Number(raw) : null;
  const { on, known } = usePollsApi();
  const t = useOpenT();
  const match = useOpenMatch(id);
  // Up here: what a block did is still said after the game it hid has gone from the page.
  const safety = useSafety();
  const phase = useSkeleton(!match.data && !match.isError && id !== null);
  if (known && !on) return <Navigate to="/home" replace />;
  const status = (match.error as { status?: number } | null)?.status;
  const missing = id === null || (match.isError && (status === 404 || status === 403));
  const m = match.data?.match;
  return (
    <div className="screen stack" data-screen="open-match" data-state={m ? "ready" : missing || match.isError ? "error" : "loading"}>
      {missing ? (
        <div className="card stack empty-state">
          <p>{t("missing")}</p>
          <Link to="/open-matches" className="button button-small">{t("back_to_list")}</Link>
        </div>
      ) : match.isError && !m ? (
        <LoadError onRetry={() => void match.refetch()} />
      ) : !m || phase === 1 ? (
        <Bones page="poll" />
      ) : (
        <MatchBody m={m} t={t} onBlock={(playerId, name) => safety.ask({ kind: "block", playerId, name })} />
      )}
      {safety.element}
    </div>
  );
}

function MatchBody({ m, t, onBlock }: { m: OpenMatch; t: OpenT; onBlock: (playerId: number, name: string) => void }) {
  const when = useWhen();
  const { slug, config } = useCurrentClub();
  const club = useT(config);
  const { join, leave, cancel } = useOpenMatchActions(m.id);
  const [asking, setAsking] = useState<"leave" | "cancel" | null>(null);
  const hints = hintsOf(m, t);
  const names = peopleNames(m, t);
  const failure = join.error ?? leave.error ?? cancel.error;
  const banner = m.state === "full" ? "banner_full" : m.state === "started" ? "banner_started" : m.state === "cancelled" ? "banner_cancelled" : null;
  const free = Array.from({ length: m.state === "cancelled" ? 0 : m.freeSlots }, (_, i) => i);
  return (
    <>
      <header className="stack">
        <h1 className="page-title">{t("detail_title")}</h1>
        <p className="open-match-when">{when(m.startsAt)}</p>
        {hints.length > 0 && <p className="muted">{hints.join(" · ")}</p>}
        {m.poster && <p className="muted small">{t("posted_by", { name: m.poster })}</p>}
        <div><StateTag m={m} t={t} /></div>
      </header>
      {m.note && <p className="card open-match-note">{m.note}</p>}
      {banner && <p className="notice" role="status">{t(banner)}</p>}

      <section className="card stack" aria-labelledby="open-match-people">
        <h2 id="open-match-people">{t("who_is_in")}</h2>
        <ul className="rows">
          {names.map((name, i) => (
            <li key={i} className="row">
              <span className="row-text"><strong>{name}</strong></span>
              {m.people[i].poster && <span className="tag tag-quiet">{t("poster_tag")}</span>}
            </li>
          ))}
          {free.map((i) => (
            <li key={`free-${i}`} className="row open-match-free">
              <span className="row-text muted">{t("free_slot")}</span>
            </li>
          ))}
        </ul>
      </section>

      {m.state === "started" && (
        <Suspense fallback={null}>
          <ResultCard matchId={m.id} />
        </Suspense>
      )}

      {m.canJoin && (
        <div className="stack">
          <button type="button" className="button button-primary open-match-join" disabled={join.isPending} onClick={() => join.mutate()}>
            {join.isPending ? t("joining") : t("join")}
          </button>
        </div>
      )}
      {m.joined && !m.mine && (
        <section className="card stack open-match-joined" role="status" aria-live="polite">
          <h2>{t("youre_in")}</h2>
          <p>{t("joined_body", { when: when(m.startsAt) })}</p>
        </section>
      )}
      {m.mine && m.state !== "cancelled" && <p className="muted small">{t("your_match")}</p>}
      {leave.isSuccess && !m.joined && <p className="notice" role="status">{t("left_title")}</p>}
      {failure && <p className="notice notice-error" role="alert">{t(openMatchErrorKey(failure))}</p>}

      <div className="actions">
        {m.canLeave && <button type="button" className="button" onClick={() => setAsking("leave")}>{t("leave")}</button>}
        {m.canCancel && <button type="button" className="button button-danger" onClick={() => setAsking("cancel")}>{t("cancel_match")}</button>}
        <Link to="/open-matches" className="button button-quiet">{t("back_to_list")}</Link>
      </div>

      {/* Someone else's game: its words can be reported, and its poster blocked (Apple 1.2). */}
      {!m.mine && (
        <div className="actions">
          <a className="button button-quiet button-small" href={reportGameHref(t("report_subject", { id: m.id, club: slug ?? "" }))}>{t("report_game")}</a>
          {typeof m.posterId === "number" && (
            <button type="button" className="button button-quiet button-small" onClick={() => onBlock(m.posterId as number, m.poster ?? club("sf_someone"))}>
              {club("sf_block", { name: m.poster ?? club("sf_someone") })}
            </button>
          )}
        </div>
      )}

      {asking === "leave" && (
        <Dialog label={t("leave_title")} onClose={() => setAsking(null)}>
          <h2>{t("leave_title")}</h2>
          <p>{t("leave_body")}</p>
          <div className="actions">
            <button type="button" className="button button-primary" disabled={leave.isPending} onClick={() => leave.mutate(undefined, { onSettled: () => setAsking(null) })}>
              {leave.isPending ? t("leaving") : t("leave_confirm")}
            </button>
            <button type="button" className="button" onClick={() => setAsking(null)}>{t("keep")}</button>
          </div>
        </Dialog>
      )}
      {asking === "cancel" && (
        <Dialog label={t("cancel_title")} onClose={() => setAsking(null)}>
          <h2>{t("cancel_title")}</h2>
          <p>{t("cancel_body")}</p>
          <div className="actions">
            <button type="button" className="button button-primary" disabled={cancel.isPending} onClick={() => cancel.mutate(undefined, { onSettled: () => setAsking(null) })}>
              {cancel.isPending ? t("cancelling") : t("cancel_confirm")}
            </button>
            <button type="button" className="button" onClick={() => setAsking(null)}>{t("keep")}</button>
          </div>
        </Dialog>
      )}
    </>
  );
}

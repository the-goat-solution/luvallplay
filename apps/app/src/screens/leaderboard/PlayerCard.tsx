// A player's card from the Leaderboard: rank, points, recent form, and the
// Arena's buttons (screens/arena/PersonActions.tsx): "Challenge to a singles game
// (1v1)" (always singles from here) and "Team up"; when their pair is up for a
// doubles challenge, taking it on is offered too. On the person's own card,
// "Share": the card as a picture to share (ShareRank.tsx).
import { useNavigate } from "@tanstack/react-router";
import { useArenaAction, errorCode } from "../arena/data.ts";
import { Dialog } from "../../components/Dialog.tsx";
import { useArenaT } from "../arena/words.ts";
import { useCurrentClub, useT } from "../../hooks.tsx";
import { usePlayerCard } from "./data.ts";
import { useState } from "react";
import { RankIcon } from "../../components/RankIcon.tsx";
import { CardMore, useSafety } from "../safety/Safety.tsx";
import { Icon } from "../../components/Icon.tsx";
import { LazyShareRank } from "./LazyShareRank.tsx";
import { Bones } from "../../components/Skeleton.tsx";
import { PersonActions } from "../arena/PersonActions.tsx";
import { Picture } from "../../components/Picture.tsx";

export function PlayerCard({ id, onClose }: { id: number; onClose: () => void }) {
  const { config } = useCurrentClub();
  const tl = useT(config);
  const { t, rank } = useArenaT();
  const card = usePlayerCard(id);
  const action = useArenaAction();
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);
  // Report their photo, block or unblock them (Apple 1.2): the card's "···".
  const safety = useSafety();
  const [sharing, setSharing] = useState(false);
  const c = card.data?.card;
  const challenge = () => {
    if (!c) return;
    if (c.openChallengeId) {
      action.mutate(
        { action: "accept", id: c.openChallengeId },
        {
          onSuccess: () => void navigate({ to: "/arena" }),
          onError: (e) => {
            const key = `err_${errorCode(e)}` as Parameters<typeof t>[0];
            const text = t(key);
            setError(text === key ? t("err_generic") : text);
          },
        },
      );
    } else void navigate({ to: "/arena", search: { vs: c.id } as never });
  };
  return (
    <Dialog label={sharing ? tl("share_title") : c?.name ?? t("card_close")} onClose={sharing ? () => setSharing(false) : onClose} className={sharing ? "share-card" : "player-card"}>
      {sharing && c ? (
        <LazyShareRank id={id} onClose={() => setSharing(false)} />
      ) : (
        <>
          {/* The card's head: its "···" (report their photo, block) and the close, where the body never scrolls under them. */}
          <div className="pc-head">
            {c && !c.isMe && <CardMore card={c} onAsk={safety.ask} />}
            <button type="button" className="icon-button pc-close" onClick={onClose}><Icon name="close" size={20} label={t("card_close")} /></button>
          </div>
          <div className="pc-body">
            {card.isError ? (
              <p>{(card.error as { status?: number }).status === 404 ? t("card_hidden") : t("err_generic")}</p>
            ) : !c ? (
              <Bones spec="B112" />
            ) : (
              <>
                <div className="card-face">
                  <div className="card-art">
                    <RankIcon index={c.rankIndex} seat={c.seat} tarnished={c.tarnishing} px={96} />
                    <Picture as="div" className="avatar card-avatar" src={c.avatarUrl} initials={c.initials} />
                  </div>
                  <h2 className="title card-name">{c.name}</h2>
                  <p className="card-rank">{rank(c.rankIndex)}</p>
                  {c.seat && <span className="sticker sticker-flood">{tl(c.seat === "alpha" ? "lb_alpha" : "lb_silver")}</span>}
                </div>
                <dl className="stats">
                  <div className="stat"><dt>{t("card_wp_total", { n: "" }).trim()}</dt><dd className="stat-value">{c.wpTotal}</dd></div>
                  <div className="stat"><dt>{t("card_wp_90", { n: "" }).trim()}</dt><dd className="stat-value">{c.wp90}</dd></div>
                </dl>
                <div className="stack-tight">
                  <strong>{t("card_form")}</strong>
                  {c.form.length ? (
                    <p className="chips form" aria-label={c.form.join(" ")}>
                      {c.form.map((f, i) => <span key={i} className={f === "W" ? "form-pip form-w" : "form-pip form-l"} aria-hidden="true">{f}</span>)}
                    </p>
                  ) : (
                    <p className="muted small">{t("card_form_none")}</p>
                  )}
                </div>
                {c.isMe ? (
                  <p className="muted">{t("card_you")}</p>
                ) : c.partner ? (
                  <p className="muted">{t("card_partner")}</p>
                ) : null}
                {error && <p className="notice notice-error" role="alert">{error}</p>}
                {safety.element}
              </>
            )}
          </div>
          {/* The card's actions, always in view at the foot (a new action is one more button here). */}
          <div className="pc-actions">
            {c?.isMe ? (
              <button type="button" className="button button-accent" onClick={() => setSharing(true)}>
                <Icon name="share" size={20} />
                {tl("share_open")}
              </button>
            ) : c && !c.blocked && !c.blockedInSocial ? (
              <>
                {/* Singles (1v1) and Team up, with what's already waiting between you. */}
                <PersonActions who={String(c.id)} name={c.name} avatarUrl={c.avatarUrl} />
                {c.openChallengeId && !c.partner && (
                  <button type="button" className="button button-quiet" disabled={action.isPending} onClick={challenge}>
                    <Icon name="rackets" size={18} />
                    {t("card_accept_doubles")}
                  </button>
                )}
              </>
            ) : null}
            <button type="button" className="button button-quiet pc-foot-close" onClick={onClose}>{t("card_close")}</button>
          </div>
        </>
      )}
    </Dialog>
  );
}

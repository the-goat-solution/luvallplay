// The Arena's two buttons on another player's profile (screens/social/SocialProfile.tsx) and rank card
// (screens/leaderboard/PlayerCard.tsx):
//   "Challenge to a singles game (1v1)": always singles from here, said in the label, the icon (one person
//     against one) and a short confirmation (you vs them, the format, what's at stake) before it is sent.
//     Doubles challenges stay where they are: a pair puts itself up on the Arena's board.
//   "Team up": asks them to be your doubles partner; they accept or decline (it waits a day).
// The two buttons sit side by side with one "i" beside them that says what each does (a sheet on a short screen keeps
// its room for the card). What is already waiting between you shows instead of a button, with its answer or "take it back" right
// there: a challenge or request you sent, or one they sent you. Nothing shows on your own profile, for
// someone not in this club's Arena, or for someone you can't reach (blocked or suspended: the server says).
import { useId, useState } from "react";
import { Link } from "@tanstack/react-router";
import { Icon } from "../../components/Icon.tsx";
import { useArena, useArenaPerson, usePersonAction, type ArenaPerson } from "./data.ts";
import { useArenaT, type ArenaKey } from "./words.ts";
import "../../styles/arena-person.css";
import { Picture } from "../../components/Picture.tsx";
import { InfoTip } from "../../components/InfoTip.tsx";

const initialsOf = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => [...w][0]?.toUpperCase() ?? "")
    .join("") || "?";

export function PersonActions({ who, name, avatarUrl = null }: { who: string; name: string; avatarUrl?: string | null }) {
  const { t } = useArenaT();
  const person = useArenaPerson(who);
  const me = useArena().data?.me ?? null;
  const act = usePersonAction();
  const [confirming, setConfirming] = useState(false);
  const [note, setNote] = useState("");
  const [said, setSaid] = useState<{ ok: boolean; text: string } | null>(null);
  const titleId = useId();
  const p: ArenaPerson | null | undefined = person.data;
  if (!p || p.isMe) return null;

  const fail = (code: string) => {
    const key = `err_${code}` as ArenaKey;
    const text = t(key);
    setSaid({ ok: false, text: text === key ? t("err_generic") : text });
  };
  const run = (a: Parameters<typeof act.run>[0], okText?: string) => {
    setSaid(null);
    act.run(a, { onSuccess: () => okText && setSaid({ ok: true, text: okText }), onError: fail });
  };
  const blockText = (code: string | null) => {
    if (!code) return null;
    const key = `err_${code}` as ArenaKey;
    const text = t(key);
    return text === key ? null : text;
  };

  const singles = p.singles;
  const singlesBlock = blockText(p.singlesBlocker);
  const pairBlock = p.pairBlocker === "already_asked" ? null : blockText(p.pairBlocker);
  const singlesButton = !singles && !confirming;
  const teamButton = !confirming && !p.partner && !p.pairAsk;

  return (
    <div className="person-arena stack-tight">
      {/* Singles: what's waiting between you, or the button (with its confirmation). */}
      {singles?.status === "open" && singles.mine ? (
        <div className="person-arena-line">
          <p className="icon-line"><Icon name="oneVsOne" size={18} />{t("singles_waiting", { name })}</p>
          <button type="button" className="button button-quiet" disabled={act.isPending} onClick={() => run({ action: "cancel", id: singles.id })}>{t("singles_take_back")}</button>
        </div>
      ) : singles?.status === "open" ? (
        <div className="person-arena-line person-arena-incoming">
          <p className="icon-line"><Icon name="oneVsOne" size={18} /><strong>{t("singles_incoming", { name })}</strong></p>
          <p className="muted small">{t("singles_incoming_body")}</p>
          <div className="actions">
            <button type="button" className="button button-accent" disabled={act.isPending} onClick={() => run({ action: "accept", id: singles.id })}>{t("accept")}</button>
            <button type="button" className="button button-quiet" disabled={act.isPending} onClick={() => run({ action: "decline", id: singles.id }, t("singles_declined"))}>{t("decline")}</button>
          </div>
        </div>
      ) : singles ? (
        <div className="person-arena-line">
          <p className="icon-line"><Icon name="oneVsOne" size={18} />{t("singles_on", { name })}</p>
          <Link to="/arena" className="button">{t("singles_open_arena")}</Link>
        </div>
      ) : confirming ? (
        <section className="person-confirm stack-tight" aria-labelledby={titleId}>
          <h3 id={titleId} className="person-confirm-title">{t("singles_confirm_title")}</h3>
          <div className="person-vs" aria-label={`${t("singles_you")} ${t("vs")} ${name}`}>
            <span className="person-vs-side">
              <Picture className="avatar" src={me?.avatarUrl} initials={me?.initials ?? initialsOf(t("singles_you"))} />
              <strong>{t("singles_you")}</strong>
            </span>
            <span className="vs vs-disc" aria-hidden="true">{t("vs")}</span>
            <span className="person-vs-side">
              <Picture className="avatar" src={avatarUrl} initials={initialsOf(name)} />
              <strong>{name}</strong>
            </span>
          </div>
          <p className="person-format"><span className="tag tag-bonus icon-line"><Icon name="oneVsOne" size={14} />{t("singles_format")}</span></p>
          <p className="muted small">{t("singles_rules", { name })}</p>
          <label className="field">
            <span>{t("singles_note")}</span>
            <input value={note} maxLength={120} onChange={(e) => setNote(e.target.value)} />
          </label>
          <div className="actions">
            <button
              type="button"
              className="button button-accent"
              disabled={act.isPending}
              onClick={() =>
                act.run({ action: "challenge_player", to: who, note: note.trim() }, {
                  onSuccess: () => {
                    setConfirming(false);
                    setNote("");
                    setSaid({ ok: true, text: t("singles_sent", { name }) });
                  },
                  onError: fail,
                })
              }
            >
              <Icon name="oneVsOne" size={18} />
              {t("singles_send")}
            </button>
            <button type="button" className="button button-quiet" onClick={() => setConfirming(false)}>{t("singles_back")}</button>
          </div>
        </section>
      ) : null}

      {/* Team up: you're partners, a request is waiting either way, or the button. */}
      {!confirming &&
        (p.partner ? (
          <p className="muted small icon-line"><Icon name="people" size={16} />{t("team_partners")}</p>
        ) : p.pairAsk === "sent" ? (
          <div className="person-arena-line">
            <p className="icon-line"><Icon name="userPlus" size={18} />{t("team_waiting", { name })}</p>
            <button type="button" className="button button-quiet" disabled={act.isPending} onClick={() => run({ action: "pair_cancel" })}>{t("team_cancel")}</button>
          </div>
        ) : p.pairAsk === "received" ? (
          <div className="person-arena-line person-arena-incoming">
            <p className="icon-line"><Icon name="userPlus" size={18} /><strong>{t("team_incoming", { name })}</strong></p>
            {me?.pair && <p className="muted small">{t("team_replaces")}</p>}
            <div className="actions">
              <button type="button" className="button button-accent" disabled={act.isPending} onClick={() => run({ action: "pair_respond", accept: true, from: who })}>{t("accept")}</button>
              <button type="button" className="button button-quiet" disabled={act.isPending} onClick={() => run({ action: "pair_respond", accept: false, from: who })}>{t("decline")}</button>
            </div>
          </div>
        ) : null)}

      {/* The buttons side by side, so a short screen keeps room for the card above them; what each does is behind the
          "i" (a reason one can't be used now stays in view under them). */}
      {(singlesButton || teamButton) && (
        <div className="stack-tight">
          <div className="person-arena-row">
            <div className="person-arena-buttons">
              {singlesButton && (
                <button type="button" className="button button-accent person-arena-main" disabled={!!p.singlesBlocker} onClick={() => { setSaid(null); setConfirming(true); }}>
                  <Icon name="oneVsOne" size={20} />
                  {t("singles_btn")}
                </button>
              )}
              {teamButton && (
                <button type="button" className="button" disabled={!!p.pairBlocker || act.isPending} onClick={() => run({ action: "pair_ask", to: who }, t("team_sent", { name }))}>
                  <Icon name="userPlus" size={20} />
                  {t("team_btn_profile")}
                </button>
              )}
            </div>
            <InfoTip label={t("person_info")}>
              {singlesButton && <span className="person-tip-line">{t("singles_help", { name })}</span>}
              {teamButton && <span className="person-tip-line">{me?.pair ? `${t("team_help", { name })} ${t("team_replaces")}` : t("team_help", { name })}</span>}
            </InfoTip>
          </div>
          {singlesButton && singlesBlock && <p className="muted small">{singlesBlock}</p>}
          {teamButton && pairBlock && <p className="muted small">{pairBlock}</p>}
        </div>
      )}

      <div aria-live="polite">{said && <p className={`notice${said.ok ? "" : " notice-error"}`} role={said.ok ? "status" : "alert"}>{said.text}</p>}</div>
    </div>
  );
}

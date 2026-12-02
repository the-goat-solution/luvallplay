// Social's part of Settings (loaded by LazySocial.tsx). For someone who has
// Social or the Marketplace: the people they blocked (shown when asked, each
// with Unblock: moderation.blocks names each as the blocker can see them, by
// Social or Marketplace name). For every signed-in member: where to report a
// safety concern (the public child-safety standards page, and Luvallplay's
// published contact, SAFETY_CONTACT_EMAIL, when the server gives one: it
// comes with social.me or market.me). Every club has Arena notes, pair
// names and players' photos, so the safety card isn't Social's alone.
import { useId, useState } from "react";
import { Link } from "@tanstack/react-router";
import { LoadError } from "../../components/LoadError.tsx";
import { Bones } from "../../components/Skeleton.tsx";
import { Icon } from "../../components/Icon.tsx";
import { useQueryClient } from "@tanstack/react-query";
import { useWho } from "../../hooks.tsx";
import { useBlocked, useSocialActions, useSocialMe } from "../social/data.ts";
import { useMarketMe } from "../market/data.ts";
import { useSocialT } from "../social/words.ts";
import { InfoTip } from "../../components/InfoTip.tsx";
import { useT } from "../../hooks.tsx";

/** `market`: one of the person's clubs has the Marketplace (Blocked people shows for it, even without Social). */
export function SocialSettings({ market = false }: { market?: boolean }) {
  const { t } = useSocialT();
  const me = useSocialMe();
  // market.me is asked only when a club has the Marketplace (useMarketMe's own check).
  const marketMe = useMarketMe();
  const social = !(me.state === "off" || me.state === "loading" || me.state === "error");
  const marketOn = market && marketMe.state !== "off" && marketMe.state !== "loading" && marketMe.state !== "error";
  const who = useWho();
  if (!who) return null;
  return (
    <>
      {(social || marketOn) && <BlockedPeople social={social} />}
      {/* Always, with or without Social: the published way to raise a safety concern (Apple 1.2, Play's UGC policy). */}
      <SafetyContact contact={me.data?.safetyContact ?? marketMe.data?.safetyContact ?? null} />
      {marketOn && (
        <div className="card stack">
          <Link to="/market/$id" params={{ id: "rules" }} className="row" data-testid="settings-market-rules">
            <span className="row-text"><strong>{t("settings_market_rules")}</strong></span>
            <Icon name="chevronRight" size={20} />
          </Link>
        </div>
      )}
    </>
  );
}

/**
 * The people blocked, asked for only when opened ("Show the people you
 * blocked"): most people have blocked nobody, and Settings opens often.
 */
function BlockedPeople({ social }: { social: boolean }) {
  const { t, locale } = useSocialT();
  const id = useId();
  const who = useWho();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const blocked = useBlocked(open);
  const { unblock } = useSocialActions();
  const [done, setDone] = useState<string | null>(null);
  return (
    <section className="card stack" aria-labelledby={id} id="blocked-people">
      <h2 id={id}>{t("settings_blocked")}</h2>
      <div>
        <button type="button" className="button button-quiet" aria-expanded={open} aria-controls={`${id}-list`} onClick={() => setOpen((o) => !o)}>
          {open ? t("settings_blocked_hide") : t("settings_blocked_show")}
        </button>
      </div>
      <div id={`${id}-list`} hidden={!open} className="stack">
        {!open ? null : !blocked.data ? (
          blocked.isError ? <LoadError compact onRetry={() => void blocked.refetch()} /> : <Bones spec="B112" />
        ) : blocked.data.length === 0 ? (
          <>
            <p className="muted">{t(social ? "settings_blocked_none" : "settings_blocked_none_market")}</p>
            <div>
              {social ? (
                <Link to="/community" className="button">{t("settings_blocked_open")}</Link>
              ) : (
                <Link to="/market" search={{}} className="button">{t("settings_blocked_open_market")}</Link>
              )}
            </div>
          </>
        ) : (
          <ul className="rows">
            {blocked.data.map((b) => (
              <li key={b.publicId} className="row">
                <span className="row-text">
                  <strong>{b.displayName}</strong>
                  <span className="muted small">{t("blocked_since", { date: new Date(b.blockedAt).toLocaleDateString(locale, { day: "numeric", month: "short", year: "numeric" }) })}</span>
                </span>
                <button
                  type="button"
                  className="button button-small"
                  disabled={unblock.isPending}
                  onClick={() =>
                    unblock.mutate(b.publicId, {
                      onSuccess: () => {
                        setDone(t("unblocked_done", { name: b.displayName }));
                        // Their listings and questions show again.
                        void qc.invalidateQueries({ queryKey: ["market", who] });
                      },
                    })
                  }
                >
                  {t("unblock")}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      {done && <p className="muted small" role="status">{done}</p>}
    </section>
  );
}

function SafetyContact({ contact }: { contact: string | null }) {
  const { t, lang } = useSocialT();
  const app = useT();
  const id = useId();
  return (
    <section className="card stack" aria-labelledby={id}>
      <h2 id={id} className="icon-title"><Icon name="shield" size={18} />{t("safety_title")}<InfoTip label={app("info_label")}>{t("safety_more")}</InfoTip></h2>
      <p>{t("safety_body")}</p>
      <div className="actions">
        {contact && (
          <a className="button" href={`mailto:${contact}`}>
            {t("safety_email", { email: contact })}
          </a>
        )}
        <a className="button button-quiet" href={`https://luvallplay.com/${lang}/safety/child-safety`} target="_blank" rel="noopener noreferrer">
          {t("safety_page")}
        </a>
      </div>
    </section>
  );
}

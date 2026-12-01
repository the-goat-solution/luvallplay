// Social's part of Settings, only for someone who has Social (loaded by
// LazySocial.tsx only then): the people they blocked (shown when asked,
// each with Unblock), and where to report a safety concern
// (Luvallplay's published contact, SAFETY_CONTACT_EMAIL, when the server
// gives one, and the public child-safety standards page).
import { useId, useState } from "react";
import { Link } from "@tanstack/react-router";
import { LoadError } from "../../components/LoadError.tsx";
import { Icon } from "../../components/Icon.tsx";
import { useBlocked, useSocialActions, useSocialMe } from "../social/data.ts";
import { useSocialT } from "../social/words.ts";
import { InfoTip } from "../../components/InfoTip.tsx";
import { useT } from "../../hooks.tsx";

export function SocialSettings() {
  const me = useSocialMe();
  if (me.state === "off" || me.state === "loading" || me.state === "error") return null;
  return (
    <>
      <BlockedPeople />
      <SafetyContact contact={me.data?.safetyContact ?? null} />
    </>
  );
}

/**
 * The people blocked, asked for only when opened ("Show the people you
 * blocked"): most people have blocked nobody, and Settings opens often.
 */
function BlockedPeople() {
  const { t, locale } = useSocialT();
  const id = useId();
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
          blocked.isError ? <LoadError compact onRetry={() => void blocked.refetch()} /> : <div className="skeleton skeleton-short" aria-busy="true" />
        ) : blocked.data.length === 0 ? (
          <>
            <p className="muted">{t("settings_blocked_none")}</p>
            <div>
              <Link to="/community" className="button">{t("settings_blocked_open")}</Link>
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
                  onClick={() => unblock.mutate(b.publicId, { onSuccess: () => setDone(t("unblocked_done", { name: b.displayName })) })}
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

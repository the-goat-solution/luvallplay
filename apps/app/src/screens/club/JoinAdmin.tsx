// A club owner's or admin's joining card (build sheet item 1.2): who can join (public, ask to join, invite only), the
// club's invite link (copy it, or make a new one, which retires the old), and the requests waiting, each with Approve
// and Decline. Shown on the club page's About (the new navigation) and in Settings (either navigation). The server
// checks the role for every read and write (apps/web/lib/app-club-join.ts); for anyone else the card shows nothing.
// Loaded on its own, never on the first screen.
import { useEffect, useId, useState, type FormEvent } from "react";
import type { ResponseOf } from "@luvallplay/api/contract";
import { useLang } from "../../hooks.tsx";
import { Dialog } from "../../components/Dialog.tsx";
import { publicAppUrl } from "../../lib/native/public-url.ts";
import { useJoinAdmin, useJoinAdminActions, useJoinT } from "./join-data.ts";
import { joinErrorKey } from "./join-logic.ts";

type Privacy = ResponseOf<"clubs.joinRequests">["privacy"];
const LEVELS: readonly Privacy[] = ["public", "request", "private"];

export default function JoinAdmin({ slug, clubName, apiBase }: { slug: string; clubName: string; apiBase?: string }) {
  const t = useJoinT();
  const lang = useLang();
  const id = useId();
  const view = useJoinAdmin(slug, apiBase);
  const { settings, decide } = useJoinAdminActions(slug, apiBase);
  const [level, setLevel] = useState<Privacy | null>(null);
  const [said, setSaid] = useState<string | null>(null);
  const [confirmNew, setConfirmNew] = useState(false);
  const data = view.data;
  useEffect(() => {
    if (data && level === null) setLevel(data.privacy);
  }, [data, level]);

  // Not an owner or admin (403), or nothing to show yet: no card at all.
  if (!data) return null;
  const chosen = level ?? data.privacy;
  const link = publicAppUrl(data.invitePath);
  const failure = [settings, decide].find((m) => m.isError)?.error;
  const date = (iso: string) => new Intl.DateTimeFormat(lang === "vi" ? "vi-VN" : "en-NZ", { day: "numeric", month: "short" }).format(new Date(iso));

  const save = (e: FormEvent) => {
    e.preventDefault();
    setSaid(null);
    settings.mutate({ privacy: chosen }, { onSuccess: () => setSaid(t("level_saved")) });
  };
  const copy = async () => {
    try {
      await navigator.clipboard?.writeText(link);
      setSaid(t("link_copied"));
    } catch {
      // The browser said no: the link is on screen to copy by hand.
    }
  };
  const fresh = () => {
    setConfirmNew(false);
    setSaid(null);
    settings.mutate({ newInviteLink: true }, { onSuccess: () => setSaid(t("link_new_done")) });
  };
  const answer = (r: { id: number; name: string }, decision: "approve" | "decline") => {
    setSaid(null);
    decide.mutate({ id: r.id, decision }, { onSuccess: () => setSaid(t(decision === "approve" ? "approved" : "declined", { name: r.name })) });
  };

  return (
    <section className="card stack" aria-labelledby={`${id}-title`} data-section="joining">
      <h2 className="title" id={`${id}-title`}>{t("admin_title", { club: clubName })}</h2>
      <p className="muted small">{t("admin_sub")}</p>

      <form className="stack" onSubmit={save}>
        <fieldset className="stack-tight">
          <legend>{t("level_legend")}</legend>
          {LEVELS.map((v) => (
            <label key={v} className="choice choice-card">
              <input type="radio" name={`${id}-level`} value={v} checked={chosen === v} onChange={() => setLevel(v)} />
              <span className="row-text">
                <span>{t(`level_${v}`)}</span>
                <span className="muted small">{t(`level_${v}_hint`)}</span>
              </span>
            </label>
          ))}
        </fieldset>
        <div className="actions">
          <button type="submit" className="button button-primary" disabled={settings.isPending || chosen === data.privacy}>
            {settings.isPending ? t("level_saving") : t("level_save")}
          </button>
        </div>
      </form>

      <div className="stack-tight">
        <label className="field">
          <span>{t("link_label")}</span>
          <input type="text" readOnly value={link} aria-describedby={`${id}-link-hint`} onFocus={(e) => e.currentTarget.select()} />
          <span className="field-hint muted small" id={`${id}-link-hint`}>{t("link_hint")}</span>
        </label>
        <div className="actions">
          <button type="button" className="button" onClick={() => void copy()}>{t("link_copy")}</button>
          <button type="button" className="button button-quiet" disabled={settings.isPending} onClick={() => setConfirmNew(true)}>{t("link_new")}</button>
        </div>
      </div>

      {said && <p className="notice" role="status">{said}</p>}
      {failure && <p className="notice notice-error" role="alert">{t(joinErrorKey(failure))}</p>}

      <div className="stack-tight" aria-labelledby={`${id}-requests`} role="group">
        <h3 className="heading" id={`${id}-requests`}>
          {t("requests_title")}
          {data.requests.length > 0 && <span className="muted small"> · {t("requests_count", { n: String(data.requests.length) })}</span>}
        </h3>
        {data.requests.length === 0 ? (
          <p className="muted">{t("requests_none")}</p>
        ) : (
          <ul className="list">
            {data.requests.map((r) => (
              <li className="row" key={r.id}>
                <span className="row-text">
                  <strong>{r.name}</strong>
                  <span className="muted small">{t("requested_on", { date: date(r.createdAt) })}</span>
                  {r.message && <span className="small">{r.message}</span>}
                </span>
                <span className="actions">
                  <button type="button" className="button button-small button-primary" disabled={decide.isPending} aria-label={t("approve_label", { name: r.name })} onClick={() => answer(r, "approve")}>
                    {t("approve")}
                  </button>
                  <button type="button" className="button button-small button-quiet" disabled={decide.isPending} aria-label={t("decline_label", { name: r.name })} onClick={() => answer(r, "decline")}>
                    {t("decline")}
                  </button>
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>

      {confirmNew && (
        <Dialog label={t("link_new")} onClose={() => setConfirmNew(false)}>
          <p>{t("link_new_confirm")}</p>
          <div className="actions">
            <button type="button" className="button button-primary" onClick={fresh}>{t("link_new_yes")}</button>
            <button type="button" className="button" onClick={() => setConfirmNew(false)}>{t("link_new_no")}</button>
          </div>
        </Dialog>
      )}
    </section>
  );
}

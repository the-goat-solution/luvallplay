// Writing a post: words only for now (photos need the photo store's
// handshake for social-photos/, which this screen doesn't do yet). With
// Social in several clubs, the person chooses which club's space it goes in.
import { useId, useState, type FormEvent } from "react";
import { codeOf, useSocialActions } from "./data.ts";
import { errorKey, type SocialMe } from "./logic.ts";
import { useSocialT } from "./words.ts";

export function Composer({ me }: { me: SocialMe }) {
  const { t } = useSocialT();
  const { post } = useSocialActions();
  const id = useId();
  const [body, setBody] = useState("");
  const [clubId, setClubId] = useState<number | null>(me.clubs[0]?.id ?? null);
  const [done, setDone] = useState<"visible" | "held" | null>(null);
  const max = me.limits.post;
  const left = max - [...body].length;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const text = body.trim();
    if (!text || clubId === null) return;
    setDone(null);
    post.mutate({ clubId, body: text }, { onSuccess: (r) => { setBody(""); setDone(r.post.state); } });
  };

  if (me.clubs.length === 0) return null;
  return (
    <form className="card stack social-composer" onSubmit={submit}>
      <label className="field">
        <span>{t("compose_label")}</span>
        <textarea value={body} onChange={(e) => { setBody(e.target.value); setDone(null); }} placeholder={t("compose_placeholder")} maxLength={max} rows={3} required aria-describedby={`${id}-left`} />
        <span className="field-hint muted small" id={`${id}-left`} aria-live="polite">{left <= 50 ? t("compose_left", { n: Math.max(0, left) }) : ""}</span>
      </label>
      <div className="actions social-composer-row">
        {me.clubs.length > 1 && (
          <label className="field social-composer-club">
            <span>{t("compose_club")}</span>
            <select value={clubId ?? ""} onChange={(e) => setClubId(Number(e.target.value))}>
              {me.clubs.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </label>
        )}
        <button type="submit" className="button button-primary" disabled={post.isPending || !body.trim()}>
          {post.isPending ? t("compose_posting") : t("compose_post")}
        </button>
      </div>
      {post.isError && <p className="notice notice-error" role="alert">{t(errorKey(codeOf(post.error)))}</p>}
      {done && <p className={done === "held" ? "notice" : "muted small"} role="status">{t(done === "held" ? "compose_held" : "compose_done")}</p>}
    </form>
  );
}

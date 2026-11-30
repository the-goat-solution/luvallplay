// Writing a post: words only for now (photos need the photo store's
// handshake for social-photos/, which this screen doesn't do yet: see the
// Task 8c build note). With Social in several clubs, the person chooses
// which club's space it goes in. Its box is #write: Home's "Write the first
// post" and the feed's empty state bring the person here.
//
// Lengths are counted as the server counts them (logic.ts textLength: code
// points after spaces are tidied), so no maxLength on the box (it counts
// UTF-16 units): past the limit the count says how many too many, and Post
// waits.
import { useState, type FormEvent, type Ref } from "react";
import { Link } from "@tanstack/react-router";
import { codeOf, useSocialActions } from "./data.ts";
import { errorKey, textLength, type SocialMe } from "./logic.ts";
import { useSocialT } from "./words.ts";

export const COMPOSER_ID = "write";

export function Composer({ me, inputRef }: { me: SocialMe; inputRef?: Ref<HTMLTextAreaElement> }) {
  const { t } = useSocialT();
  const { post } = useSocialActions();
  const [body, setBody] = useState("");
  const [clubId, setClubId] = useState<number | null>(me.clubs[0]?.id ?? null);
  const [done, setDone] = useState<{ id: number; state: "visible" | "held" } | null>(null);
  const max = me.limits.post;
  const left = max - textLength(body);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const text = body.trim();
    if (!text || clubId === null || left < 0) return;
    setDone(null);
    post.mutate({ clubId, body: text }, { onSuccess: (r) => { setBody(""); setDone({ id: r.post.id, state: r.post.state }); } });
  };

  if (me.clubs.length === 0) return null;
  return (
    <form className="card stack social-composer" onSubmit={submit}>
      <label className="field">
        <span>{t("compose_label")}</span>
        <textarea id={COMPOSER_ID} ref={inputRef} value={body} onChange={(e) => { setBody(e.target.value); setDone(null); }} placeholder={t("compose_placeholder")} rows={3} required aria-invalid={left < 0 || undefined} aria-describedby={`${COMPOSER_ID}-left`} />
        <span className={`field-hint small ${left < 0 ? "social-over" : "muted"}`} id={`${COMPOSER_ID}-left`} aria-live="polite">
          {left < 0 ? t("compose_over", { n: -left }) : left <= 50 ? t("compose_left", { n: left }) : ""}
        </span>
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
        <button type="submit" className="button button-primary" disabled={post.isPending || !body.trim() || left < 0}>
          {post.isPending ? t("compose_posting") : t("compose_post")}
        </button>
      </div>
      {post.isError && <p className="notice notice-error" role="alert">{t(errorKey(codeOf(post.error)))}</p>}
      {done && (
        <p className={done.state === "held" ? "notice" : "muted small"} role="status">
          {t(done.state === "held" ? "compose_held" : "compose_done")}{" "}
          <Link to="/community/posts/$id" params={{ id: String(done.id) }}>{t("compose_see")}</Link>
        </p>
      )}
    </form>
  );
}

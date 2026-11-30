// Home's "Club feed" card (docs/design/home-makeover.md §3.4, §4, §5): the
// newest posts from the clubs shown, in one line each ("Sam beat Alex
// 21–17, 21–19 · 2 h", each opening the post's own page), and "Open feed".
// Self-contained, for Home to place:
// - no Social: nothing at all (as ShopSection with its module off);
// - Social, not joined: one sentence and Join;
// - joined, nothing yet: "No games shared in your club yet" and "Write the
//   first post" (the feed, with the composer focused: the leaderboard needs
//   Arena, and nothing there leads to a profile);
// - loading: the card's own shape; a failure: LoadError compact.
// `clubs` (slugs) narrows it to those clubs' spaces; left out, every club.
import { useId } from "react";
import { Link } from "@tanstack/react-router";
import { LoadError } from "../../components/LoadError.tsx";
import { useFeed, useNow, useSocialMe } from "./data.ts";
import { ago, postLine } from "./logic.ts";
import { useSocialT } from "./words.ts";
import "../../styles/social.css";

export function FeedPreview({ limit = 3, clubs }: { limit?: number; clubs?: readonly string[] }) {
  const { t, locale, rank } = useSocialT();
  const titleId = useId();
  const me = useSocialMe();
  const joined = me.state === "on";
  const feed = useFeed({ clubs, enabled: joined });
  const now = useNow();

  if (me.state === "off" || me.state === "loading" || me.state === "suspended") return null;
  if (me.state === "error") return <LoadError compact onRetry={me.retry} />;
  if (joined && feed.isError && !feed.data) return <LoadError compact onRetry={() => void feed.refetch()} />;

  const head = (
    <div className="card-head">
      <h2 id={titleId}>{t("preview_title")}</h2>
      {joined && (
        <Link to="/community" className="button button-quiet button-small">
          {t("preview_open")}
        </Link>
      )}
    </div>
  );

  if (!joined) {
    return (
      <section className="card stack feed-preview" aria-labelledby={titleId}>
        {head}
        <p className="muted">{t("preview_join_body")}</p>
        <div>
          <Link to="/community/join" className="button button-primary">{t("preview_join")}</Link>
        </div>
      </section>
    );
  }

  if (!feed.data && clubs?.length !== 0) {
    return (
      <section className="card stack feed-preview" aria-labelledby={titleId} aria-busy="true">
        {head}
        <p className="visually-hidden" role="status">{t("loading")}</p>
        <ul className="threads" aria-hidden="true">
          {Array.from({ length: limit }, (_, i) => <li key={i} className="skeleton feed-preview-skeleton" />)}
        </ul>
      </section>
    );
  }

  const posts = (feed.data?.pages[0]?.posts ?? []).slice(0, limit);
  const several = (clubs?.length ?? me.data?.clubs.length ?? 0) > 1;
  return (
    <section className="card stack feed-preview" aria-labelledby={titleId} data-testid="feed-preview">
      {head}
      {posts.length === 0 ? (
        <>
          <p className="muted">
            <strong>{t("preview_none")}</strong>
            <br />
            {t("preview_none_hint")}
          </p>
          <div>
            <Link to="/community" hash="write" className="button">{t("preview_write")}</Link>
          </div>
        </>
      ) : (
        <ul className="threads">
          {posts.map((p) => (
            <li key={p.id} className="thread">
              <Link to="/community/posts/$id" params={{ id: String(p.id) }} className="thread-link">
                <span className="thread-top">
                  <strong className="thread-preview">{postLine(p, t, rank)}</strong>
                  <span className="muted small">{ago(p.createdAt, now, t, locale)}</span>
                </span>
                {several && <span className="muted small">{p.club.name}</span>}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

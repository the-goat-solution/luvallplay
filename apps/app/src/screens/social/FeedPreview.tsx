// Home's "Community highlights" (docs/design/app-restructure): the five newest posts that involve the person (they
// wrote them, or someone tagged them in them), newest first, each as a short entry (who, when, what, a photo's
// thumbnail, its kudos and comments) opening the post's own page, and "More" (Community). Writing a post is
// Community's own job now, so Home carries no composer. Self-contained, for Home to place:
// - no Social (or suspended): nothing at all (as ShopSection with its module off);
// - Social, not joined: one sentence and Join;
// - joined, nothing that involves them: one sentence saying so, and "More" to Community;
// - loading: the section's own shape; a failure: LoadError compact.
// Which posts it chooses from: with the new navigation, Community's "All" (the person's clubs' posts, and those other
// clubs shared with everyone); with the old one it follows Community's filter on this device, where "My club" narrows
// it to `clubs` (slugs: the clubs on Home), or to the person's own clubs when left out.
import { useId } from "react";
import { Link } from "@tanstack/react-router";
import { hub } from "@luvallplay/i18n/hub";
import { Icon } from "../../components/Icon.tsx";
import { LoadError } from "../../components/LoadError.tsx";
import { Picture } from "../../components/Picture.tsx";
import { useNs } from "../../lib/ns-words.ts";
import { navV2Enabled } from "../../lib/nav-flag.ts";
import { useFeed, useFeedScope, useNow, usePersonPosts, useSocialMe } from "./data.ts";
import { ago, bodyLine, highlightPosts, isForEveryone, matchLine, personInitials, safePhotoUrl, scoreText, type Post, type SocialT } from "./logic.ts";
import { useSocialT } from "./words.ts";
import "../../styles/social.css";

/** What a post says, for its entry: a match and its score, a rank reached, or the person's words. */
function postText(p: Post, t: SocialT, rank: (index: number) => string): string {
  if (p.kind === "match") return [matchLine(p, t), p.match?.score ? scoreText(p.match.score) : ""].filter(Boolean).join(" ");
  if (p.kind === "rank_up") return t("rank_up", { who: p.author.displayName, rank: rank(p.rankIndex ?? 0) });
  return bodyLine(p);
}

export function FeedPreview({ limit = 5, clubs }: { limit?: number; clubs?: readonly string[] }) {
  const { t, locale, rank } = useSocialT();
  const w = useNs("hub", hub);
  const titleId = useId();
  const me = useSocialMe();
  const joined = me.state === "on";
  const [chosen] = useFeedScope();
  const scope = navV2Enabled() ? "all" : chosen;
  // "All": the feed's own list, whatever clubs Home shows. "My club": the clubs on Home.
  const shown = scope === "club" ? clubs : undefined;
  const feed = useFeed({ clubs: shown, scope, enabled: joined });
  const mineId = me.data?.profile?.publicId ?? "";
  const mine = usePersonPosts(mineId, joined && mineId !== "");
  const now = useNow();

  if (me.state === "off" || me.state === "suspended") return null;
  // Not known yet whether they're in Community (off or suspended show nothing): no place held, nothing to collapse.
  if (me.state === "loading") return null;
  if (me.state === "error") return <LoadError compact onRetry={me.retry} />;
  if (joined && feed.isError && !feed.data) return <LoadError compact onRetry={() => void feed.refetch()} />;

  const head = (
    <div className="card-head">
      <h2 id={titleId}>{w("home_community")}</h2>
      {joined && (
        <Link to="/community" className="button button-quiet button-small feed-open">
          {t("preview_open")}
          <span className="visually-hidden"> {w("home_community")}</span>
          <Icon name="chevronRight" size={18} />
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

  if ((!feed.data || (mineId !== "" && !mine.data && !mine.isError)) && shown?.length !== 0) {
    return (
      <section className="card stack feed-preview" aria-labelledby={titleId} aria-busy="true">
        {head}
        <p className="visually-hidden" role="status">{t("loading")}</p>
        <ul className="feed-posts" aria-hidden="true">
          {Array.from({ length: limit }, (_, i) => <li key={i} className="skeleton feed-preview-skeleton" />)}
        </ul>
      </section>
    );
  }

  const posts = highlightPosts([feed.data?.pages[0]?.posts ?? [], mine.data?.pages[0]?.posts ?? []], mineId, limit);
  const several = (clubs?.length ?? me.data?.clubs.length ?? 0) > 1;
  // A post from a club that isn't on Home (shared with everyone) is named by its club, as with several clubs.
  const home = new Set(clubs ?? me.data?.clubs.map((c) => c.slug) ?? []);
  const named = (p: Post) => several || !home.has(p.club.slug);
  return (
    <section className="card stack feed-preview" aria-labelledby={titleId} data-testid="feed-preview">
      {head}
      {posts.length === 0 ? (
        <p className="muted">
          <strong>{t("preview_empty")}</strong>
          <br />
          {t("preview_empty_hint")}
        </p>
      ) : (
        <ul className="feed-posts">
          {posts.map((p) => {
            const photo = safePhotoUrl(p.photoUrl);
            const text = postText(p, t, rank);
            return (
              <li key={p.id}>
                <Link to="/community/posts/$id" params={{ id: String(p.id) }} className="feed-post">
                  <Picture className="social-avatar feed-avatar" src={p.author.avatarUrl} initials={personInitials(p.author.displayName)} lazy />
                  <span className="feed-post-text">
                    <span className="feed-post-top">
                      <strong className="feed-post-name">{p.author.displayName}</strong>
                      <span className="muted small feed-post-time">
                        <span aria-hidden="true"> · </span>
                        {ago(p.createdAt, now, t, locale)}
                        {named(p) && <span className="visually-hidden">, {p.club.name}</span>}
                        {isForEveryone(p) && <span className="visually-hidden">, {t("post_everyone")}</span>}
                      </span>
                    </span>
                    {text && <span className="feed-post-body">{text}</span>}
                    <span className="feed-post-counts muted small">
                      {named(p) && <span className="feed-post-club" aria-hidden="true">{p.club.name}</span>}
                      {isForEveryone(p) && <span className="icon-line" aria-hidden="true"><Icon name="globe" size={14} /></span>}
                      <span className="icon-line">
                        <Icon name="heart" size={14} />
                        <span aria-hidden="true">{p.kudos}</span>
                        <span className="visually-hidden">, {p.kudos === 1 ? t("kudos_count_one") : t("kudos_count", { n: p.kudos })}</span>
                      </span>
                      <span className="icon-line">
                        <Icon name="comment" size={14} />
                        <span aria-hidden="true">{p.comments}</span>
                        <span className="visually-hidden">, {p.comments === 1 ? t("comments_one") : t("comments_n", { n: p.comments })}</span>
                      </span>
                    </span>
                  </span>
                  {photo && <Thumb src={photo} count={p.photos?.length ?? 0} />}
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

/** A post's picture in short; with several photos, how many (said too: the picture itself is decoration). */
function Thumb({ src, count }: { src: string; count: number }) {
  const { t } = useSocialT();
  const img = <img className="feed-thumb" src={src} alt="" width={64} height={64} loading="lazy" decoding="async" />;
  if (count < 2) return img;
  return (
    <span className="feed-thumb-frame">
      {img}
      <span className="feed-thumb-more"><Icon name="image" size={12} /><span aria-hidden="true">{count}</span><span className="visually-hidden">{t("carousel_more", { n: count })}</span></span>
    </span>
  );
}

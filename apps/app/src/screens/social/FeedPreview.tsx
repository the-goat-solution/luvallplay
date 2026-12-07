// Home's Community card (docs/design/home-makeover.md §3.4, §4, §5), the
// first block of the club's area, right under the status card: the newest
// posts from the clubs shown, each as a short entry (who, when, what, a
// photo's thumbnail, its kudos and comments) opening the post's own page,
// "Open feed", and a "Write a post" entry that opens the feed with the
// composer focused. Self-contained, for Home to place:
// - no Social: nothing at all (as ShopSection with its module off);
// - Social, not joined: one sentence and Join;
// - joined, nothing yet: "No games shared in your club yet", and the entry;
// - loading: the card's own shape; a failure: LoadError compact.
// It follows Community's filter on this device: "All" shows what the feed
// shows (posts shared with everyone from other clubs too, each with its club's
// name and a globe); "My club" narrows it to `clubs` (slugs: the clubs on
// Home), or to the person's own clubs when left out.
// With the new navigation (lib/nav-flag.ts) it is Community's "All" in short,
// whatever the filter: each entry headed as there (PostHeader.tsx), its text,
// photo and counts opening the post, and "Share something".
import { useId } from "react";
import { Link } from "@tanstack/react-router";
import { Icon } from "../../components/Icon.tsx";
import { LoadError } from "../../components/LoadError.tsx";
import { useFeed, useFeedScope, useNow, useSocialMe } from "./data.ts";
import { ago, bodyLine, isForEveryone, matchLine, personInitials, safePhotoUrl, scoreText, type Post, type SocialT } from "./logic.ts";
import { Avatar, PostHeader, usePostClub } from "./PostHeader.tsx";
import { useClubLook } from "../../components/club-look.ts";
import { navV2Enabled } from "../../lib/nav-flag.ts";
import { useSocialT } from "./words.ts";
import "../../styles/social.css";
import { Picture } from "../../components/Picture.tsx";

/** What a post says, for its entry: a match and its score, a rank reached, or the person's words. */
function postText(p: Post, t: SocialT, rank: (index: number) => string): string {
  if (p.kind === "match") return [matchLine(p, t), p.match?.score ? scoreText(p.match.score) : ""].filter(Boolean).join(" ");
  if (p.kind === "rank_up") return t("rank_up", { who: p.author.displayName, rank: rank(p.rankIndex ?? 0) });
  return bodyLine(p);
}

export function FeedPreview({ limit = 3, clubs }: { limit?: number; clubs?: readonly string[] }) {
  const { t, locale, rank } = useSocialT();
  const titleId = useId();
  const me = useSocialMe();
  const joined = me.state === "on";
  const v2 = navV2Enabled();
  const [chosen] = useFeedScope();
  const scope = v2 ? "all" : chosen;
  // "All": the feed's own list, whatever clubs Home shows. "My club": the clubs on Home.
  const shown = scope === "club" ? clubs : undefined;
  const feed = useFeed({ clubs: shown, scope, enabled: joined });
  const now = useNow();

  if (me.state === "off" || me.state === "suspended") return null;
  // Not known yet whether they're in Community (off or suspended show nothing): no place held, nothing to collapse.
  if (me.state === "loading") return null;
  if (me.state === "error") return <LoadError compact onRetry={me.retry} />;
  if (joined && feed.isError && !feed.data) return <LoadError compact onRetry={() => void feed.refetch()} />;

  const head = (
    <div className="card-head">
      <h2 id={titleId}>{t("preview_title")}</h2>
      {joined && (
        <Link to="/community" className="button button-quiet button-small feed-open">
          {t("preview_open")}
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

  const name = me.data?.profile?.displayName ?? "";
  // "Write a post": the feed with its composer focused (Feed.tsx reads #write). Under the new navigation it looks as
  // Community's own does (ShareBlock.tsx): your picture, the way to your profile, and "Share something".
  const profile = me.data?.profile;
  const write = v2 ? (
    <div className="social-share">
      {profile && (
        <Link to="/community/people/$id" params={{ id: profile.publicId }} className="social-share-me" aria-label={t("my_profile")} title={t("my_profile")}>
          <Avatar name={profile.displayName} src={profile.avatarUrl} />
        </Link>
      )}
      <Link to="/community" hash="write" className="social-share-button">
        <span>{t("compose_label")}</span>
        <Icon name="image" size={20} />
      </Link>
    </div>
  ) : (
    <Link to="/community" hash="write" className="feed-write">
      <Picture className="social-avatar feed-avatar" src={profile?.avatarUrl} initials={personInitials(name)} />
      <span className="feed-write-prompt">{t("preview_write_prompt")}</span>
      <Icon name="image" size={20} />
    </Link>
  );

  if (!feed.data && shown?.length !== 0) {
    return (
      <section className="card stack feed-preview" aria-labelledby={titleId} aria-busy="true">
        {head}
        {write}
        <p className="visually-hidden" role="status">{t("loading")}</p>
        <ul className="feed-posts" aria-hidden="true">
          {Array.from({ length: limit }, (_, i) => <li key={i} className="skeleton feed-preview-skeleton" />)}
        </ul>
      </section>
    );
  }

  const posts = (feed.data?.pages[0]?.posts ?? []).slice(0, limit);
  const several = (clubs?.length ?? me.data?.clubs.length ?? 0) > 1;
  // A post from a club that isn't on Home (shared with everyone) is named by its club, as with several clubs.
  const home = new Set(clubs ?? me.data?.clubs.map((c) => c.slug) ?? []);
  const named = (p: Post) => several || !home.has(p.club.slug);
  return (
    <section className="card stack feed-preview" aria-labelledby={titleId} data-testid="feed-preview">
      {head}
      {write}
      {posts.length === 0 ? (
        <p className="muted">
          <strong>{t(v2 ? "feed_empty" : "preview_none")}</strong>
          <br />
          {t(v2 ? "feed_empty_hint" : "preview_none_hint")}
        </p>
      ) : v2 ? (
        <ul className="feed-posts feed-posts-v2">
          {posts.map((p) => <Entry key={p.id} post={p} now={now} text={postText(p, t, rank)} />)}
        </ul>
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

/** One post in short, under the new navigation: its head (who, as in Community), then what it says, its photo and counts, opening the post. */
function Entry({ post, now, text }: { post: Post; now: number; text: string }) {
  const { t } = useSocialT();
  const titleId = useId();
  const photo = safePhotoUrl(post.photoUrl);
  const look = useClubLook(usePostClub(post, !isForEveryone(post)));
  return (
    <li ref={look}>
      {/* A club's post is named by its club and who posted it (PostHeader.tsx), so two from one club aren't heard alike. */}
      <article aria-labelledby={`${titleId} ${titleId}-by`}>
        <PostHeader post={post} now={now} titleId={titleId} />
        <Link to="/community/posts/$id" params={{ id: String(post.id) }} className="feed-post">
          <span className="feed-post-text">
            {text && <span className="feed-post-body">{text}</span>}
            <span className="feed-post-counts muted small">
              <span className="icon-line">
                <Icon name="heart" size={14} />
                <span aria-hidden="true">{post.kudos}</span>
                <span className="visually-hidden">{post.kudos === 1 ? t("kudos_count_one") : t("kudos_count", { n: post.kudos })}</span>
              </span>
              <span className="icon-line">
                <Icon name="comment" size={14} />
                <span aria-hidden="true">{post.comments}</span>
                <span className="visually-hidden">{post.comments === 1 ? t("comments_one") : t("comments_n", { n: post.comments })}</span>
              </span>
            </span>
          </span>
          {photo && <Thumb src={photo} count={post.photos?.length ?? 0} />}
        </Link>
      </article>
    </li>
  );
}

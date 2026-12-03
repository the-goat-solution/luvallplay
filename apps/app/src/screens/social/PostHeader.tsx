// Who a post is from, under the new navigation (lib/nav-flag.ts): one head for Community, Home's card, a profile, a
// post's own page and a club's group page.
// - Shared with everyone: the person's picture and name, then when (and a globe).
// - A club's post: the club leads, as a group does on Facebook: its logo with the person's picture small on its corner,
//   the club's name, then the person and when.
// - Inside the club's own page (`inClub`): the person leads, the club being said already.
// The person's name and picture open their profile where it is open to this reader (`author.profile`); the club's name
// and logo open its group page when it is one of the reader's clubs, else the club's page.
import type { ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { ClubBadge } from "../../components/ClubTag.tsx";
import { Icon } from "../../components/Icon.tsx";
import { useListedClubConfig } from "../../components/club-look-listed.ts";
import { useClubConfigs, useClubs, type ClubConfig } from "../../hooks.tsx";
import { initials } from "../../lib/home.ts";
import { ago, isForEveryone, personInitials, safePhotoUrl, type Post } from "./logic.ts";
import { useSocialT } from "./words.ts";

/** A person's picture: their photo when the server sends one, else their initials. */
export function Avatar({ name, src, size = "md" }: { name: string; src?: string | null; size?: "xs" | "md" | "lg" }) {
  const photo = safePhotoUrl(src ?? undefined);
  return (
    <span className={`social-avatar social-avatar-${size}`} aria-hidden="true">
      {photo ? <img src={photo} alt="" loading="lazy" decoding="async" /> : personInitials(name)}
    </span>
  );
}

/** A way to a person's profile, or just the thing itself when their profile isn't open to this reader. */
function ToPerson({ author, className, id, picture = false, children }: { author: Post["author"]; className?: string; id?: string; picture?: boolean; children: ReactNode }) {
  if (author.profile === false) return <span className={className} id={id}>{children}</span>;
  return (
    // The picture repeats the name's link: out of the tab order and unread, so the person is one link to keyboard and screen reader.
    <Link to="/community/people/$id" params={{ id: author.publicId }} className={className} id={id} {...(picture ? { tabIndex: -1, "aria-hidden": true } : {})}>
      {children}
    </Link>
  );
}

function ToClub({ slug, mine, className, id, picture = false, children }: { slug: string; mine: boolean; className?: string; id?: string; picture?: boolean; children: ReactNode }) {
  const hidden = picture ? { tabIndex: -1, "aria-hidden": true } : {};
  return mine ? (
    <Link to="/community/clubs/$club" params={{ club: slug }} className={className} id={id} {...hidden}>{children}</Link>
  ) : (
    <Link to="/c/$club" params={{ club: slug }} className={className} id={id} {...hidden}>{children}</Link>
  );
}

/** The config of a club's post, for the look it wears; null for a post that isn't shown as a club's (`asClub`). */
export function usePostClub(post: Post, asClub: boolean): ClubConfig | null {
  const data = useClubs().data;
  const clubs = data?.clubs ?? [];
  const configs = useClubConfigs(clubs);
  const i = asClub ? clubs.findIndex((c) => c.slug === post.club.slug) : -1;
  const listed = useListedClubConfig(asClub && data && i < 0 ? post.club.slug : null);
  return i >= 0 ? configs[i] : listed;
}

/** The club's logo (its own, from its config, when it is one of the reader's clubs), else its initials. */
function ClubPicture({ slug, name }: { slug: string; name: string }) {
  const clubs = useClubs().data?.clubs ?? [];
  const configs = useClubConfigs(clubs);
  const i = clubs.findIndex((c) => c.slug === slug);
  return i >= 0 ? <ClubBadge club={clubs[i]} config={configs[i]} sport={false} /> : <span className="social-club-blank">{initials(name)}</span>;
}

export function PostHeader({ post, now, titleId, inClub = false, children }: { post: Post; now: number; titleId: string; inClub?: boolean; children?: ReactNode }) {
  const { t, locale } = useSocialT();
  const clubs = useClubs().data?.clubs ?? [];
  const { author, club } = post;
  const everyone = isForEveryone(post);
  const asClub = !everyone && !inClub;
  const mine = clubs.some((c) => c.slug === club.slug);
  const time = (
    <Link to="/community/posts/$id" params={{ id: String(post.id) }} className="social-time">
      <time dateTime={post.createdAt}>{ago(post.createdAt, now, t, locale)}</time>
    </Link>
  );
  return (
    <header className={`social-post-head${asClub ? " social-post-head-club" : ""}`}>
      {asClub ? (
        <span className="social-club-picture">
          <ToClub slug={club.slug} mine={mine} picture>
            <ClubPicture slug={club.slug} name={club.name} />
          </ToClub>
          <ToPerson author={author} className="social-club-person" picture>
            <Avatar name={author.displayName} src={author.avatarUrl} size="xs" />
          </ToPerson>
        </span>
      ) : (
        <ToPerson author={author} picture>
          <Avatar name={author.displayName} src={author.avatarUrl} />
        </ToPerson>
      )}
      <span className="row-text">
        {asClub ? (
          <ToClub slug={club.slug} mine={mine} className="social-name social-club-name" id={titleId}>{club.name}</ToClub>
        ) : (
          <ToPerson author={author} className="social-name" id={titleId}>{author.displayName}</ToPerson>
        )}
        <span className="muted small social-meta">
          {asClub && (
            <>
              <ToPerson author={author} className="social-by" id={`${titleId}-by`}>{author.displayName}</ToPerson>
              <span aria-hidden="true"> · </span>
            </>
          )}
          {time}
          {everyone && (
            <>
              <span aria-hidden="true"> · </span>
              <span className="social-everyone" title={t("post_everyone")}>
                <Icon name="globe" size={14} label={t("post_everyone")} />
              </span>
            </>
          )}
        </span>
      </span>
      {children}
    </header>
  );
}

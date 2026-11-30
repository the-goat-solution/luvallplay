// A person's Social page (/community/people/<public id>): their display
// name and initials (never their real name), followers, a Follow button,
// the "···" menu (Report, Block) and their posts. Someone the person can't
// see reads exactly like someone who doesn't exist. Blocked from here, the
// page says so as its heading (focus goes there) with the way back. On
// one's own page: Edit profile (name, bio, who sees my posts).
import { useRef, useState } from "react";
import { Link, useParams } from "@tanstack/react-router";
import { LoadError } from "../../components/LoadError.tsx";
import { OverflowMenu } from "../../components/OverflowMenu.tsx";
import { codeOf, usePerson, usePersonPosts, useSocialActions } from "./data.ts";
import { BlockedNotice, useSocialDialogs } from "./Dialogs.tsx";
import { ProfileEdit } from "./ProfileEdit.tsx";
import { PostList } from "./Feed.tsx";
import { Missing, SocialGate, SocialSkeleton } from "./Gate.tsx";
import { errorKey, type SocialMe } from "./logic.ts";
import { Avatar } from "./PostCard.tsx";
import { useSocialT } from "./words.ts";

export default function SocialProfileScreen() {
  const { t } = useSocialT();
  const { id = "" } = useParams({ strict: false }) as { id?: string };
  return (
    <SocialGate need="joined" skeleton={<SocialSkeleton title={t("title")} cards={2} />}>
      {(me) => <Profile key={id} id={id} me={me} />}
    </SocialGate>
  );
}

function Profile({ id, me }: { id: string; me: SocialMe }) {
  const { t, locale } = useSocialT();
  const valid = /^[0-9A-Za-z]{12}$/.test(id);
  const person = usePerson(id, valid);
  const posts = usePersonPosts(id, valid && !!person.data);
  const actions = useSocialActions();
  const [blocked, setBlocked] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [saved, setSaved] = useState(false);
  const editButton = useRef<HTMLButtonElement>(null);
  const { dialogs, element } = useSocialDialogs({ onBlocked: (who) => setBlocked(who.displayName) });

  // Blocked from here: the person is out of sight now (the page would read as missing); say what happened instead.
  if (blocked) return <BlockedNotice name={blocked} />;
  if (!valid || (person.error as { status?: number } | null)?.status === 404) return <Missing text={t("profile_missing")} />;
  if (!person.data) {
    return person.isError ? (
      <section className="screen stack" data-screen="nav_community" data-state="error">
        <LoadError onRetry={() => void person.refetch()} />
      </section>
    ) : (
      <SocialSkeleton title={t("title")} cards={2} />
    );
  }
  const p = person.data;
  const joined = new Date(p.joinedAt).toLocaleDateString(locale, { month: "long", year: "numeric" });
  return (
    <section className="screen stack social" data-screen="nav_community" data-state="ready">
      <Link to="/community" className="back">{t("back_to_feed")}</Link>
      {element}
      <div className="card stack social-profile">
        <div className="social-profile-head">
          <Avatar name={p.displayName} size="lg" />
          <div className="stack-tight row-text">
            <h1 className="title">{p.displayName}</h1>
            <p className="muted small">{t("joined_on", { date: joined })}</p>
          </div>
          {!p.mine && (
            <OverflowMenu
              label={t("more")}
              items={[
                { label: t("report"), onSelect: () => dialogs.report({ type: "profile", id: p.publicId, title: t("report_profile", { name: p.displayName }), author: p }) },
                { label: t("block", { name: p.displayName }), danger: true, onSelect: () => dialogs.block(p) },
              ]}
            />
          )}
        </div>
        {p.bio && <p>{p.bio}</p>}
        <p className="small">
          <strong>{t(p.followers === 1 ? "followers_one" : "followers", { n: p.followers })}</strong>
          {" · "}
          <strong>{t("following", { n: p.following })}</strong>
        </p>
        {p.mine && p.visibility && !editing && (
          <p className="muted small">{t("sees_my_posts", { who: t(p.visibility === "club" ? "visibility_club" : "visibility_everyone") })}</p>
        )}
        {p.mine && (editing ? (
          <ProfileEdit
            person={p}
            me={me}
            onDone={(ok) => {
              setEditing(false);
              setSaved(ok);
              window.setTimeout(() => editButton.current?.focus(), 0);
            }}
          />
        ) : (
          <div className="actions">
            <button type="button" ref={editButton} className="button" onClick={() => { setSaved(false); setEditing(true); }}>
              {t("edit_profile")}
            </button>
            {saved && <p className="muted small" role="status">{t("edit_saved")}</p>}
          </div>
        ))}
        {!p.mine && (
          <div>
            <button
              type="button"
              className={p.followedByMe ? "button" : "button button-primary"}
              aria-pressed={p.followedByMe}
              disabled={actions.follow.isPending}
              onClick={() => actions.follow.mutate({ id: p.publicId, on: !p.followedByMe })}
            >
              {p.followedByMe ? t("following_btn") : t("follow")}
            </button>
            {actions.follow.isError && <p className="notice notice-error" role="alert">{t(errorKey(codeOf(actions.follow.error)))}</p>}
          </div>
        )}
      </div>
      <h2 className="section-title">{t("posts_title")}</h2>
      {!posts.data ? (
        posts.isError ? <LoadError compact onRetry={() => void posts.refetch()} /> : <div className="card skeleton social-post-skeleton" aria-busy="true" />
      ) : (
        <PostList
          data={posts.data}
          me={me}
          more={posts}
          dialogs={dialogs}
          empty={
            <div className="card stack empty-state">
              <p>{p.mine ? t("posts_none_mine") : t("posts_none")}</p>
              <Link to="/community" hash={p.mine ? "write" : undefined} className="button button-primary">{p.mine ? t("posts_none_mine_btn") : t("back_to_feed")}</Link>
            </div>
          }
        />
      )}
    </section>
  );
}

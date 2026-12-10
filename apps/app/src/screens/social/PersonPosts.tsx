// A person's posts, newest first, older ones as the end comes into view: the Posts tab of their profile
// (SocialProfile.tsx) and, for the person themselves, of Me (MyPosts below). Empty, it says so and offers the one
// thing that helps (write one; or, on someone else's page, the way back to Community).
import { Link, useRouter } from "@tanstack/react-router";
import { hub } from "@luvallplay/i18n/hub";
import { LoadError } from "../../components/LoadError.tsx";
import { goesBack } from "../../lib/back.ts";
import { useNs } from "../../lib/ns-words.ts";
import { usePersonPosts, useSocialMe } from "./data.ts";
import { useSocialDialogs } from "./Dialogs.tsx";
import { PostList } from "./Feed.tsx";
import type { SocialMe } from "./logic.ts";
import { useSocialT } from "./words.ts";
import "../../styles/social.css";

type Dialogs = ReturnType<typeof useSocialDialogs>["dialogs"];

export function PersonPosts({ id, me, mine, dialogs }: { id: string; me: SocialMe; mine: boolean; dialogs: Dialogs }) {
  const router = useRouter();
  const { t } = useSocialT();
  const posts = usePersonPosts(id);
  if (!posts.data) {
    return posts.isError ? <LoadError compact onRetry={() => void posts.refetch()} /> : <div className="card skeleton social-post-skeleton" aria-busy="true" />;
  }
  return (
    <PostList
      data={posts.data}
      me={me}
      more={posts}
      dialogs={dialogs}
      empty={
        <div className="card stack empty-state">
          <p>{mine ? t("posts_none_mine") : t("posts_none")}</p>
          <Link to="/community" hash={mine ? "write" : undefined} onClick={mine ? undefined : goesBack(router, "/community")} className="button button-primary">{mine ? t("posts_none_mine_btn") : t("back_to_feed")}</Link>
        </div>
      }
    />
  );
}

/** Me's Posts tab: the person's own posts. Not in Community yet: one sentence and the way in. No Social: nothing. */
export default function MyPosts() {
  const { t } = useSocialT();
  const w = useNs("hub", hub);
  const me = useSocialMe();
  if (me.state === "off") return null;
  if (me.state === "error") return <LoadError compact onRetry={me.retry} />;
  if (me.state === "loading") return <div className="card skeleton social-post-skeleton" aria-busy="true" />;
  if (me.state === "suspended") return <p className="notice notice-error" role="status">{t("suspended_title")}</p>;
  const profile = me.data?.profile;
  if (me.state !== "on" || !me.data || !profile) {
    return (
      <div className="card stack empty-state" data-testid="my-posts-join">
        <p className="muted">{w("posts_join")}</p>
        <div>
          <Link to="/community/join" className="button button-primary">{t("preview_join")}</Link>
        </div>
      </div>
    );
  }
  return <Mine me={me.data} id={profile.publicId} />;
}

function Mine({ me, id }: { me: SocialMe; id: string }) {
  const { dialogs, element } = useSocialDialogs();
  return (
    <div className="stack social" data-testid="my-posts">
      {element}
      <PersonPosts id={id} me={me} mine dialogs={dialogs} />
    </div>
  );
}

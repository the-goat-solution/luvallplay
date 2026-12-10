// A person's Social page (/community/people/<public id>): their display
// name and initials (never their real name), followers, a Follow button,
// the "···" menu (Report, Block), then what is theirs, as tabs kept in the
// address (?tab=): Posts, and on one's own page Listings (everything they
// sell, screens/market/MineList.tsx). Someone the person can't
// see reads exactly like someone who doesn't exist. Blocked from here, the
// page says so as its heading (focus goes there) with the way back. On
// one's own page: Edit profile (name, bio, who sees my posts). On someone else's, when
// they are in the current club's Arena: "Challenge to a singles game (1v1)" and "Team up"
// (screens/arena/PersonActions.tsx; the server leaves them out for anyone blocked or suspended).
import { lazy, Suspense, useRef, useState } from "react";
import { useNavigate, useParams, useSearch } from "@tanstack/react-router";
import { hub } from "@luvallplay/i18n/hub";
import { TabPanel, Tabs } from "../../components/Tabs.tsx";
import { useAnyClubWith } from "../../hooks.tsx";
import { useNs } from "../../lib/ns-words.ts";
import { tabOf } from "../../lib/tabs.ts";
import { LoadError } from "../../components/LoadError.tsx";
import { OverflowMenu } from "../../components/OverflowMenu.tsx";
import { codeOf, usePerson, useSocialActions } from "./data.ts";
import { BlockedNotice, useSocialDialogs } from "./Dialogs.tsx";
import { ProfileEdit } from "./ProfileEdit.tsx";
import { PersonPosts } from "./PersonPosts.tsx";
import { PageSkeleton } from "../../components/Skeleton.tsx";
import { Missing, SocialGate } from "./Gate.tsx";
import { errorKey, type SocialMe } from "./logic.ts";
import { Avatar } from "./PostHeader.tsx";
import { useSocialT } from "./words.ts";
import { PersonActions } from "../arena/PersonActions.tsx";

// The person's own listings: the Marketplace's code, fetched when that tab opens.
const MineList = lazy(() => import("../market/MineList.tsx"));
const TABS = "profile";

export default function SocialProfileScreen() {
  const { id = "" } = useParams({ strict: false }) as { id?: string };
  return (
    <SocialGate need="joined" skeleton={<PageSkeleton />}>
      {(me) => <Profile key={id} id={id} me={me} />}
    </SocialGate>
  );
}

function Profile({ id, me }: { id: string; me: SocialMe }) {
  const navigate = useNavigate();
  const { t, locale } = useSocialT();
  const w = useNs("hub", hub);
  const valid = /^[0-9A-Za-z]{12}$/.test(id);
  const person = usePerson(id, valid);
  const market = useAnyClubWith("marketplace");
  const asked = (useSearch({ strict: false }) as { tab?: unknown }).tab;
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
      <PageSkeleton />
    );
  }
  const p = person.data;
  // What is theirs, as tabs. Listings: on one's own page (market.mine); another member's listings need the
  // Marketplace to say who sells what, which it does not yet (docs/design/app-restructure), so their page has Posts only.
  const ids = p.mine && market ? (["posts", "listings"] as const) : (["posts"] as const);
  const tab = tabOf(ids, asked);
  const joined = new Date(p.joinedAt).toLocaleDateString(locale, { month: "long", year: "numeric" });
  return (
    <section className="screen stack social" data-screen="nav_community" data-state="ready">
      {element}
      <div className="card stack social-profile">
        <div className="social-profile-head">
          <Avatar name={p.displayName} src={p.avatarUrl} size="lg" />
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
        {!p.mine && <PersonActions who={p.publicId} name={p.displayName} avatarUrl={p.avatarUrl} />}
      </div>
      {/* A public summary of the person's ratings as a seller goes here, above the tabs (docs/design/app-restructure). */}
      {ids.length > 1 ? (
        <>
          <Tabs
            base={TABS}
            label={w("profile_tabs_label")}
            current={tab}
            tabs={ids.map((x) => ({ id: x, label: x === "posts" ? w("tab_posts") : w("tab_listings"), href: `/community/people/${id}${x === "posts" ? "" : `?tab=${x}`}` }))}
            onChoose={(x) => void navigate({ to: "/community/people/$id", params: { id }, search: x === "posts" ? {} : { tab: x }, replace: true, resetScroll: false })}
          />
          <TabPanel base={TABS} id={tab}>
            {tab === "posts" ? (
              <PersonPosts id={id} me={me} mine={!!p.mine} dialogs={dialogs} />
            ) : (
              <Suspense fallback={<div className="card skeleton social-post-skeleton" aria-busy="true" />}>
                <MineList />
              </Suspense>
            )}
          </TabPanel>
        </>
      ) : (
        <>
          <h2 className="section-title">{t("posts_title")}</h2>
          <PersonPosts id={id} me={me} mine={!!p.mine} dialogs={dialogs} />
        </>
      )}
    </section>
  );
}

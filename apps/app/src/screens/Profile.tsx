// My profile: who the person is, everything that is theirs, in one place.
// Opened from their picture in the top bar (as most apps do).
// - The header: picture, name, email.
// - How you play (level, preferred side, style, discipline), with Edit; private to the person.
// - Memberships: each club's (or the way in), with Manage.
// - My photos, for the clubs that share them.
// - My listings, with the Marketplace.
// - Settings (screens/Settings.tsx): picture and details, privacy, language,
//   appearance, connected apps, install, Club admin, signing out. With the new
//   navigation the picture is changed from the pencil on the header's picture;
//   Settings is the gear's own page. (The club's website is the club page's, not here.)
// With several clubs it is Luvallplay's, like Home, each card tagged with
// its club; with one, the club's.
import { ClubSurface } from "../components/club-look.ts";
import { useEffect, useId, useState, type ReactNode } from "react";
import { useQueries } from "@tanstack/react-query";
import { apiForClub } from "../app.ts";
import { ClubScopeProvider, useClubConfigs, useClubs, useCurrentClub, useSession, useT, type Club, useWho } from "../hooks.tsx";
import { meKey, type Me } from "./me/data.ts";
import { JoinCard, MembershipCard } from "./me/Membership.tsx";
import { PhotosCard } from "./me/Photos.tsx";
import { SettingsSections } from "./Settings.tsx";
import { AvatarEdit, type AvatarNote } from "./me/AvatarEdit.tsx";
import { navV2Enabled } from "../lib/nav-flag.ts";
import { usePlace } from "./me/parts.tsx";
import { dayLabel } from "../lib/format.ts";
import { LoadError } from "../components/LoadError.tsx";
import { Bones } from "../components/Skeleton.tsx";
import { failed, type Loadable } from "../lib/load-state.ts";
import { FamilyEntry } from "./family/Entry.tsx";
import { LazyMarketEntry } from "./market/LazyEntry.tsx";
import { LazyPlayingCard } from "./playing/LazyCard.tsx";

const V2 = navV2Enabled();

type MeQuery = Loadable & { data?: Me; refetch: () => unknown };

/** The membership in one word or two: "Active · renews 18 Dec" with one club, "Member at 1 of 2 clubs" with several. */
function usePill(clubs: Club[], results: MeQuery[], multi: boolean): { text: string; active: boolean } | null {
  const { config } = useCurrentClub();
  const t = useT(multi ? null : config);
  const { locale } = usePlace();
  const loaded = results.filter((r) => r.data);
  if (loaded.length === 0) return null;
  if (multi) {
    const members = loaded.filter((r) => r.data?.membership).length;
    return members > 0 ? { text: t("home_pill_member", { n: members, total: clubs.length }), active: true } : { text: clubs.length === 1 ? t("home_pill_clubs_one") : t("home_pill_clubs", { n: clubs.length }), active: false };
  }
  const m = loaded[0].data?.membership;
  if (!m) return { text: t("me_pill_none"), active: false };
  if (m.status === "past_due") return { text: t("mem_status_past_due"), active: false };
  if (m.autoRenews && m.periodEnd) return { text: t("me_pill_renews", { date: dayLabel(m.periodEnd, locale) }), active: true };
  // A paid follow-on membership carries them on: the pill shows when that one ends (as on the website).
  const end = m.next?.periodEnd ?? m.periodEnd;
  return end ? { text: t("me_pill_ends", { date: dayLabel(end, locale) }), active: true } : { text: t("me_pill_active"), active: true };
}

function Head({ pill, waiting }: { pill: { text: string; active: boolean } | null; waiting: boolean }) {
  const session = useSession();
  const p = session.data?.player;
  const name = p ? `${p.firstName} ${p.lastName}`.trim() || p.displayName : "";
  const initials = p ? `${p.firstName.trim()[0] ?? ""}${p.lastName.trim()[0] ?? ""}`.toUpperCase() : "";
  const t = useT();
  const [note, setNote] = useState<AvatarNote | null>(null);
  return (
    <header className="profile-head">
      {/* The picture is changed or removed here, from the pencil on it (screens/me/AvatarEdit.tsx). */}
      {V2 && p ? (
        <AvatarEdit url={p.avatarUrl ?? null} initials={initials} onNote={setNote} />
      ) : (
        <div className="avatar avatar-large" aria-hidden="true">
          {p?.avatarUrl ? <img src={p.avatarUrl} alt="" width={96} height={96} /> : initials}
        </div>
      )}
      <div className="profile-who">
        <h1>{name || t("nav_profile")}</h1>
        {p && <p className="muted">{p.email}</p>}
        {pill ? <span className={`pill${pill.active ? " pill-active" : ""}`}>{pill.text}</span> : waiting && <span className="pill skeleton sk-pill" aria-hidden="true">&nbsp;</span>}
        {note && <p className={note.ok ? "muted small" : "small avatar-note-error"} role={note.ok ? "status" : "alert"}>{note.text}</p>}
      </div>
    </header>
  );
}

function useMeAll(clubs: Club[]): MeQuery[] {
  const who = useWho();
  return useQueries({
    queries: clubs.map((c) => ({
      queryKey: meKey(c.slug, who),
      queryFn: ({ signal }: { signal: AbortSignal }) => apiForClub(c.apiBase).me.home({ club: c.slug }, { signal }),
      enabled: !!who,
      staleTime: 30_000,
    })),
  });
}

function Memberships({ clubs, multi, results }: { clubs: Club[]; multi: boolean; results: MeQuery[] }) {
  const session = useSession();
  const { config } = useCurrentClub();
  const t = useT(multi ? null : config);
  const configs = useClubConfigs(clubs);
  const id = useId();
  const cards = clubs.flatMap((club, i) => {
    const me = results[i].data as Me | undefined;
    // A club's Me on the way: its card's blocks, so the card doesn't arrive and push Settings down.
    if (!me) {
      if (failed(results[i])) return [{ club, node: <LoadError compact onRetry={() => void results[i].refetch()} /> }];
      return configs[i]?.modules.includes("memberships") ? [{ club, node: <Bones spec="C218" /> }] : [];
    }
    const node = me.membership ? <MembershipCard m={me.membership} /> : me.join ? <JoinCard join={me.join} /> : null;
    return node ? [{ club, node }] : [];
  });
  const photos = session.data
    ? clubs.filter((_, i) => configs[i]?.modules.includes("gallery"))
    : [];
  if (cards.length === 0 && photos.length === 0) return null;
  return (
    <section className="stack profile-section" aria-labelledby={id}>
      <h2 className="section-title" id={id}>{t("profile_memberships")}</h2>
      <div className="panes">
        {cards.map(({ club, node }) => (
          <ClubScopeProvider key={club.slug} club={club}>
            <ClubSurface config={configs[clubs.indexOf(club)] ?? club}>{node}</ClubSurface>
          </ClubScopeProvider>
        ))}
        {session.data &&
          photos.map((club) => (
            <ClubScopeProvider key={`photos:${club.slug}`} club={club}>
              <PhotosCard t={t} playerId={session.data!.player.id} onlyWhenOn={multi} />
            </ClubScopeProvider>
          ))}
      </div>
    </section>
  );
}

/** `stats`: Me's stats section (the new navigation, screens/MeTab.tsx), under the header. */
export default function ProfileScreen({ stats }: { stats?: ReactNode } = {}) {
  const clubs = useClubs().data?.clubs ?? [];
  const multi = clubs.length > 1;
  const results = useMeAll(clubs);
  const pill = usePill(clubs, results, multi);
  // /settings lands here: open at the settings.
  useEffect(() => {
    if (window.location.hash === "#settings") document.getElementById("settings")?.scrollIntoView();
  }, []);
  return (
    <section className="screen stack profile" data-screen="nav_profile" data-split="">
      <Head pill={pill} waiting={results.some((r) => !r.data && !failed(r))} />
      {/* How they play: level, side, style, discipline (build sheet item 1.1; screens/playing). Theirs alone. */}
      <LazyPlayingCard />
      {stats}
      <Memberships clubs={clubs} multi={multi} results={results} />
      {/* One row per club that has Juniors on; nothing otherwise (screens/family). */}
      {clubs.map((club) => (
        <ClubScopeProvider key={`family:${club.slug}`} club={club}>
          <FamilyEntry />
        </ClubScopeProvider>
      ))}
      {/* My listings, for someone with the Marketplace (screens/market/LazyEntry.tsx); nothing otherwise. */}
      <LazyMarketEntry />
      {!V2 && <SettingsSections />}
    </section>
  );
}

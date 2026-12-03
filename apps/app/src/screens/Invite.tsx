// A club's invite or QR link (/c/<club>, with ?invite=<code> when the club gave out its invite link): the club's
// look first, then sign-in. Someone signed in who is in the club goes straight to it, as an invite always did. Someone
// signed in who isn't (build sheet item 1.2) sees what the club offers: join (a public club, or any club through its
// invite link), ask to join (a request club), their open request, or that the club is invite only (screens/club/JoinPanel.tsx).
import { lazy, Suspense, useEffect } from "react";
import { useCanGoBack, useNavigate, useParams, useRouter, useSearch } from "@tanstack/react-router";
import { store } from "../app.ts";
import { Notice, Splash } from "../Frame.tsx";
import { useClubConfig, usePrefs, useT, type ClubConfig } from "../hooks.tsx";
import { Icon } from "../components/Icon.tsx";
import { navV2Enabled } from "../lib/nav-flag.ts";
import { SignInForm, SignedOutPage } from "./SignIn.tsx";
import { useJoinState, useJoinT } from "./club/join-data.ts";
import { inviteCodeFrom, inviteStep } from "./club/join-logic.ts";
import "../styles/club.css";

const JoinPanel = lazy(() => import("./club/JoinPanel.tsx"));

const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;

export function InviteScreen() {
  const { club: raw = "" } = useParams({ strict: false }) as { club?: string };
  const slug = SLUG.test(raw) ? raw : null;
  const invite = inviteCodeFrom(useSearch({ strict: false }));
  const { token } = usePrefs();
  const config = useClubConfig(slug);
  const t = useJoinT();

  if (token) return <SignedInInvite slug={slug} invite={invite} club={config.data ?? null} />;
  if (slug && config.isPending) return <Splash />;
  const club = config.data ?? null;
  return (
    <SignedOutPage club={club} lead={club ? t("invite_lead", { club: club.club.name }) : undefined}>
      {!club && <Notice>{t("invite_not_found")}</Notice>}
      <SignInForm club={club?.club.slug} />
    </SignedOutPage>
  );
}

/** Signed in: into the club (a member, or when where they stand can't be had: today's flow), else what it offers. */
function SignedInInvite({ slug, invite, club }: { slug: string | null; invite: string | undefined; club: ClubConfig | null }) {
  const navigate = useNavigate();
  const state = useJoinState(slug, invite);
  // Reached from a search or a post (the new navigation), this page has no bars: its own way back to where they were.
  const router = useRouter();
  const back = useCanGoBack() && navV2Enabled();
  const words = useT(club);
  const step = inviteStep({ signedIn: true, slug, action: state.data?.action ?? null, failed: state.isError && !state.data });
  const enter = () => {
    if (slug) store.set({ club: slug });
    void navigate({ to: "/home", replace: true });
  };

  useEffect(() => {
    if (step === "enter") enter();
  }, [step]); // eslint-disable-line react-hooks/exhaustive-deps

  if (step === "enter" || step === "loading" || !state.data || !slug) return <Splash />;
  return (
    <>
      {back && (
        <button type="button" className="button button-small signed-out-back" onClick={() => router.history.back()}>
          <Icon name="chevronLeft" size={18} />
          {words("nav_back")}
        </button>
      )}
      <SignedOutPage club={club}>
        {/* In a card, so its words aren't over the banner. */}
        <div className={navV2Enabled() ? "card" : undefined}>
          <Suspense fallback={<div className={navV2Enabled() ? "skeleton" : "card skeleton"} aria-busy="true" style={{ minHeight: "7rem" }} />}>
            <JoinPanel slug={slug} clubName={club?.club.name ?? slug} invite={invite} state={state.data} onJoined={enter} />
          </Suspense>
        </div>
      </SignedOutPage>
    </>
  );
}

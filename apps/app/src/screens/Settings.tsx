// Settings, the second half of My profile (the person's picture in the top
// bar; /settings lands there too), as on the website: the Club admin button,
// picture, details, language, appearance, privacy, the person's data and
// signing out. Language is kept on the account too, so the website and the
// club's emails follow. Still to come (they touch signing in): changing the
// phone number (it needs text-message codes).
import { lazy, Suspense, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { api, storage, store } from "../app.ts";
import { takePushToken } from "../lib/native/push-device.ts";
import { BUILD_ID } from "../lib/build.ts";
import { legalUrls } from "../lib/legal.ts";
import { opensWebAdmin } from "../lib/club-apis.ts";
import { useAnySocialClub, useClubs, useCurrentClub, useLang, usePrefs, useSession, useT, useUiLang } from "../hooks.tsx";
import { Link, useLocation } from "@tanstack/react-router";
import { OutsideLink } from "../components/OutsideLink.tsx";
import { AccountCards } from "./settings/Account.tsx";
import { ClubAdmin } from "./settings/ClubAdmin.tsx";
import { InstallCard } from "./settings/Install.tsx";
import { NotificationsCard } from "./settings/Notifications.tsx";
import { LazySocialSettings } from "./settings/LazySocial.tsx";
import { ClubBlocksCard } from "./settings/ClubBlocks.tsx";
import { useSaveLanguage } from "./settings/data.ts";
import type { ThemeChoice } from "../lib/theme.ts";

/** Settings, as sections of My profile (screens/Profile.tsx). */
export function SettingsSections({ photo = true }: { photo?: boolean } = {}) {
  const { config, current } = useCurrentClub();
  // Settings are the person's own: with several clubs, in Luvallplay's words.
  const clubs = useClubs().data?.clubs ?? [];
  const multi = clubs.length > 1;
  const t = useT(multi ? null : config);
  const lang = useLang();
  const uiLang = useUiLang();
  const { theme } = usePrefs();
  const session = useSession();
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);
  const saveLanguage = useSaveLanguage();

  async function signOut(all: boolean) {
    setBusy(true);
    try {
      // The store app: this phone stops receiving notifications too.
      await api.auth.logout({ all, pushToken: takePushToken(storage) });
    } catch {
      // Offline or already ended: this device is signed out all the same.
    }
    store.signOut();
    queryClient.clear();
  }

  const themes: [ThemeChoice, string][] = [["system", t("settings_theme_system")], ["light", t("settings_theme_light")], ["dark", t("settings_theme_dark")]];
  return (
    <section className="stack profile-section" id="settings" aria-labelledby="settings-title" data-screen="nav_settings">
      <h2 className="section-title" id="settings-title">{t("profile_settings")}</h2>
      <div className="settings-cards">
        {/* Who you are, then how the app looks and tells you things, then privacy, then the rest. */}
        <AccountCards part={photo ? "profile" : "details"} />
        {/* Connected apps (screens/settings/ConnectedApps.tsx) is kept but not shown for now. */}
        {/* A card with its label above, and the choices as one radio group named by it (a fieldset's legend sits on the card's border). */}
        <section className="card stack" aria-labelledby="settings-look-title">
          <h2 id="settings-look-title">{t("settings_look")}</h2>
          <div className="stack-tight">
            <span className="field-label" id="settings-language-title">{t("settings_language")}</span>
            <div className="choice-row" role="radiogroup" aria-labelledby="settings-language-title">
              {(["en", "vi", "zh", "mi"] as const).map((l) => (
                <label className="choice" key={l}>
                  <input type="radio" name="lang" value={l} checked={uiLang === l} onChange={() => {
                      store.set({ lang: l });
                      // Te reo Maori is this device's choice only. English, Vietnamese and Chinese are also saved to the account, so they follow the person (the website's, the admin's and the club's emails' language is en or vi: Chinese reads English there for now).
                      if (l !== "mi") saveLanguage.mutate(l);
                    }} />
                  {/* Each language is named in itself, in every language. */}
                  <span lang={l === "zh" ? "zh-Hans" : l}>{l === "mi" ? "Te reo Māori" : l === "zh" ? "简体中文" : t(l === "en" ? "settings_lang_en" : "settings_lang_vi")}</span>
                </label>
              ))}
            </div>
          </div>
          <div className="stack-tight">
            <span className="field-label" id="settings-theme-title">{t("settings_theme")}</span>
            <div className="choice-row" role="radiogroup" aria-labelledby="settings-theme-title">
              {themes.map(([value, label]) => (
                <label className="choice" key={value}>
                  <input type="radio" name="theme" value={value} checked={theme === value} onChange={() => store.set({ theme: value })} />
                  <span>{label}</span>
                </label>
              ))}
            </div>
          </div>
        </section>
        <NotificationsCard t={t} />
        <AccountCards part="privacy" />
        <LazySocialSettings />
        <ClubBlocksCard />
        <InstallCard t={t} />
        {/* The website's admin, where this server opens it for the club (`webAdmin`; another club served only through the app has its tools below). */}
        {multi
          ? clubs.filter(opensWebAdmin).map((c) => <ClubAdmin key={c.slug} clubName={c.name} email={session.data?.player.email} apiBase={c.apiBase} />)
          : current && opensWebAdmin(current) && <ClubAdmin clubName={current.name} email={session.data?.player.email} />}
        {/* Who can join each club the person runs, its invite link and the requests waiting (either navigation). */}
        {(multi ? clubs : current ? [current] : [])
          .filter((c) => c.canOpenAdmin)
          .map((c) => (
            <Suspense key={`join-${c.slug}`} fallback={null}>
              <JoinAdmin slug={c.slug} clubName={c.name} apiBase={c.apiBase} />
            </Suspense>
          ))}
        <AboutCard t={t} lang={lang} />
        <div className="card stack">
          <h2>{t("settings_account")}</h2>
          {session.data && <p className="muted">{t("settings_signed_in_as", { email: session.data.player.email })}</p>}
          <div className="actions">
            <button className="button" type="button" disabled={busy} onClick={() => void signOut(false)}>
              {t("settings_sign_out")}
            </button>
            <button className="button button-quiet button-danger" type="button" disabled={busy} aria-describedby="sign-out-all-hint" onClick={() => void signOut(true)}>
              {t("settings_sign_out_all")}
            </button>
          </div>
          <p className="muted small" id="sign-out-all-hint">{t("settings_sign_out_all_hint")}</p>
        </div>
      </div>
    </section>
  );
}

// Joining a club, for its owners and admins (build sheet item 1.2): its own chunk, fetched only for them.
const JoinAdmin = lazy(() => import("./club/JoinAdmin.tsx"));

// Report a problem (a sheet), fetched when it opens.
const ReportProblem = lazy(() => import("./settings/ReportProblem.tsx"));

// Only in a test-crash build (VITE_TEST_CRASH=1, never a store build): the replaced env check leaves the item and its code out of every other build.
const TestCrash = import.meta.env.VITE_TEST_CRASH === "1" ? lazy(() => import("./settings/TestCrash.tsx")) : null;

/** About: the legal and support pages (luvallplay.com, in the person's language), the rules where Social is on, and this build. */
function AboutCard({ t, lang }: { t: ReturnType<typeof useT>; lang: "en" | "vi" }) {
  const urls = legalUrls(lang);
  const social = useAnySocialClub();
  const [reporting, setReporting] = useState(false);
  const here = useLocation().pathname;
  return (
    <section className="card stack" aria-labelledby="settings-about-title" data-screen="settings_about">
      <h2 id="settings-about-title">{t("about_title")}</h2>
      <ul className="about-links">
        <li><OutsideLink href={urls.privacy}>{t("about_privacy")}</OutsideLink></li>
        <li><OutsideLink href={urls.terms}>{t("about_terms")}</OutsideLink></li>
        {social && <li><Link to="/community/rules">{t("about_rules")}</Link></li>}
        <li><OutsideLink href={urls.support}>{t("about_support")}</OutsideLink></li>
        <li>
          <button type="button" className="button button-quiet" onClick={() => setReporting(true)}>{t("report_open")}</button>
          {reporting && (
            <Suspense fallback={null}>
              <ReportProblem t={t} from={here} onClose={() => setReporting(false)} />
            </Suspense>
          )}
        </li>
        <li>
          <OutsideLink href={urls.deleteAccount}>{t("about_delete")}</OutsideLink>
          <p className="muted small">{t("about_delete_hint")}</p>
        </li>
        {TestCrash && (
          <Suspense fallback={null}>
            <TestCrash />
          </Suspense>
        )}
      </ul>
      <p className="muted small">{t("about_version", { version: BUILD_ID })}</p>
    </section>
  );
}

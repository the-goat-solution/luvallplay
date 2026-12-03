"use client";

// "<Club> is moving to the Luvallplay app" on every members' page from the
// cutover's stage 1 (the sunset plan's T1.1): "Open in the app" hands the
// member over signed in, on the same screen (lib/app-offer.ts), and the store
// buttons appear once the store links are set. "Not today" puts it away on
// this device until midnight, with a cookie the server reads, so the banner is
// in the page from the first paint (no jump); it is never hidden for good.
import { useId, useState, type MouseEvent } from "react";
import { usePathname } from "next/navigation";
import { useProfileT } from "@/lib/profile-i18n";
import { clubShortName } from "@/lib/club-brand";
import { appScreenFor, handoverHref } from "@/lib/app-cutover";
import { bannerHref, dismissCookie } from "@/lib/app-offer";
import { STORE_BADGES, storeLinks } from "@/lib/store-links";
import styles from "./profile.module.css";

/** The store's official badge once its artwork is in public/badges/ (STORE_BADGES), else a plain button: never a lookalike. */
function StoreLink({ href, name, badge }: { href: string; name: string; badge: string | undefined }) {
  return (
    <a href={href} className={badge ? styles.appBannerBadge : `${styles.btn} ${styles.secondary}`} target="_blank" rel="noopener noreferrer">
      {badge ? <img src={badge} alt={name} height={44} /> : name}
    </a>
  );
}

/** Rendered by the shell only when the server says it shows (stage and cookie: app/profile/layout.tsx). */
export function AppBanner() {
  const { lang, tr } = useProfileT();
  const pathname = usePathname() ?? "/profile";
  const id = useId();
  const [hidden, setHidden] = useState(false);
  if (hidden) return null;
  const { appStore, playStore } = storeLinks();
  // The page's own screen; the query and # are added when pressed (only the browser has the #).
  const open = (e: MouseEvent<HTMLAnchorElement>) => {
    e.currentTarget.href = bannerHref(pathname, window.location.search, window.location.hash);
  };
  const dismiss = () => {
    document.cookie = dismissCookie();
    setHidden(true);
  };
  return (
    <section className={`${styles.card} ${styles.appBanner}`} aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`} className={styles.appBannerTitle}>
        {tr("app_banner_title", { clubName: clubShortName() })}
      </h2>
      <p className={styles.appBannerLine}>{tr("app_banner_line")}</p>
      <div className={styles.btnRow}>
        <a href={handoverHref(appScreenFor(pathname))} onClick={open} className={`${styles.btn} ${styles.primary}`}>
          {tr("app_banner_open")}
        </a>
      </div>
      {(appStore || playStore) && (
        <div className={styles.appBannerStores} role="group" aria-label={tr("app_banner_stores")}>
          {appStore && <StoreLink href={appStore} name="App Store" badge={STORE_BADGES.appStore?.[lang === "vi" ? "vi" : "en"]} />}
          {playStore && <StoreLink href={playStore} name="Google Play" badge={STORE_BADGES.playStore?.[lang === "vi" ? "vi" : "en"]} />}
        </div>
      )}
      <button type="button" className={`${styles.linkBtn} ${styles.appBannerDismiss}`} onClick={dismiss}>
        {tr("app_banner_dismiss")}
      </button>
    </section>
  );
}

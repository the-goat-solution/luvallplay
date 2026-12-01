"use client";

// "<Club> is moving to the Luvallplay app" on every members' page from the
// cutover's stage 1 (the sunset plan's T1.1): "Open in the app" hands the
// member over signed in, on the same screen (lib/app-offer.ts), and the store
// buttons appear once the store links are set. "Not today" puts it away on
// this device until tomorrow; it is never hidden for good.
import { useId, useState, useSyncExternalStore } from "react";
import { usePathname } from "next/navigation";
import { useClub } from "@/context/ClubContext";
import { useProfileT } from "@/lib/profile-i18n";
import { clubShortName } from "@/lib/club-brand";
import { BANNER_DISMISSED_KEY, bannerHref, bannerShown, localDay } from "@/lib/app-offer";
import { STORE_BADGES, storeLinks } from "@/lib/store-links";
import styles from "./profile.module.css";

const noopSubscribe = () => () => {};
const serverNone = () => "";

function readDismissed(): string | null {
  try {
    return localStorage.getItem(BANNER_DISMISSED_KEY);
  } catch {
    return null;
  }
}

/** The store's official badge once its artwork is in public/badges/ (STORE_BADGES), else a plain button: never a lookalike. */
function StoreLink({ href, name, badge }: { href: string; name: string; badge: string | undefined }) {
  return (
    <a href={href} className={badge ? styles.appBannerBadge : `${styles.btn} ${styles.secondary}`} target="_blank" rel="noopener noreferrer">
      {badge ? <img src={badge} alt={name} height={44} /> : name}
    </a>
  );
}

export function AppBanner() {
  const { lang, tr } = useProfileT();
  const { app } = useClub();
  const pathname = usePathname() ?? "/profile";
  const id = useId();
  // Decided in the browser only (localStorage and the address's # are the browser's): the server renders nothing.
  const href = useSyncExternalStore(
    noopSubscribe,
    () => (bannerShown(app.stage, readDismissed(), localDay()) ? bannerHref(pathname, window.location.search, window.location.hash) : ""),
    serverNone,
  );
  const [hidden, setHidden] = useState(false);
  if (!href || hidden) return null;
  const { appStore, playStore } = storeLinks();
  const dismiss = () => {
    try {
      localStorage.setItem(BANNER_DISMISSED_KEY, localDay());
    } catch {}
    setHidden(true);
  };
  return (
    <section className={`${styles.card} ${styles.appBanner}`} aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`} className={styles.appBannerTitle}>
        {tr("app_banner_title", { clubName: clubShortName() })}
      </h2>
      <p className={styles.appBannerLine}>{tr("app_banner_line")}</p>
      <div className={styles.btnRow}>
        <a href={href} className={`${styles.btn} ${styles.primary}`}>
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

"use client";

import { useLanguage } from "@/context/LanguageContext";
import { STORE_BADGES } from "@/lib/store-links";
import s from "./getTheApp.module.css";

// Home page "Get the app" strip. The page only renders it when a store URL is
// set (lib/store-links.ts), so before the app is live nothing shows. The
// official badge artwork is an owner download (STORE_BADGES); until it is in
// public/badges/ each store gets a plain text button, never a lookalike badge.

function StoreButton({
  href,
  label,
  badge,
  store,
}: {
  href: string;
  label: string;
  badge: string | undefined;
  store: "app-store" | "google-play";
}) {
  return (
    <a href={href} className={badge ? s.badge : s.fallback} data-store={store} target="_blank" rel="noopener noreferrer">
      {badge ? <img src={badge} alt={label} height={48} /> : label}
    </a>
  );
}

export function GetTheApp({ appStoreUrl, playStoreUrl }: { appStoreUrl: string | null; playStoreUrl: string | null }) {
  const { lang, tr } = useLanguage();
  const l = lang === "vi" ? "vi" : "en";
  if (!appStoreUrl && !playStoreUrl) return null;
  return (
    <section className={`section ${s.section}`} id="get-the-app" data-screen-label="Get the app">
      <div className="container">
        <div className={`${s.inner} animate-in`}>
          <div className="section-label">{tr("getapp_label")}</div>
          <h2 className="section-title section-title-white">{tr("getapp_title")}</h2>
          <p className="section-sub section-sub-light">{tr("getapp_sub")}</p>
          <div className={s.row}>
            {appStoreUrl && <StoreButton href={appStoreUrl} label={tr("getapp_appstore")} badge={STORE_BADGES.appStore?.[l]} store="app-store" />}
            {playStoreUrl && <StoreButton href={playStoreUrl} label={tr("getapp_play")} badge={STORE_BADGES.playStore?.[l]} store="google-play" />}
          </div>
        </div>
      </div>
    </section>
  );
}

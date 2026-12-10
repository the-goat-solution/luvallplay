/* eslint-disable @next/next/no-html-link-for-pages -- hash links to the home page must work from sub-pages like /leaderboard too */
"use client";

import { useState, useSyncExternalStore } from "react";
import { useLanguage } from "@/context/LanguageContext";
import { useClub } from "@/context/ClubContext";
import { moduleOn } from "@/lib/club-public";
import { headerAppLink } from "@/lib/app-offer";
import { storeLinks } from "@/lib/store-links";
import { Trans } from "@/components/Trans";
import { ClubLogo } from "@/components/ClubLogo";
import { isThreeWolves } from "@/context/club-site";
import type { Lang } from "@/lib/i18n";

const FB_URL = "https://www.facebook.com/profile.php?id=61575583556969";

const noopSubscribe = () => () => {};
const serverFalse = () => false;
const readSignedInCookie = () => document.cookie.split(";").some((c) => c.trim().startsWith("tw_signed_in=1"));

export function Navigation() {
  const { lang, setLang } = useLanguage();
  // Links to sections whose module is off aren't offered.
  const club = useClub();
  // Three Wolves' reviews and Facebook page are its own.
  const own = isThreeWolves(club.brand);
  const [mobileOpen, setMobileOpen] = useState(false);
  // A readable hint cookie (no secret) set at sign-in, so the header can say
  // "My profile" without asking the server.
  // Read on the client only (server snapshot is false) to avoid a hydration mismatch.
  const signedIn = useSyncExternalStore(noopSubscribe, readSignedInCookie, serverFalse);
  const accountLabel = signedIn ? (lang === "vi" ? "Hồ sơ của tôi" : "My profile") : lang === "vi" ? "Đăng ký / Đăng nhập" : "Sign up / Sign in";
  const accountHref = signedIn ? "/profile" : "/login";
  // The members' move to the app (the sunset plan's T1.2): "Get the app" from stage 1, "Open the app" from stage 2.
  const appLink = headerAppLink(club.app.stage, storeLinks().any);

  const setLanguage = (l: Lang) => {
    setLang(l);
    document.documentElement.lang = l;
  };

  const closeMobile = () => {
    setMobileOpen(false);
    document.body.style.overflow = "";
  };

  const openMobile = () => {
    setMobileOpen(true);
    document.body.style.overflow = "hidden";
  };

  return (
    <>
      <nav className="nav" id="main-nav">
        <div className="container">
          <div className="nav-inner">
            <a href="#hero" className="nav-logo">
              <ClubLogo wordmark={false} style={{ display: "none" }} />
            </a>
            <ul className="nav-links">
              <li>
                <a href="/#about">
                  <Trans k="nav_about" />
                </a>
              </li>
              <li>
                <a href="/#schedule">
                  <Trans k="nav_schedule" />
                </a>
              </li>
              {moduleOn(club, "gallery") && (
                <li>
                  <a href="/#gallery">
                  <Trans k="nav_gallery" />
                </a>
                </li>
              )}
              {moduleOn(club, "memberships") && (
                <li>
                  <a href="/#membership">
                  <Trans k="nav_membership" />
                </a>
                </li>
              )}
              {own && (
                <li>
                  <a href="/#reviews">Reviews</a>
                </li>
              )}
              {moduleOn(club, "arena") && (
                <li>
                  <a href="/#leaderboard">{lang === "vi" ? "Bảng xếp hạng" : "Leaderboard"}</a>
                </li>
              )}
              {appLink && (
                <li>
                  <a href={appLink.href}>
                    <Trans k={appLink.label} />
                  </a>
                </li>
              )}
            </ul>
            <div className="nav-actions">
              <div className="lang-toggle">
                <button
                  type="button"
                  className={`lang-btn${lang === "en" ? " active" : ""}`}
                  onClick={() => setLanguage("en")}
                >
                  EN
                </button>
                <button
                  type="button"
                  className={`lang-btn${lang === "vi" ? " active" : ""}`}
                  onClick={() => setLanguage("vi")}
                >
                  VI
                </button>
              </div>
              {own && (
              <a
                href={FB_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="nav-fb"
                aria-label="Facebook"
              >
                <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
                  <path d="M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z" />
                </svg>
              </a>
              )}
              <a href={accountHref} className="nav-cta btn">
                {accountLabel}
              </a>
              <button
                type="button"
                className="hamburger"
                id="nav-hamburger"
                aria-label="Open menu"
                onClick={openMobile}
              >
                <span />
                <span />
                <span />
              </button>
            </div>
          </div>
        </div>
      </nav>

      <div className={`mobile-menu${mobileOpen ? " open" : ""}`} id="mobile-menu">
        <button
          type="button"
          className="mobile-close"
          onClick={closeMobile}
          aria-label="Close menu"
        >
          ×
        </button>
        <a href="/#about" onClick={closeMobile}>
          <Trans k="nav_about" />
        </a>
        <a href="/#schedule" onClick={closeMobile}>
          <Trans k="nav_schedule" />
        </a>
        {moduleOn(club, "gallery") && (
          <a href="/#gallery" onClick={closeMobile}>
          <Trans k="nav_gallery" />
        </a>
        )}
        {moduleOn(club, "memberships") && (
          <a href="/#membership" onClick={closeMobile}>
          <Trans k="nav_membership" />
        </a>
        )}
        {moduleOn(club, "arena") && (
          <a href="/#leaderboard" onClick={closeMobile}>
          {lang === "vi" ? "Bảng xếp hạng" : "Leaderboard"}
        </a>
        )}
        {appLink && (
          <a href={appLink.href} onClick={closeMobile}>
            <Trans k={appLink.label} />
          </a>
        )}
        <a href={accountHref} className="mobile-menu-join" onClick={closeMobile}>
          {accountLabel}
        </a>
        <div className="lang-toggle" style={{ marginTop: 4 }}>
          <button
            type="button"
            className={`lang-btn${lang === "en" ? " active" : ""}`}
            onClick={() => setLanguage("en")}
          >
            EN
          </button>
          <button
            type="button"
            className={`lang-btn${lang === "vi" ? " active" : ""}`}
            onClick={() => setLanguage("vi")}
          >
            VI
          </button>
        </div>
      </div>
    </>
  );
}
